import { Inject, Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';

import { EmailService } from '../../common/email/email.service';
import { fetchAdminEmails, fetchOperatorEmail } from '../../common/email/staff-recipients';
import { SupabaseService } from '../../common/supabase/supabase.service';
import { TwilioService } from '../../common/twilio/twilio.service';
import { ENV_TOKEN } from '../../config/config.module';
import type { Env } from '../../config/env';
import { collectsIntakeAnswers } from '../ai/category-profile';
import {
  emergencyAlertSms,
  handoffAlertSms,
  handoffCallerReplySms,
} from '../conversations/templates/sms-templates';

import {
  callerReplyEmail,
  emergencyEmail,
  handoffEmails,
  type HandoffEmail,
  type HandoffEmailContent,
} from './handoff-emails';

/** Callers text in bursts; one email covers a burst and links to the whole conversation. */
const CALLER_REPLY_EMAIL_GAP_MS = 5 * 60_000;

interface HandoffOperator {
  readonly id: string;
  readonly user_id: string;
  readonly business_name: string;
  readonly category: string | null;
  readonly personal_phone_e164: string | null;
  readonly twilio_number_e164: string | null;
}

const EMERGENCY_REPEAT_MS = 30 * 60_000;

/**
 * Texts and emails the operator, and emails every Randy's Wrench admin, when a caller
 * needs a person. Never throws: a delivery problem must not stop the handoff, so failures are logged
 * loudly.
 */
@Injectable()
export class HandoffNotifierService {
  /** Per conversation. In memory: a restart costs at most one extra email. */
  private readonly callerReplyEmailedAt = new Map<string, number>();

  constructor(
    private readonly supabase: SupabaseService,
    private readonly email: EmailService,
    @Inject(ENV_TOKEN) private readonly env: Env,
    private readonly logger: PinoLogger,
    private readonly twilio: TwilioService,
  ) {
    this.logger.setContext(HandoffNotifierService.name);
  }

  async notify(args: {
    operator: HandoffOperator;
    conversationId: string;
    callerPhoneE164: string;
    content: HandoffEmailContent;
    /** The last text the caller got, when it isn't the standard handoff text. */
    callerWasTold?: string;
  }): Promise<void> {
    const log = { operatorId: args.operator.id, conversationId: args.conversationId };
    const smsSent = this.textOperator(
      args.operator,
      handoffAlertSms({
        callerPhoneE164: args.callerPhoneE164,
        reason: collectsIntakeAnswers(args.operator.category) ? null : args.content.sms,
        canReply: args.callerWasTold === undefined,
        link: this.conversationLink(args.conversationId),
      }),
      log,
    );
    try {
      const emails = handoffEmails({
        businessName: args.operator.business_name,
        callerPhoneE164: args.callerPhoneE164,
        conversationId: args.conversationId,
        operatorId: args.operator.id,
        appUrl: this.env.APP_URL.replace(/\/$/, ''),
        content: args.content,
        ...(args.callerWasTold ? { callerWasTold: args.callerWasTold } : {}),
      });
      const [operatorEmail, adminEmails] = await Promise.all([
        fetchOperatorEmail(this.supabase.db(), args.operator.user_id).catch((err: Error) => {
          this.logger.error({ ...log, err: err.message }, 'handoff email: operator lookup failed');
          return null;
        }),
        fetchAdminEmails(this.supabase.db()).catch((err: Error) => {
          this.logger.error({ ...log, err: err.message }, 'handoff email: admin lookup failed');
          return [] as string[];
        }),
      ]);

      const sends: Array<Promise<void>> = [];
      if (operatorEmail) sends.push(this.deliver('operator', operatorEmail, emails.operator, log));
      else this.logger.error(log, 'handoff email: operator has no email');
      if (adminEmails.length > 0) sends.push(this.deliver('admin', adminEmails, emails.admin, log));
      else this.logger.error(log, 'handoff email: no admin users to notify');
      await Promise.all(sends);
    } catch (err) {
      this.logger.error({ ...log, err: (err as Error).message }, 'handoff email failed');
    }
    await smsSent;
  }

  /** The operator owns this conversation and the caller texted again. */
  async notifyCallerReply(args: {
    operator: HandoffOperator;
    conversationId: string;
    callerPhoneE164: string;
    messageBody: string;
  }): Promise<void> {
    const log = { operatorId: args.operator.id, conversationId: args.conversationId };
    const body = collectsIntakeAnswers(args.operator.category) ? null : args.messageBody;
    // Every text goes to the phone, so the operator can answer from there. Not
    // when the operator is the caller (trying it out): it would echo their own text.
    if (args.operator.personal_phone_e164 !== args.callerPhoneE164) {
      await this.textOperator(
        args.operator,
        handoffCallerReplySms({
          callerPhoneE164: args.callerPhoneE164,
          body,
          link: this.conversationLink(args.conversationId),
        }),
        log,
      );
    }

    const now = Date.now();
    const last = this.callerReplyEmailedAt.get(args.conversationId);
    if (last !== undefined && now - last < CALLER_REPLY_EMAIL_GAP_MS) return;
    for (const [id, at] of this.callerReplyEmailedAt) {
      if (now - at >= CALLER_REPLY_EMAIL_GAP_MS) this.callerReplyEmailedAt.delete(id);
    }
    this.callerReplyEmailedAt.set(args.conversationId, now);
    try {
      const to = await fetchOperatorEmail(this.supabase.db(), args.operator.user_id);
      if (!to) {
        this.logger.error(log, 'caller reply email: operator has no email');
        return;
      }
      const email = callerReplyEmail({
        callerPhoneE164: args.callerPhoneE164,
        conversationId: args.conversationId,
        appUrl: this.env.APP_URL.replace(/\/$/, ''),
        messageBody: body,
      });
      await this.deliver('operator', to, email, log);
    } catch (err) {
      this.callerReplyEmailedAt.delete(args.conversationId);
      this.logger.error({ ...log, err: (err as Error).message }, 'caller reply email failed');
    }
  }

  /**
   * A caller described an emergency: text and email the operator, and flag the
   * conversation on the site. Once per half hour per conversation, because one
   * emergency usually comes in as several texts.
   */
  async notifyEmergency(args: {
    operator: HandoffOperator;
    conversationId: string;
    callerPhoneE164: string;
    reason: string;
  }): Promise<void> {
    const log = { operatorId: args.operator.id, conversationId: args.conversationId };
    if (!(await this.claimEmergency(args.conversationId, args.reason, log))) return;
    await Promise.all([
      this.textOperator(
        args.operator,
        emergencyAlertSms({
          callerPhoneE164: args.callerPhoneE164,
          reason: args.reason,
          link: this.conversationLink(args.conversationId),
        }),
        log,
      ),
      this.emailEmergency(args, log),
    ]);
  }

  private async emailEmergency(
    args: { operator: HandoffOperator; conversationId: string; callerPhoneE164: string; reason: string },
    log: { operatorId: string; conversationId: string },
  ): Promise<void> {
    try {
      const to = await fetchOperatorEmail(this.supabase.db(), args.operator.user_id);
      if (!to) {
        this.logger.error(log, 'emergency email: operator has no email');
        return;
      }
      const email = emergencyEmail({
        callerPhoneE164: args.callerPhoneE164,
        reason: args.reason,
        conversationId: args.conversationId,
        appUrl: this.env.APP_URL.replace(/\/$/, ''),
      });
      await this.deliver('operator', to, email, log);
    } catch (err) {
      this.logger.error({ ...log, err: (err as Error).message }, 'emergency email failed');
    }
  }

  /** False when this emergency was already alerted. A database problem never blocks the alert. */
  private async claimEmergency(
    conversationId: string,
    reason: string,
    log: { operatorId: string; conversationId: string },
  ): Promise<boolean> {
    const cutoff = new Date(Date.now() - EMERGENCY_REPEAT_MS).toISOString();
    const { data, error } = await this.supabase
      .db()
      .from('conversations')
      .update({
        emergency_at: new Date().toISOString(),
        emergency_reason: reason.slice(0, 300),
        emergency_handled_at: null,
      })
      .eq('id', conversationId)
      .or(`emergency_at.is.null,emergency_at.lt.${cutoff}`)
      .select('id');
    if (error) {
      this.logger.error({ ...log, err: error.message }, 'emergency flag failed; alerting anyway');
      return true;
    }
    return data.length > 0;
  }

  private conversationLink(conversationId: string): string {
    return `${this.env.APP_URL.replace(/\/$/, '')}/conversations/${conversationId}`;
  }

  private async textOperator(
    operator: HandoffOperator,
    body: string,
    log: { operatorId: string; conversationId: string },
  ): Promise<void> {
    if (!operator.personal_phone_e164 || !operator.twilio_number_e164) {
      this.logger.error(log, 'handoff text: operator has no phone or no number');
      return;
    }
    try {
      const res = await this.twilio.sendSms({
        from: operator.twilio_number_e164,
        to: operator.personal_phone_e164,
        body,
      });
      if ('sid' in res) this.logger.info({ ...log, sid: res.sid }, 'handoff text sent');
      else this.logger.error({ ...log, skipped: res.skipped }, 'handoff text NOT sent');
    } catch (err) {
      this.logger.error({ ...log, err: (err as Error).message }, 'handoff text failed');
    }
  }

  private async deliver(
    audience: 'operator' | 'admin',
    to: string | string[],
    content: HandoffEmail,
    log: { operatorId: string; conversationId: string },
  ): Promise<void> {
    const res = await this.email.send({ to, subject: content.subject, html: content.html, text: content.text });
    if (res.delivered) {
      this.logger.info({ ...log, audience }, 'handoff email sent');
    } else {
      this.logger.error(
        { ...log, audience, reason: res.reason, detail: res.detail },
        'handoff email NOT sent',
      );
    }
  }
}
