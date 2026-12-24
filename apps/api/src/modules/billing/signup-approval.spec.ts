import type { PinoLogger } from 'nestjs-pino';
import type Stripe from 'stripe';

import { ConflictError } from '../../common/errors/app-error';
import { APPROVAL_HOLD_DAYS, isApprovalPending } from './signup-approval';
import { SignupApprovalService } from './signup-approval.service';

const NOW = new Date('2026-12-04T15:00:00Z');
const NOW_UNIX = Math.floor(NOW.getTime() / 1000);
const ACTOR = { actorUserId: 'admin_1', ipAddress: null, userAgent: null };

interface TestOperator {
  id: string;
  user_id: string;
  business_name: string;
  category: string | null;
  approved_at: string | null;
  subscription_status: string | null;
  stripe_subscription_id: string | null;
  trial_ends_at: string | null;
}

const PENDING: TestOperator = {
  id: 'op_1',
  user_id: 'user_1',
  business_name: 'Acme Plumbing',
  category: 'plumbing',
  approved_at: null,
  subscription_status: 'trialing',
  stripe_subscription_id: 'sub_1',
  trial_ends_at: '2027-12-04T15:00:00Z',
};

function makeLogger(): PinoLogger {
  return { setContext: jest.fn(), info: jest.fn(), warn: jest.fn(), error: jest.fn() } as unknown as PinoLogger;
}

interface Update {
  patch: Record<string, unknown>;
  filters: Array<[string, unknown]>;
}

/**
 * Supabase stand-in for the operators table. A conditional update
 * (`.is(col, null)`) only "matches" while that column is still null on the
 * operator row, like the real claim.
 */
function setup(opts: {
  operator: TestOperator;
  liveSub?: Partial<Stripe.Subscription>;
  updatedSub?: Partial<Stripe.Subscription>;
  gate?: boolean;
  trialDays?: number;
  admins?: string[];
}) {
  const row: Record<string, unknown> = { ...opts.operator, approval_requested_at: null };
  const updates: Update[] = [];
  const db = {
    from: () => ({
      select: () => ({
        eq: () => ({ maybeSingle: () => Promise.resolve({ data: { ...row }, error: null }) }),
      }),
      update: (patch: Record<string, unknown>) => {
        const u: Update = { patch, filters: [] };
        updates.push(u);
        const apply = (): { matched: boolean } => {
          const matched = u.filters.every(([col, v]) => col === 'id' || row[col] === v);
          if (matched) Object.assign(row, patch);
          return { matched };
        };
        const chain = {
          eq: (col: string, v: unknown) => {
            u.filters.push([col, v]);
            return chain;
          },
          is: (col: string, v: unknown) => {
            u.filters.push([col, v]);
            return chain;
          },
          select: () => {
            const { matched } = apply();
            return Promise.resolve({ data: matched ? [{ id: row.id }] : [], error: null });
          },
          then: (resolve: (v: unknown) => void) => {
            apply();
            resolve({ error: null });
          },
        };
        return chain;
      },
    }),
    auth: {
      admin: {
        getUserById: () => Promise.resolve({ data: { user: { email: 'owner@acme.test' } }, error: null }),
        listUsers: () =>
          Promise.resolve({
            data: {
              users: (opts.admins ?? ['boss@randyswrench.com']).map((email) => ({
                email,
                app_metadata: { role: 'admin' },
              })),
            },
            error: null,
          }),
      },
    },
  };
  const subRetrieve = jest.fn().mockResolvedValue({ id: 'sub_1', status: 'trialing', trial_end: NOW_UNIX + 7 * 86_400, ...opts.liveSub });
  const subUpdate = jest.fn().mockResolvedValue({ status: 'trialing', trial_end: NOW_UNIX + 7 * 86_400, ...opts.updatedSub });
  const stripe = { client: () => ({ subscriptions: { retrieve: subRetrieve, update: subUpdate } }) };
  const audit = { write: jest.fn().mockResolvedValue(undefined) };
  const email = { send: jest.fn().mockResolvedValue({ delivered: true }) };
  const env = {
    SIGNUP_APPROVAL_REQUIRED: opts.gate ?? true,
    TRIAL_DAYS: opts.trialDays ?? 7,
    APP_URL: 'https://randyswrench.com/',
  };
  const service = new SignupApprovalService(
    stripe as never,
    { db: () => db } as never,
    audit as never,
    email as never,
    makeLogger(),
    env as never,
  );
  return { service, row, updates, subRetrieve, subUpdate, audit, email };
}

const SUB = { id: 'sub_1', status: 'trialing' } as Stripe.Subscription;

describe('isApprovalPending', () => {
  it('is pending only when the gate is on and the operator has no approval', () => {
    expect(isApprovalPending(true, { approved_at: null })).toBe(true);
    expect(isApprovalPending(true, { approved_at: '2026-12-01T00:00:00Z' })).toBe(false);
    expect(isApprovalPending(false, { approved_at: null })).toBe(false);
  });
});

describe('SignupApprovalService.onSubscription', () => {
  beforeEach(() => {
    jest.useFakeTimers({ now: NOW });
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  it('holds a new trial until approval and emails the admins once', async () => {
    const { service, subUpdate, email, audit, row } = setup({ operator: PENDING });

    await service.onSubscription(SUB, 'op_1');

    const holdEnd = NOW_UNIX + APPROVAL_HOLD_DAYS * 86_400;
    expect(subUpdate).toHaveBeenCalledWith('sub_1', { trial_end: holdEnd, proration_behavior: 'none' });
    expect(audit.write).toHaveBeenCalledWith(expect.objectContaining({ action: 'trial.held_pending_approval' }));
    expect(email.send).toHaveBeenCalledTimes(1);
    expect(email.send).toHaveBeenCalledWith(
      expect.objectContaining({
        to: ['boss@randyswrench.com'],
        subject: 'New signup waiting for approval: Acme Plumbing',
      }),
    );
    expect(String(email.send.mock.calls[0][0].html)).toContain('https://randyswrench.com/admin/operators/op_1');
    expect(row.approval_requested_at).toBe(NOW.toISOString());

    // The hold fires subscription.updated: already held, already emailed → nothing more.
    subUpdate.mockClear();
    email.send.mockClear();
    await service.onSubscription(SUB, 'op_1');
    expect(email.send).not.toHaveBeenCalled();
  });

  it('does not re-hold a trial that is already held', async () => {
    const { service, subUpdate } = setup({
      operator: PENDING,
      liveSub: { trial_end: NOW_UNIX + APPROVAL_HOLD_DAYS * 86_400 },
    });
    await service.onSubscription(SUB, 'op_1');
    expect(subUpdate).not.toHaveBeenCalled();
  });

  it('leaves a trial the trial guard already ended (live status active), but still emails the admins', async () => {
    const { service, subUpdate, email } = setup({ operator: PENDING, liveSub: { status: 'active', trial_end: null } });
    await service.onSubscription(SUB, 'op_1');
    expect(subUpdate).not.toHaveBeenCalled();
    expect(email.send).toHaveBeenCalledTimes(1);
  });

  it('does nothing for an approved operator or when the gate is off', async () => {
    const approved = setup({ operator: { ...PENDING, approved_at: '2026-12-01T00:00:00Z' } });
    await approved.service.onSubscription(SUB, 'op_1');
    expect(approved.subRetrieve).not.toHaveBeenCalled();
    expect(approved.email.send).not.toHaveBeenCalled();

    const off = setup({ operator: PENDING, gate: false });
    await off.service.onSubscription(SUB, 'op_1');
    expect(off.subRetrieve).not.toHaveBeenCalled();
    expect(off.email.send).not.toHaveBeenCalled();
  });
});

describe('SignupApprovalService.approve', () => {
  it('approves, starts the Stripe trial now for TRIAL_DAYS, audits, and emails the operator', async () => {
    const { service, row, subUpdate, audit, email, updates } = setup({ operator: PENDING });

    const r = await service.approve({ operatorId: 'op_1', actor: ACTOR, now: NOW });

    expect(subUpdate).toHaveBeenCalledWith('sub_1', {
      trial_end: NOW_UNIX + 7 * 86_400,
      proration_behavior: 'none',
    });
    expect(r).toEqual({
      approved_at: NOW.toISOString(),
      trial_ends_at: '2026-12-11T15:00:00.000Z',
      trial_restarted: true,
    });
    expect(row.approved_at).toBe(NOW.toISOString());
    expect(row.approved_by).toBe('admin_1');
    expect(row.trial_ends_at).toBe('2026-12-11T15:00:00.000Z');
    // approved_at is written before Stripe moves the trial (see the service).
    expect(updates[0]?.patch).toEqual({ approved_at: NOW.toISOString(), approved_by: 'admin_1' });
    expect(audit.write).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'operator.approved',
        metadata: expect.objectContaining({ trial_restarted_on: 'stripe', new_trial_ends_at: '2026-12-11T15:00:00.000Z' }),
      }),
    );
    expect(email.send).toHaveBeenCalledWith(
      expect.objectContaining({ to: 'owner@acme.test', subject: "You’re approved: pick your Randy's Wrench number" }),
    );
    expect(String(email.send.mock.calls[0][0].text)).toContain('December 11, 2026');
  });

  it('comped trial (no subscription): restarts our row only', async () => {
    const { service, subUpdate, row } = setup({ operator: { ...PENDING, stripe_subscription_id: null } });
    const r = await service.approve({ operatorId: 'op_1', actor: ACTOR, now: NOW });
    expect(subUpdate).not.toHaveBeenCalled();
    expect(r.trial_restarted).toBe(true);
    expect(row.trial_ends_at).toBe('2026-12-11T15:00:00.000Z');
  });

  it('not in a trial (no checkout yet, or trial guard ended it): approves without touching billing', async () => {
    const noCheckout = setup({ operator: { ...PENDING, subscription_status: null, stripe_subscription_id: null } });
    const r1 = await noCheckout.service.approve({ operatorId: 'op_1', actor: ACTOR, now: NOW });
    expect(r1).toEqual({ approved_at: NOW.toISOString(), trial_ends_at: null, trial_restarted: false });

    const ended = setup({ operator: PENDING, liveSub: { status: 'active' } });
    const r2 = await ended.service.approve({ operatorId: 'op_1', actor: ACTOR, now: NOW });
    expect(ended.subUpdate).not.toHaveBeenCalled();
    expect(r2.trial_restarted).toBe(false);
  });

  it('refuses an operator that is already approved', async () => {
    const { service, subUpdate } = setup({ operator: { ...PENDING, approved_at: '2026-12-01T00:00:00Z' } });
    await expect(service.approve({ operatorId: 'op_1', actor: ACTOR, now: NOW })).rejects.toBeInstanceOf(ConflictError);
    expect(subUpdate).not.toHaveBeenCalled();
  });

  it('rolls the approval back when Stripe fails, so it can be retried', async () => {
    const { service, row, subUpdate, email } = setup({ operator: PENDING });
    subUpdate.mockRejectedValueOnce(new Error('stripe down'));
    await expect(service.approve({ operatorId: 'op_1', actor: ACTOR, now: NOW })).rejects.toThrow('stripe down');
    expect(row.approved_at).toBeNull();
    expect(row.approved_by).toBeNull();
    expect(email.send).not.toHaveBeenCalled();
  });
});
