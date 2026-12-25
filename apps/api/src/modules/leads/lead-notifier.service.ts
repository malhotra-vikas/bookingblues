import { Inject, Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';

import { EmailService } from '../../common/email/email.service';
import { fetchAdminEmails, fetchOperatorEmail } from '../../common/email/staff-recipients';
import { SupabaseService } from '../../common/supabase/supabase.service';
import { ENV_TOKEN } from '../../config/config.module';
import type { Env } from '../../config/env';

import { newLeadEmail } from './lead-email';

/** Emails every admin about a new signup. Never throws: the signup already worked. */
@Injectable()
export class LeadNotifierService {
  constructor(
    private readonly supabase: SupabaseService,
    private readonly email: EmailService,
    private readonly logger: PinoLogger,
    @Inject(ENV_TOKEN) private readonly env: Env,
  ) {
    this.logger.setContext(LeadNotifierService.name);
  }

  async notifyAdmins(lead: {
    email: string;
    businessName: string;
    phoneE164: string;
    ownerUserId: string | null;
    addedByRep: boolean;
  }): Promise<void> {
    try {
      const [admins, ownerEmail] = await Promise.all([
        fetchAdminEmails(this.supabase.db()),
        lead.ownerUserId ? fetchOperatorEmail(this.supabase.db(), lead.ownerUserId) : null,
      ]);
      if (admins.length === 0) {
        this.logger.error('new lead email: no admin users to notify');
        return;
      }
      const res = await this.email.send({
        to: admins,
        ...newLeadEmail({
          businessName: lead.businessName,
          email: lead.email,
          phoneE164: lead.phoneE164,
          ownerEmail,
          addedByRep: lead.addedByRep,
          appUrl: this.env.APP_URL.replace(/\/$/, ''),
        }),
      });
      if (!res.delivered) {
        this.logger.error({ reason: res.reason, detail: res.detail }, 'new lead email NOT sent');
      }
    } catch (err) {
      this.logger.error({ err: (err as Error).message }, 'new lead email failed');
    }
  }
}
