import { Body, Controller, HttpCode, Post } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { PinoLogger } from 'nestjs-pino';
import { z } from 'zod';

import { fetchOperatorEmail } from '../../common/email/staff-recipients';
import { ZodBodyPipe } from '../../common/pipes/zod-body.pipe';
import { SupabaseService } from '../../common/supabase/supabase.service';

import { LeadNotifierService } from './lead-notifier.service';

const NotifyLeadSchema = z.object({
  user_id: z.string().uuid(),
  email: z.string().email(),
  business_name: z.string().trim().min(1).max(120),
  phone_e164: z
    .string()
    .regex(/^\+[1-9]\d{6,14}$/, 'phone must be E.164 (+15551234567)'),
  /**
   * Optional sales-rep referral entered at signup: the rep's email address. If it
   * matches a rep, the lead is assigned to them. Anything else is ignored.
   */
  sales_ref: z.string().trim().max(254).optional(),
});

type NotifyLeadDto = z.infer<typeof NotifyLeadSchema>;

/** The form calls this right after signup, so an older account is not a new lead. */
const NEW_SIGNUP_WINDOW_MS = 15 * 60_000;

/**
 * Public new-lead notifier. Called fire-and-forget from the signup form after
 * Supabase Auth `signUp` succeeds. The caller has no session yet (their email is
 * unconfirmed), so the request is checked against the auth user it names and each
 * signup is announced once. Always 202: the signup already worked.
 */
@Controller('leads')
export class LeadsController {
  private readonly announced = new Set<string>();

  constructor(
    private readonly notifier: LeadNotifierService,
    private readonly supabase: SupabaseService,
    private readonly logger: PinoLogger,
  ) {
    this.logger.setContext(LeadsController.name);
  }

  @Post('notify')
  @HttpCode(202)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  async notify(@Body(new ZodBodyPipe(NotifyLeadSchema)) body: NotifyLeadDto): Promise<{ ok: true }> {
    if (this.announced.has(body.user_id) || !(await this.isNewSignup(body))) return { ok: true };
    this.announced.add(body.user_id);
    setTimeout(() => this.announced.delete(body.user_id), NEW_SIGNUP_WINDOW_MS).unref();

    const ownerUserId = body.sales_ref ? await this.assignToRep(body.user_id, body.sales_ref) : null;
    await this.notifier.notifyAdmins({
      email: body.email,
      businessName: body.business_name,
      phoneE164: body.phone_e164,
      ownerUserId,
      addedByRep: false,
    });
    return { ok: true };
  }

  private async isNewSignup(body: NotifyLeadDto): Promise<boolean> {
    const { data, error } = await this.supabase.db().auth.admin.getUserById(body.user_id);
    if (error || !data.user) return false;
    return (
      data.user.email?.toLowerCase() === body.email.toLowerCase() &&
      Date.now() - new Date(data.user.created_at).getTime() < NEW_SIGNUP_WINDOW_MS
    );
  }

  /**
   * Assign the lead to the rep whose email was entered at signup. Returns the
   * rep's user id, or null if the reference is unknown or anything fails; the
   * lead then shows as unassigned. Never throws.
   */
  private async assignToRep(leadUserId: string, salesRef: string): Promise<string | null> {
    const ref = salesRef.toLowerCase();
    try {
      const { data: reps, error } = await this.supabase.db().from('sales_reps').select('user_id');
      if (error) throw error;
      const emails = await Promise.all(
        reps.map(async (r) => ({
          userId: r.user_id,
          email: await fetchOperatorEmail(this.supabase.db(), r.user_id).catch(() => null),
        })),
      );
      const rep = emails.find((e) => e.email?.toLowerCase() === ref);
      if (!rep) {
        this.logger.info({ leadUserId }, 'leads: referral did not match a sales rep; left unassigned');
        return null;
      }
      const { error: claimErr } = await this.supabase
        .db()
        .from('lead_claims')
        .upsert(
          { user_id: leadUserId, claimed_by_user_id: rep.userId, claimed_at: new Date().toISOString() },
          { onConflict: 'user_id' },
        );
      if (claimErr) throw claimErr;
      return rep.userId;
    } catch (err) {
      this.logger.warn({ leadUserId, err: (err as Error).message }, 'leads: referral failed; left unassigned');
      return null;
    }
  }
}
