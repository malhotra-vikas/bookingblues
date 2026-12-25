import type { PinoLogger } from 'nestjs-pino';

import type { SupabaseService } from '../../common/supabase/supabase.service';
import type { LeadNotifierService } from './lead-notifier.service';
import { LeadsController } from './leads.controller';

const LEAD = '11111111-1111-4111-8111-111111111111';
const REP = '22222222-2222-4222-8222-222222222222';

function make(createdAt = new Date().toISOString()): {
  controller: LeadsController;
  notifyAdmins: jest.Mock;
  upsert: jest.Mock;
} {
  const users: Record<string, { email: string; created_at: string }> = {
    [LEAD]: { email: 'new@example.com', created_at: createdAt },
    [REP]: { email: 'Rep@example.com', created_at: '2026-01-01T00:00:00Z' },
  };
  const upsert = jest.fn().mockResolvedValue({ error: null });
  const db = {
    auth: {
      admin: {
        getUserById: (id: string) => Promise.resolve({ data: { user: users[id] ?? null }, error: null }),
      },
    },
    from: (table: string) =>
      table === 'sales_reps'
        ? { select: () => Promise.resolve({ data: [{ user_id: REP }], error: null }) }
        : { upsert },
  };
  const notifyAdmins = jest.fn().mockResolvedValue(undefined);
  const logger = { setContext: jest.fn(), info: jest.fn(), warn: jest.fn() } as unknown as PinoLogger;
  const controller = new LeadsController(
    { notifyAdmins } as unknown as LeadNotifierService,
    { db: () => db } as unknown as SupabaseService,
    logger,
  );
  return { controller, notifyAdmins, upsert };
}

const body = { user_id: LEAD, email: 'new@example.com', business_name: 'Acme', phone_e164: '+15555550123' };

describe('POST /leads/notify', () => {
  it('announces a new signup once', async () => {
    const { controller, notifyAdmins } = make();
    await controller.notify(body);
    await controller.notify(body);
    expect(notifyAdmins).toHaveBeenCalledTimes(1);
    expect(notifyAdmins).toHaveBeenCalledWith(expect.objectContaining({ ownerUserId: null }));
  });

  it('assigns the lead when the reference is a rep email, whatever its case', async () => {
    const { controller, notifyAdmins, upsert } = make();
    await controller.notify({ ...body, sales_ref: 'rep@EXAMPLE.com' });
    expect(upsert.mock.calls[0]?.[0]).toMatchObject({ user_id: LEAD, claimed_by_user_id: REP });
    expect(notifyAdmins).toHaveBeenCalledWith(expect.objectContaining({ ownerUserId: REP }));
  });

  it('an unknown reference leaves the lead unassigned', async () => {
    const { controller, notifyAdmins, upsert } = make();
    await expect(controller.notify({ ...body, sales_ref: 'nobody@example.com' })).resolves.toEqual({ ok: true });
    expect(upsert).not.toHaveBeenCalled();
    expect(notifyAdmins).toHaveBeenCalledTimes(1);
  });

  it('ignores an email that is not the account’s, unknown accounts and old accounts', async () => {
    const { controller, notifyAdmins } = make();
    await controller.notify({ ...body, email: 'someone@else.com' });
    await controller.notify({ ...body, user_id: '33333333-3333-4333-8333-333333333333' });
    expect(notifyAdmins).not.toHaveBeenCalled();

    const old = make('2026-01-01T00:00:00Z');
    await old.controller.notify({ ...body, sales_ref: 'rep@example.com' });
    expect(old.notifyAdmins).not.toHaveBeenCalled();
    expect(old.upsert).not.toHaveBeenCalled();
  });
});
