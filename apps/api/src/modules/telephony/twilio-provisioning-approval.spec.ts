import type { PinoLogger } from 'nestjs-pino';

import { AppError, ConflictError } from '../../common/errors/app-error';
import { PENDING_APPROVAL_CODE } from '../billing/signup-approval';
import { TwilioProvisioningService } from './twilio-provisioning.service';

function makeLogger(): PinoLogger {
  return { setContext: jest.fn(), info: jest.fn(), warn: jest.fn(), error: jest.fn() } as unknown as PinoLogger;
}

/** Only the operator lookup is reached in these tests; Twilio must never be called. */
function setup(operator: Record<string, unknown>, gate: boolean) {
  const twilioClient = jest.fn(() => {
    throw new Error('Twilio must not be called');
  });
  const db = {
    from: () => ({
      select: () => ({
        eq: () => ({ maybeSingle: () => Promise.resolve({ data: operator, error: null }) }),
      }),
    }),
  };
  const service = new TwilioProvisioningService(
    { client: twilioClient } as never,
    { db: () => db } as never,
    { write: jest.fn() } as never,
    makeLogger(),
    { SIGNUP_APPROVAL_REQUIRED: gate, API_URL: 'https://api.test' } as never,
  );
  return { service, twilioClient };
}

const BASE = { id: 'op_1', twilio_number_sid: null, twilio_number_e164: null };

describe('TwilioProvisioningService.provision — signup approval gate', () => {
  it('refuses an unapproved operator with operator.pending_approval (403) while the gate is on', async () => {
    const { service, twilioClient } = setup({ ...BASE, approved_at: null }, true);
    const err = await service.provision('user_1').catch((e: unknown) => e);
    expect(err).toBeInstanceOf(AppError);
    expect((err as AppError).code).toBe(PENDING_APPROVAL_CODE);
    expect((err as AppError).status).toBe(403);
    expect(twilioClient).not.toHaveBeenCalled();
  });

  it('lets an approved operator through the gate (reaches the next check)', async () => {
    const { service } = setup(
      { ...BASE, approved_at: '2026-12-01T00:00:00Z', twilio_number_sid: 'PN1' },
      true,
    );
    await expect(service.provision('user_1')).rejects.toBeInstanceOf(ConflictError);
  });

  it('ignores approval entirely when the gate is off', async () => {
    const { service } = setup({ ...BASE, approved_at: null, twilio_number_sid: 'PN1' }, false);
    await expect(service.provision('user_1')).rejects.toBeInstanceOf(ConflictError);
  });

  it.each([null, 'past_due', 'canceled', 'incomplete'])(
    'never buys a number on a %s subscription',
    async (subscription_status) => {
      const { service, twilioClient } = setup({ ...BASE, approved_at: null, subscription_status }, false);
      await expect(service.provision('user_1')).rejects.toMatchObject({ code: 'operator.no_subscription' });
      expect(twilioClient).not.toHaveBeenCalled();
    },
  );

  it('never sells a number before hours are set, or callers could be booked at 3 AM', async () => {
    const { service, twilioClient } = setup(
      { ...BASE, approved_at: null, subscription_status: 'trialing', business_hours: {} },
      false,
    );
    await expect(service.provision('user_1')).rejects.toThrow('Save your hours first');
    expect(twilioClient).not.toHaveBeenCalled();
  });
});
