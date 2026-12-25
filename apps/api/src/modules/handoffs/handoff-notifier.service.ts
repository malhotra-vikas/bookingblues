import { Inject, Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';

import { EmailService } from '../../common/email/email.service';
import { fetchAdminEmails, fetchOperatorEmail } from '../../common/email/staff-recipients';
import { SupabaseService } from '../../common/supabase/supabase.service';
import { ENV_TOKEN } from '../../config/config.module';
import type { Env } from '../../config/env';
import { collectsIntakeAnswers } from '../ai/category-profile';

import { callerReplyEmail, handoffEmails, type HandoffEmail, type HandoffEmailContent } from './handoff-emails';

/** Callers text in bursts; one email covers a burst and links to the whole conversation. */
const CALLER_REPLY_EMAIL_GAP_MS = 5 * 60_000;

/**
 * Emails the operator and every Randy's Wrench admin when a caller needs a person.
 * Never throws: a mail problem must not stop the handoff, so failures are logged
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
  ) {
    this.logger.setContext(HandoffNotifierService.name);
  }

  async notify(args: {
    operator: { id: string; user_id: string; business_name: string };
    conversationId: string;
    callerPhoneE164: string;
    content: HandoffEmailContent;
    /** The last text the caller got, when it isn't the standard handoff text. */
    callerWasTold?: string;
  }): Promise<void> {
    const log = { operatorId: args.operator.id, conversationId: args.conversationId };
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
  }

  /** The operator owns this conversation and the caller texted again. */
  async notifyCallerReply(args: {
    operator: { id: string; user_id: string; category: string | null };
    conversationId: string;
    callerPhoneE164: string;
    messageBody: string;
  }): Promise<void> {
    const log = { operatorId: args.operator.id, conversationId: args.conversationId };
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
        messageBody: collectsIntakeAnswers(args.operator.category) ? null : args.messageBody,
      });
      await this.deliver('operator', to, email, log);
    } catch (err) {
      this.callerReplyEmailedAt.delete(args.conversationId);
      this.logger.error({ ...log, err: (err as Error).message }, 'caller reply email failed');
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
