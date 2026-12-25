import type { PinoLogger } from 'nestjs-pino';

import type { EmailService } from '../../common/email/email.service';
import type { SupabaseService } from '../../common/supabase/supabase.service';
import type { Env } from '../../config/env';
import { HandoffNotifierService } from './handoff-notifier.service';

const logger = { setContext: jest.fn(), info: jest.fn(), error: jest.fn() } as unknown as PinoLogger;

function make(): { service: HandoffNotifierService; send: jest.Mock } {
  const send = jest.fn().mockResolvedValue({ delivered: true });
  const db = {
    auth: {
      admin: {
        getUserById: jest.fn().mockResolvedValue({ data: { user: { email: 'pat@example.com' } }, error: null }),
      },
    },
  };
  const service = new HandoffNotifierService(
    { db: () => db } as unknown as SupabaseService,
    { send } as unknown as EmailService,
    { APP_URL: 'https://randyswrench.com' } as Env,
    logger,
  );
  return { service, send };
}

const reply = (over: { conversationId?: string; category?: string } = {}) => ({
  operator: { id: 'op_1', user_id: 'u_1', category: over.category ?? 'plumbing' },
  conversationId: over.conversationId ?? 'conv_1',
  callerPhoneE164: '+18483458488',
  messageBody: 'are you still coming?',
});

describe('notifyCallerReply', () => {
  afterEach(() => jest.useRealTimers());

  it('emails the operator the text', async () => {
    const { service, send } = make();
    await service.notifyCallerReply(reply());
    expect(send).toHaveBeenCalledWith(expect.objectContaining({ to: 'pat@example.com' }));
    expect(send.mock.calls[0]?.[0].text).toContain('are you still coming?');
  });

  it('sends one email per burst, per conversation', async () => {
    jest.useFakeTimers();
    const { service, send } = make();
    await service.notifyCallerReply(reply());
    await service.notifyCallerReply(reply());
    expect(send).toHaveBeenCalledTimes(1);
    await service.notifyCallerReply(reply({ conversationId: 'conv_2' }));
    expect(send).toHaveBeenCalledTimes(2);
    jest.advanceTimersByTime(5 * 60_000);
    await service.notifyCallerReply(reply());
    expect(send).toHaveBeenCalledTimes(3);
  });

  it('keeps insurance texts out of email (they can hold health details)', async () => {
    const { service, send } = make();
    await service.notifyCallerReply(reply({ category: 'insurance' }));
    expect(send.mock.calls[0]?.[0].text).not.toContain('are you still coming?');
  });
});
