import { Inject, Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';

import { brandedEmailHtml, escapeHtml } from '../../common/email/email-layout';
import { EmailService } from '../../common/email/email.service';
import { fetchAdminEmails } from '../../common/email/staff-recipients';
import { SupabaseService } from '../../common/supabase/supabase.service';
import { TwilioService } from '../../common/twilio/twilio.service';
import { ENV_TOKEN } from '../../config/config.module';
import type { Env } from '../../config/env';
import { oncallAlertSms } from '../conversations/templates/sms-templates';

export interface OncallMessage {
  readonly subject: string;
  readonly paragraphs: ReadonlyArray<string>;
  /** Log lines, shown as they are. */
  readonly log?: string;
  /** Also text the on-call phones. */
  readonly page: boolean;
}

/** Reaches whoever is on call. Email and text are tried separately, so one covers for the other. */
@Injectable()
export class OncallNotifierService {
  constructor(
    private readonly email: EmailService,
    private readonly twilio: TwilioService,
    private readonly supabase: SupabaseService,
    @Inject(ENV_TOKEN) private readonly env: Env,
    private readonly logger: PinoLogger,
  ) {
    this.logger.setContext(OncallNotifierService.name);
  }

  /** True when at least one person was reached. Never throws. */
  async send(message: OncallMessage): Promise<boolean> {
    const [emailed, texted] = await Promise.all([
      this.sendEmail(message),
      message.page ? this.sendTexts(message.subject) : false,
    ]);
    if (!emailed && !texted) {
      this.logger.error({ subject: message.subject }, 'on-call alert reached nobody');
    }
    return emailed || texted;
  }

  private healthUrl(): string {
    return `${this.env.APP_URL.replace(/\/$/, '')}/admin/health`;
  }

  private async sendEmail(message: OncallMessage): Promise<boolean> {
    try {
      const to =
        this.env.ONCALL_EMAILS.length > 0
          ? this.env.ONCALL_EMAILS
          : await fetchAdminEmails(this.supabase.db());
      if (to.length === 0) {
        this.logger.warn('on-call email: nobody to send to');
        return false;
      }
      const log = message.log
        ? `<pre style="font-size:12px;line-height:1.5;color:#334155;background:#f1f5f9;padding:12px;border-radius:8px;white-space:pre-wrap;word-break:break-word;">${escapeHtml(message.log)}</pre>`
        : '';
      const res = await this.email.send({
        to,
        subject: message.subject,
        html: brandedEmailHtml({
          heading: escapeHtml(message.subject),
          bodyHtml: message.paragraphs.map((p) => `<p>${escapeHtml(p)}</p>`).join('') + log,
          cta: { label: 'Open Health', href: this.healthUrl() },
        }),
        text: [...message.paragraphs, message.log, this.healthUrl()].filter(Boolean).join('\n\n'),
      });
      if (!res.delivered) this.logger.warn({ reason: res.reason }, 'on-call email not sent');
      return res.delivered;
    } catch (err) {
      this.logger.warn({ err: (err as Error).message }, 'on-call email failed');
      return false;
    }
  }

  private async sendTexts(subject: string): Promise<boolean> {
    const from = this.env.ONCALL_SMS_FROM;
    if (!from) return false;
    const results = await Promise.all(
      this.env.ONCALL_PHONES.map(async (to) => {
        try {
          const res = await this.twilio.sendSms({ from, to, body: oncallAlertSms(subject, this.healthUrl()) });
          if (!('sid' in res)) this.logger.warn({ skipped: res.skipped }, 'on-call text not sent');
          return 'sid' in res;
        } catch (err) {
          this.logger.warn({ err: (err as Error).message }, 'on-call text failed');
          return false;
        }
      }),
    );
    return results.includes(true);
  }
}
