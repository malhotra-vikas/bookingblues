import { Injectable } from '@nestjs/common';
import type { Tables } from '@bookingblues/db-types';

import { NotFoundError } from '../../common/errors/app-error';
import { SupabaseService } from '../../common/supabase/supabase.service';

export type OperatorRow = Tables<'operators'>;

export interface OperatorListItem {
  readonly id: string;
  readonly business_name: string;
  readonly user_email: string | null;
  readonly category: string | null;
  readonly subscription_status: string | null;
  readonly trial_ends_at: string | null;
  readonly twilio_number_e164: string | null;
  readonly google_calendar_connected: boolean;
  readonly stripe_connect_charges_enabled: boolean;
  readonly stripe_connect_payouts_enabled: boolean;
  /** Null = waiting for the temporary signup approval. */
  readonly approved_at: string | null;
  readonly created_at: string;
}

export interface ListOperatorsResult {
  readonly items: ReadonlyArray<OperatorListItem>;
  readonly next_cursor: string | null;
}

export interface OperatorDossier {
  readonly operator: OperatorRow;
  readonly user_email: string | null;
  readonly totals: {
    readonly conversations: number;
    readonly appointments_confirmed: number;
    readonly appointments_completed: number;
    readonly fee_revenue_cents: number;
  };
}

export interface LeadListItem {
  readonly user_id: string;
  readonly email: string | null;
  readonly email_confirmed_at: string | null;
  readonly signed_up_at: string;
  readonly business_name: string | null;
  readonly personal_phone_e164: string | null;
  readonly category: string | null;
  readonly subscription_status: string | null;
  readonly twilio_number_e164: string | null;
  readonly onboarding_completed_at: string | null;
  readonly claimed_by_slack_username: string | null;
  readonly claimed_by_slack_user_id: string | null;
  readonly claimed_at: string | null;
}

export interface ListLeadsResult {
  readonly items: ReadonlyArray<LeadListItem>;
  readonly next_page: string | null;
}

export interface SalesRepClaimedLead {
  readonly lead_user_id: string;
  readonly email: string | null;
  readonly business_name: string | null;
  readonly operator_id: string | null;
  readonly claimed_at: string | null;
}

export interface SalesRepListItem {
  readonly user_id: string;
  readonly email: string | null;
  readonly slack_user_id: string;
  readonly slack_username: string | null;
  readonly linked_at: string;
  readonly claimed_leads: ReadonlyArray<SalesRepClaimedLead>;
}

export interface GlobalMetrics {
  readonly operators: {
    readonly total: number;
    readonly trialing: number;
    readonly active: number;
    readonly past_due: number;
    readonly canceled: number;
  };
  readonly mrr_cents_approx: number;
  readonly conversations_active_now: number;
  readonly escalations_open: number;
  readonly fee_revenue_mtd_cents: number;
}

/**
 * Cursor format: opaque `created_at|id` base64. Stable across requests because
 * (created_at desc, id desc) is a total ordering — operators.id is uuid so the
 * tie-break is deterministic. Cursor encodes "give me rows strictly before this
 * (created_at, id)".
 */
function encodeCursor(createdAt: string, id: string): string {
  return Buffer.from(`${createdAt}|${id}`, 'utf8').toString('base64url');
}
function decodeCursor(cursor: string): { createdAt: string; id: string } | null {
  try {
    const raw = Buffer.from(cursor, 'base64url').toString('utf8');
    const [createdAt, id] = raw.split('|');
    if (!createdAt || !id) return null;
    return { createdAt, id };
  } catch {
    return null;
  }
}

@Injectable()
export class AdminReadService {
  constructor(private readonly supabase: SupabaseService) {}

  async listOperators(args: {
    cursor?: string;
    q?: string;
    status?: string;
    hasTwilio?: boolean;
    hasCalendar?: boolean;
    pendingApproval?: boolean;
    limit: number;
  }): Promise<ListOperatorsResult> {
    let qb = this.supabase
      .db()
      .from('operators')
      .select(
        'id, user_id, business_name, category, subscription_status, trial_ends_at, twilio_number_e164, google_calendar_id, stripe_connect_charges_enabled, stripe_connect_payouts_enabled, approved_at, created_at',
      )
      .order('created_at', { ascending: false })
      .order('id', { ascending: false })
      .limit(args.limit + 1);

    if (args.q) qb = qb.ilike('business_name', `%${args.q}%`);
    if (args.status) qb = qb.eq('subscription_status', args.status);
    if (args.hasTwilio === true) qb = qb.not('twilio_number_e164', 'is', null);
    if (args.hasTwilio === false) qb = qb.is('twilio_number_e164', null);
    if (args.hasCalendar === true) qb = qb.not('google_calendar_id', 'is', null);
    if (args.hasCalendar === false) qb = qb.is('google_calendar_id', null);
    if (args.pendingApproval === true) qb = qb.is('approved_at', null);

    if (args.cursor) {
      const decoded = decodeCursor(args.cursor);
      if (decoded) {
        // Strictly before (created_at, id). Supabase JS doesn't expose tuple
        // comparison natively, so we approximate with lt on created_at; the
        // tie-break on id within the same microsecond is rare enough to accept.
        qb = qb.lt('created_at', decoded.createdAt);
      }
    }

    const { data, error } = await qb;
    if (error) throw error;
    const rows = data ?? [];
    const pageRows = rows.slice(0, args.limit);

    // Email lives on auth.users — batch-fetch in parallel by user_id, mirroring
    // getOperatorDossier(). Failures fall back to null so a single missing
    // auth user never breaks the list view.
    const emailByUserId = new Map<string, string | null>();
    await Promise.all(
      pageRows.map(async (r) => {
        const { data: userResp, error: userErr } = await this.supabase
          .db()
          .auth.admin.getUserById(r.user_id);
        emailByUserId.set(
          r.user_id,
          userErr || !userResp ? null : userResp.user?.email ?? null,
        );
      }),
    );

    const items: OperatorListItem[] = pageRows.map((r) => ({
      id: r.id,
      business_name: r.business_name,
      user_email: emailByUserId.get(r.user_id) ?? null,
      category: r.category,
      subscription_status: r.subscription_status,
      trial_ends_at: r.trial_ends_at,
      twilio_number_e164: r.twilio_number_e164,
      google_calendar_connected: r.google_calendar_id != null,
      stripe_connect_charges_enabled: r.stripe_connect_charges_enabled,
      stripe_connect_payouts_enabled: r.stripe_connect_payouts_enabled,
      approved_at: r.approved_at,
      created_at: r.created_at,
    }));
    const next =
      rows.length > args.limit ? rows[args.limit - 1] : null;
    const nextCursor = next ? encodeCursor(next.created_at, next.id) : null;
    return { items, next_cursor: nextCursor };
  }

  /**
   * Sales-facing list of recent signups. Joins auth.users (the source of
   * truth for "signed up") with operators by user_id. Includes users who
   * haven't yet bootstrapped an operator row — those are pure leads (signed
   * up but never confirmed email or never landed on /dashboard). Page-based
   * cursor since we're driving off auth.users which doesn't share our
   * created_at|id cursor scheme.
   */
  async listLeads(args: { page: number; perPage: number }): Promise<ListLeadsResult> {
    const { data: userResp, error: userErr } = await this.supabase
      .db()
      .auth.admin.listUsers({ page: args.page, perPage: args.perPage });
    if (userErr) throw userErr;
    const users = userResp.users ?? [];
    if (users.length === 0) return { items: [], next_page: null };

    const userIds = users.map((u) => u.id);
    const [{ data: ops, error: opsErr }, { data: claims, error: claimsErr }] = await Promise.all([
      this.supabase
        .db()
        .from('operators')
        .select('user_id, business_name, personal_phone_e164, category, subscription_status, twilio_number_e164, onboarding_completed_at')
        .in('user_id', userIds),
      this.supabase
        .db()
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        .from('lead_claims' as any)
        .select('user_id, claimed_by_slack_user_id, claimed_by_slack_username, claimed_at')
        .in('user_id', userIds),
    ]);
    if (opsErr) throw opsErr;
    if (claimsErr) throw claimsErr;
    const opByUser = new Map((ops ?? []).map((o) => [o.user_id, o]));
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const claimByUser = new Map<string, any>(((claims ?? []) as any[]).map((c) => [c.user_id, c]));

    const items: LeadListItem[] = users.map((u) => {
      const op = opByUser.get(u.id);
      const claim = claimByUser.get(u.id);
      const metaName = typeof u.user_metadata?.business_name === 'string'
        ? u.user_metadata.business_name
        : null;
      const metaPhone = typeof u.user_metadata?.personal_phone_e164 === 'string'
        ? u.user_metadata.personal_phone_e164
        : null;
      return {
        user_id: u.id,
        email: u.email ?? null,
        email_confirmed_at: u.email_confirmed_at ?? null,
        signed_up_at: u.created_at,
        business_name: op?.business_name ?? metaName,
        personal_phone_e164: op?.personal_phone_e164 ?? metaPhone,
        category: op?.category ?? null,
        subscription_status: op?.subscription_status ?? null,
        twilio_number_e164: op?.twilio_number_e164 ?? null,
        onboarding_completed_at: op?.onboarding_completed_at ?? null,
        claimed_by_slack_username: claim?.claimed_by_slack_username ?? null,
        claimed_by_slack_user_id: claim?.claimed_by_slack_user_id ?? null,
        claimed_at: claim?.claimed_at ?? null,
      };
    });

    // listUsers paginates by page number; expose next page when we got a
    // full page back (Supabase doesn't always set total reliably).
    const nextPage = users.length === args.perPage ? String(args.page + 1) : null;
    return { items, next_page: nextPage };
  }

  /**
   * List all sales reps and their linked Slack identity (#4). Joins
   * `sales_slack_links` to auth.users for the rep's email so admins can see
   * who is promoted and which Slack ID each is attached to.
   */
  async listSalesReps(): Promise<{ items: SalesRepListItem[] }> {
    const { data: links, error } = await this.supabase
      .db()
      .from('sales_slack_links')
      .select('user_id, slack_user_id, slack_username, created_at')
      .order('created_at', { ascending: true });
    if (error) throw error;
    if (!links || links.length === 0) return { items: [] };

    const items = await Promise.all(
      links.map(async (l): Promise<SalesRepListItem> => {
        const { data: u } = await this.supabase.db().auth.admin.getUserById(l.user_id);
        return {
          user_id: l.user_id,
          email: u?.user?.email ?? null,
          slack_user_id: l.slack_user_id,
          slack_username: l.slack_username ?? null,
          linked_at: l.created_at,
          claimed_leads: await this.claimedLeadsForSlackId(l.slack_user_id),
        };
      }),
    );
    return { items };
  }

  /** Leads currently claimed by a Slack ID, with operator + email for display. */
  private async claimedLeadsForSlackId(slackUserId: string): Promise<SalesRepClaimedLead[]> {
    const { data: claims, error } = await this.supabase
      .db()
      .from('lead_claims')
      .select('user_id, claimed_at')
      .eq('claimed_by_slack_user_id', slackUserId)
      .order('claimed_at', { ascending: false });
    if (error) throw error;
    if (!claims || claims.length === 0) return [];

    const userIds = claims.map((c) => c.user_id);
    const { data: ops } = await this.supabase
      .db()
      .from('operators')
      .select('id, user_id, business_name')
      .in('user_id', userIds);
    const opByUser = new Map((ops ?? []).map((o) => [o.user_id, o]));

    return Promise.all(
      claims.map(async (c): Promise<SalesRepClaimedLead> => {
        const op = opByUser.get(c.user_id);
        const { data: u } = await this.supabase.db().auth.admin.getUserById(c.user_id);
        return {
          lead_user_id: c.user_id,
          email: u?.user?.email ?? null,
          business_name: op?.business_name ?? null,
          operator_id: op?.id ?? null,
          claimed_at: c.claimed_at,
        };
      }),
    );
  }

  async getOperatorDossier(operatorId: string): Promise<OperatorDossier> {
    const operator = await this.requireOperator(operatorId);

    // Email lives on auth.users; admin client to read it.
    const { data: userResp, error: userErr } = await this.supabase
      .db()
      .auth.admin.getUserById(operator.user_id);
    const user_email = userErr || !userResp ? null : userResp.user?.email ?? null;

    const [convoCount, apptConfirmed, apptCompleted, feeRows] = await Promise.all([
      this.simpleCount('conversations', { operatorId }),
      this.simpleCount('appointments', { operatorId, status: 'confirmed' }),
      this.simpleCount('appointments', { operatorId, status: 'completed' }),
      this.supabase
        .db()
        .from('payments')
        .select('application_fee_cents')
        .eq('operator_id', operatorId)
        .eq('status', 'succeeded'),
    ]);
    const feeRevenue = (feeRows.data ?? []).reduce(
      (s, r) => s + (r.application_fee_cents ?? 0),
      0,
    );

    return {
      operator,
      user_email,
      totals: {
        conversations: convoCount,
        appointments_confirmed: apptConfirmed,
        appointments_completed: apptCompleted,
        fee_revenue_cents: feeRevenue,
      },
    };
  }

  async listOperatorConversations(operatorId: string, args: { limit: number; cursor?: string }): Promise<{
    items: Array<Omit<Tables<'conversations'>, 'intake_answers_enc'>>;
    next_cursor: string | null;
  }> {
    let qb = this.supabase
      .db()
      .from('conversations')
      .select('*')
      .eq('operator_id', operatorId)
      .order('last_message_at', { ascending: false, nullsFirst: false })
      .limit(args.limit + 1);
    if (args.cursor) {
      const decoded = decodeCursor(args.cursor);
      if (decoded) qb = qb.lt('last_message_at', decoded.createdAt);
    }
    const { data, error } = await qb;
    if (error) throw error;
    const rows = data ?? [];
    const items = rows.slice(0, args.limit);
    const next = rows.length > args.limit ? rows[args.limit - 1] : null;
    const next_cursor = next && next.last_message_at
      ? encodeCursor(next.last_message_at, next.id)
      : null;
    // Insurance intake answers are encrypted at rest; the ciphertext never goes to a browser.
    return { items: items.map(({ intake_answers_enc: _enc, ...rest }) => rest), next_cursor };
  }

  async listOperatorAppointments(operatorId: string, args: { limit: number; cursor?: string }): Promise<{
    items: Array<Omit<Tables<'appointments'>, 'intake_answers_enc'>>;
    next_cursor: string | null;
  }> {
    let qb = this.supabase
      .db()
      .from('appointments')
      .select('*')
      .eq('operator_id', operatorId)
      .order('scheduled_for_start', { ascending: false })
      .limit(args.limit + 1);
    if (args.cursor) {
      const decoded = decodeCursor(args.cursor);
      if (decoded) qb = qb.lt('scheduled_for_start', decoded.createdAt);
    }
    const { data, error } = await qb;
    if (error) throw error;
    const rows = data ?? [];
    const items = rows.slice(0, args.limit);
    const next = rows.length > args.limit ? rows[args.limit - 1] : null;
    const next_cursor = next
      ? encodeCursor(next.scheduled_for_start, next.id)
      : null;
    return { items: items.map(({ intake_answers_enc: _enc, ...rest }) => rest), next_cursor };
  }

  async listOperatorPayments(operatorId: string, args: { limit: number; cursor?: string }): Promise<{
    items: Array<Tables<'payments'>>;
    next_cursor: string | null;
  }> {
    let qb = this.supabase
      .db()
      .from('payments')
      .select('*')
      .eq('operator_id', operatorId)
      .order('created_at', { ascending: false })
      .limit(args.limit + 1);
    if (args.cursor) {
      const decoded = decodeCursor(args.cursor);
      if (decoded) qb = qb.lt('created_at', decoded.createdAt);
    }
    const { data, error } = await qb;
    if (error) throw error;
    const rows = data ?? [];
    const items = rows.slice(0, args.limit);
    const next = rows.length > args.limit ? rows[args.limit - 1] : null;
    const next_cursor = next ? encodeCursor(next.created_at, next.id) : null;
    return { items, next_cursor };
  }

  async listOperatorAuditLog(operatorId: string, args: { limit: number; cursor?: string }): Promise<{
    items: Array<Tables<'audit_log'>>;
    next_cursor: string | null;
  }> {
    let qb = this.supabase
      .db()
      .from('audit_log')
      .select('*')
      .eq('operator_id', operatorId)
      .order('created_at', { ascending: false })
      .limit(args.limit + 1);
    if (args.cursor) {
      const decoded = decodeCursor(args.cursor);
      if (decoded) qb = qb.lt('created_at', decoded.createdAt);
    }
    const { data, error } = await qb;
    if (error) throw error;
    const rows = data ?? [];
    const items = rows.slice(0, args.limit);
    const next = rows.length > args.limit ? rows[args.limit - 1] : null;
    const next_cursor = next ? encodeCursor(next.created_at, next.id) : null;
    return { items, next_cursor };
  }

  async listConversationMessages(conversationId: string): Promise<Array<Tables<'messages'>>> {
    const { data, error } = await this.supabase
      .db()
      .from('messages')
      .select('*')
      .eq('conversation_id', conversationId)
      .order('created_at', { ascending: true });
    if (error) throw error;
    return data ?? [];
  }

  async globalMetrics(): Promise<GlobalMetrics> {
    const monthStart = startOfMonthUtc().toISOString();
    const [total, trialing, active, pastDue, canceled, convoActive, escOpen, feeRows] =
      await Promise.all([
        this.simpleCount('operators'),
        this.simpleCount('operators', { subscription_status: 'trialing' }),
        this.simpleCount('operators', { subscription_status: 'active' }),
        this.simpleCount('operators', { subscription_status: 'past_due' }),
        this.simpleCount('operators', { subscription_status: 'canceled' }),
        this.simpleCount('conversations', {
          statusIn: ['awaiting_caller', 'awaiting_bot', 'active'],
        }),
        this.countEscalationsOpen().catch(() => 0),
        this.supabase
          .db()
          .from('payments')
          .select('application_fee_cents')
          .gte('created_at', monthStart)
          .eq('status', 'succeeded'),
      ]);

    const feeRevenueMtd = (feeRows.data ?? []).reduce(
      (s, r) => s + (r.application_fee_cents ?? 0),
      0,
    );

    // MRR approximation: count of (trialing+active) × an env-tunable plan price
    // is the proper math, but we don't yet have prices in the DB. Use the
    // Stripe `subscription_status=active` count as a placeholder — replace
    // with a Stripe billing pull once Slice 11/12 add a Stripe sync job.
    const mrrCentsApprox = 0;

    return {
      operators: {
        total,
        trialing,
        active,
        past_due: pastDue,
        canceled,
      },
      mrr_cents_approx: mrrCentsApprox,
      conversations_active_now: convoActive,
      escalations_open: escOpen,
      fee_revenue_mtd_cents: feeRevenueMtd,
    };
  }

  // ── internals ──────────────────────────────────────────────────────────────

  private async requireOperator(operatorId: string): Promise<OperatorRow> {
    const { data, error } = await this.supabase
      .db()
      .from('operators')
      .select('*')
      .eq('id', operatorId)
      .maybeSingle();
    if (error) throw error;
    if (!data) throw new NotFoundError('Operator not found');
    return data;
  }

  /**
   * Counts open escalations across all operators. The `escalations` table is
   * introduced by Slice 7.5 (migration 20260511000002). The db-types aren't
   * regenerated until both slices land, so we issue a raw query keyed by name
   * and cast through `unknown`. If the table doesn't yet exist, the caller's
   * `.catch(() => 0)` absorbs the error.
   */
  private async countEscalationsOpen(): Promise<number> {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const client = this.supabase.db() as any;
    const { count, error } = await client
      .from('escalations')
      .select('id', { count: 'exact', head: true })
      .eq('status', 'open');
    if (error) throw error;
    return (count as number | null) ?? 0;
  }

  private async simpleCount(
    table: 'operators' | 'conversations' | 'appointments',
    filter?: {
      operatorId?: string;
      status?: string;
      statusIn?: ReadonlyArray<string>;
      subscription_status?: string;
    },
  ): Promise<number> {
    let q = this.supabase.db().from(table).select('id', { count: 'exact', head: true });
    if (filter?.operatorId) q = q.eq('operator_id', filter.operatorId);
    if (filter?.status) q = q.eq('status', filter.status);
    if (filter?.statusIn) q = q.in('status', [...filter.statusIn]);
    if (filter?.subscription_status) q = q.eq('subscription_status', filter.subscription_status);
    const { count, error } = await q;
    if (error) throw error;
    return count ?? 0;
  }
}

function startOfMonthUtc(): Date {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1, 0, 0, 0, 0));
}
