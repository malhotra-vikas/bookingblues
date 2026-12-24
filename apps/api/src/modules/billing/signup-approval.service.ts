import { Inject, Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import type Stripe from 'stripe';

import { AuditLogService } from '../../common/audit/audit-log.service';
import { EmailService } from '../../common/email/email.service';
import { fetchAdminEmails, fetchOperatorEmail } from '../../common/email/staff-recipients';
import { AppError, ConflictError, NotFoundError } from '../../common/errors/app-error';
import { StripeService } from '../../common/stripe/stripe.service';
import { SupabaseService } from '../../common/supabase/supabase.service';
import { ENV_TOKEN } from '../../config/config.module';
import type { Env } from '../../config/env';
import { APPROVAL_HOLD_DAYS } from './signup-approval';
import { approvedOperatorEmail, pendingApprovalAdminEmail, type ApprovalEmail } from './signup-approval-emails';

const DAY_MS = 86_400_000;

export interface ApprovalActor {
  readonly actorUserId: string;
  readonly ipAddress: string | null;
  readonly userAgent: string | null;
}

/**
 * Temporary signup approval (SIGNUP_APPROVAL_REQUIRED=true).
 *
 * A new operator can do everything except get a Randy's Wrench number (enforced in
 * TwilioProvisioningService) until an admin approves them. Their trial starts
 * at approval, not at checkout:
 *  - checkout → `onSubscription` pushes the Stripe trial end APPROVAL_HOLD_DAYS
 *    out, so the card is never charged while they wait, and emails the admins
 *    once (`approval_requested_at`);
 *  - admin approves → `approve` sets the trial end to now + TRIAL_DAYS and
 *    emails the operator.
 * A trial the trial guard already ended (duplicate person) is left ended.
 */
@Injectable()
export class SignupApprovalService {
  constructor(
    private readonly stripe: StripeService,
    private readonly supabase: SupabaseService,
    private readonly audit: AuditLogService,
    private readonly email: EmailService,
    private readonly logger: PinoLogger,
    @Inject(ENV_TOKEN) private readonly env: Env,
  ) {
    this.logger.setContext(SignupApprovalService.name);
  }

  /** Stripe subscription created/updated (after the trial guard ran). */
  async onSubscription(sub: Stripe.Subscription, operatorId: string): Promise<void> {
    if (!this.env.SIGNUP_APPROVAL_REQUIRED) return;
    const operator = await this.fetchOperator(operatorId);
    if (!operator || operator.approved_at) return;

    if (sub.status === 'trialing') await this.holdTrial(operatorId, sub.id);
    await this.notifyAdminsOnce(operator);
  }

  async approve(args: {
    operatorId: string;
    actor: ApprovalActor;
    now?: Date;
  }): Promise<{ approved_at: string; trial_ends_at: string | null; trial_restarted: boolean }> {
    const operator = await this.fetchOperator(args.operatorId);
    if (!operator) throw new NotFoundError('Operator not found');
    if (operator.approved_at) throw new ConflictError('This operator is already approved.');

    const now = args.now ?? new Date();
    const approvedAt = now.toISOString();

    // Approve BEFORE moving the Stripe trial: that update fires
    // subscription.updated, and onSubscription must already see the operator
    // as approved or it would put the hold back.
    const db = this.supabase.db();
    const { data: claimed, error: claimErr } = await db
      .from('operators')
      .update({ approved_at: approvedAt, approved_by: args.actor.actorUserId })
      .eq('id', operator.id)
      .is('approved_at', null)
      .select('id');
    if (claimErr) throw claimErr;
    if (!claimed || claimed.length === 0) throw new ConflictError('This operator is already approved.');

    let restart: Awaited<ReturnType<typeof this.startTrialNow>>;
    try {
      restart = await this.startTrialNow(operator, now);
    } catch (err) {
      const { error: undoErr } = await db
        .from('operators')
        .update({ approved_at: null, approved_by: null })
        .eq('id', operator.id);
      if (undoErr) {
        this.logger.error({ operatorId: operator.id, err: undoErr.message }, 'signup approval: rollback failed');
      }
      throw err;
    }
    if (restart) {
      const { error } = await db.from('operators').update({ trial_ends_at: restart.trialEndsAt }).eq('id', operator.id);
      if (error) throw error;
    }

    await this.audit.write({
      actorUserId: args.actor.actorUserId,
      operatorId: operator.id,
      action: 'operator.approved',
      resourceType: 'operator',
      resourceId: operator.id,
      metadata: {
        previous_trial_ends_at: operator.trial_ends_at,
        new_trial_ends_at: restart?.trialEndsAt ?? operator.trial_ends_at,
        trial_restarted_on: restart?.appliedTo ?? null,
      },
      ipAddress: args.actor.ipAddress,
      userAgent: args.actor.userAgent,
    });

    const trialEndsAt = restart?.trialEndsAt ?? null;
    await this.notifyOperator(operator, trialEndsAt);
    return { approved_at: approvedAt, trial_ends_at: trialEndsAt, trial_restarted: restart != null };
  }

  // ── trial ────────────────────────────────────────────────────────────────

  /** Push the trial end out so the card is not charged while the signup waits. */
  private async holdTrial(operatorId: string, subscriptionId: string): Promise<void> {
    const stripe = this.stripe.client();
    // Re-read: the trial guard may have just ended this trial, and the event's
    // snapshot would still say "trialing".
    const live = await stripe.subscriptions.retrieve(subscriptionId);
    if (live.status !== 'trialing' || live.trial_end == null) return;
    const holdEnd = Math.floor((Date.now() + APPROVAL_HOLD_DAYS * DAY_MS) / 1000);
    // Already held (this update fires subscription.updated, which lands here again).
    if (live.trial_end >= holdEnd - 7 * 86_400) return;

    await stripe.subscriptions.update(subscriptionId, { trial_end: holdEnd, proration_behavior: 'none' });
    this.logger.info({ operatorId, subscriptionId }, 'signup approval: trial held until approval');
    await this.audit.write({
      actorUserId: null,
      operatorId,
      action: 'trial.held_pending_approval',
      resourceType: 'stripe.subscription',
      resourceId: subscriptionId,
      metadata: { previous_trial_end: live.trial_end, held_until: holdEnd },
    });
  }

  /** Approval: the trial starts now and runs TRIAL_DAYS. Null when there is no trial to restart. */
  private async startTrialNow(
    operator: OperatorForApproval,
    now: Date,
  ): Promise<{ trialEndsAt: string; appliedTo: 'stripe' | 'comped' } | null> {
    if (operator.subscription_status !== 'trialing') return null;
    const endMs = now.getTime() + this.env.TRIAL_DAYS * DAY_MS;

    if (!operator.stripe_subscription_id) {
      return { trialEndsAt: new Date(endMs).toISOString(), appliedTo: 'comped' };
    }
    const stripe = this.stripe.client();
    const live = await stripe.subscriptions.retrieve(operator.stripe_subscription_id);
    if (live.status !== 'trialing') return null;
    const updated = await stripe.subscriptions.update(operator.stripe_subscription_id, {
      // TRIAL_DAYS=0 means no trial: bill today.
      trial_end: this.env.TRIAL_DAYS > 0 ? Math.floor(endMs / 1000) : 'now',
      proration_behavior: 'none',
    });
    if (this.env.TRIAL_DAYS > 0 && (updated.status !== 'trialing' || updated.trial_end == null)) {
      throw new AppError({
        code: 'admin.approval_trial_not_applied',
        status: 502,
        detail: `Stripe did not keep the subscription in trial (status ${updated.status}).`,
      });
    }
    return {
      trialEndsAt: new Date((updated.trial_end ?? Math.floor(now.getTime() / 1000)) * 1000).toISOString(),
      appliedTo: 'stripe',
    };
  }

  // ── email ────────────────────────────────────────────────────────────────

  private async notifyAdminsOnce(operator: OperatorForApproval): Promise<void> {
    // Claim first, so a retried webhook never emails twice.
    const { data: claimed, error } = await this.supabase
      .db()
      .from('operators')
      .update({ approval_requested_at: new Date().toISOString() })
      .eq('id', operator.id)
      .is('approval_requested_at', null)
      .select('id');
    if (error) throw error;
    if (!claimed || claimed.length === 0) return;

    try {
      const [admins, operatorEmail] = await Promise.all([
        fetchAdminEmails(this.supabase.db()),
        fetchOperatorEmail(this.supabase.db(), operator.user_id).catch(() => null),
      ]);
      if (admins.length === 0) {
        this.logger.error({ operatorId: operator.id }, 'signup approval: no admin users to notify');
        return;
      }
      await this.deliver(
        'admin',
        admins,
        pendingApprovalAdminEmail({
          businessName: operator.business_name,
          operatorEmail,
          category: operator.category,
          operatorId: operator.id,
          appUrl: this.appUrl(),
        }),
        operator.id,
      );
    } catch (err) {
      this.logger.error({ operatorId: operator.id, err: (err as Error).message }, 'signup approval: admin email failed');
    }
  }

  private async notifyOperator(operator: OperatorForApproval, trialEndsAt: string | null): Promise<void> {
    try {
      const to = await fetchOperatorEmail(this.supabase.db(), operator.user_id);
      if (!to) {
        this.logger.error({ operatorId: operator.id }, 'signup approval: operator has no email');
        return;
      }
      await this.deliver(
        'operator',
        to,
        approvedOperatorEmail({ businessName: operator.business_name, trialEndsAt, appUrl: this.appUrl() }),
        operator.id,
      );
    } catch (err) {
      this.logger.error({ operatorId: operator.id, err: (err as Error).message }, 'signup approval: operator email failed');
    }
  }

  private async deliver(
    audience: 'admin' | 'operator',
    to: string | string[],
    mail: ApprovalEmail,
    operatorId: string,
  ): Promise<void> {
    const res = await this.email.send({ to, subject: mail.subject, html: mail.html, text: mail.text });
    if (res.delivered) {
      this.logger.info({ operatorId, audience }, 'signup approval email sent');
    } else {
      this.logger.error(
        { operatorId, audience, reason: res.reason, detail: res.detail },
        'signup approval email NOT sent',
      );
    }
  }

  private appUrl(): string {
    return this.env.APP_URL.replace(/\/$/, '');
  }

  private async fetchOperator(operatorId: string): Promise<OperatorForApproval | null> {
    const { data, error } = await this.supabase
      .db()
      .from('operators')
      .select(
        'id, user_id, business_name, category, approved_at, subscription_status, stripe_subscription_id, trial_ends_at',
      )
      .eq('id', operatorId)
      .maybeSingle();
    if (error) throw error;
    return data;
  }
}

interface OperatorForApproval {
  readonly id: string;
  readonly user_id: string;
  readonly business_name: string;
  readonly category: string | null;
  readonly approved_at: string | null;
  readonly subscription_status: string | null;
  readonly stripe_subscription_id: string | null;
  readonly trial_ends_at: string | null;
}
