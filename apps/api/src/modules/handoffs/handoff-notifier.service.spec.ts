import type { PinoLogger } from 'nestjs-pino';

import type { EmailService } from '../../common/email/email.service';
import type { SupabaseService } from '../../common/supabase/supabase.service';
import type { TwilioService } from '../../common/twilio/twilio.service';
import type { Env } from '../../config/env';
import { botHandoffEmailContent } from './handoff-emails';
import { HandoffNotifierService } from './handoff-notifier.service';

const logger = { setContext: jest.fn(), info: jest.fn(), error: jest.fn() } as unknown as PinoLogger;

function make(): { service: HandoffNotifierService; send: jest.Mock; sendSms: jest.Mock; claim: jest.Mock } {
  const send = jest.fn().mockResolvedValue({ delivered: true });
  const sendSms = jest.fn().mockResolvedValue({ sid: 'SM1' });
  const claim = jest.fn().mockResolvedValue({ data: [{ id: 'conv_1' }], error: null });
  const db = {
    from: () => ({
      update: () => ({ eq: () => ({ is: () => ({ select: claim }), lt: () => ({ select: claim }) }) }),
    }),
    auth: {
      admin: {
        listUsers: jest.fn().mockResolvedValue({ data: { users: [] }, error: null }),
        getUserById: jest.fn().mockResolvedValue({ data: { user: { email: 'pat@example.com' } }, error: null }),
      },
    },
  };
  const service = new HandoffNotifierService(
    { db: () => db } as unknown as SupabaseService,
    { send } as unknown as EmailService,
    { APP_URL: 'https://randyswrench.com' } as Env,
    logger,
    { sendSms } as unknown as TwilioService,
  );
  return { service, send, sendSms, claim };
}

const operator = {
  id: 'op_1',
  user_id: 'u_1',
  business_name: 'Acme',
  category: 'plumbing' as string | null,
  personal_phone_e164: '+15555550001',
  twilio_number_e164: '+15555550002',
};

const reply = (over: { conversationId?: string; category?: string } = {}) => ({
  operator: { ...operator, category: over.category ?? 'plumbing' },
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

  it('texts every message to the operator, even inside an email burst', async () => {
    const { service, sendSms } = make();
    await service.notifyCallerReply(reply());
    await service.notifyCallerReply(reply());
    expect(sendSms).toHaveBeenCalledTimes(2);
    expect(sendSms).toHaveBeenCalledWith({
      from: '+15555550002',
      to: '+15555550001',
      body: '(848) 345-8488: are you still coming?',
    });
  });
});

describe('notify', () => {
  const handoff = {
    operator,
    conversationId: 'conv_1',
    callerPhoneE164: '+18483458488',
    content: botHandoffEmailContent('caller asked for “the owner”'),
  };

  it("texts the operator's phone with who, why and how to answer", async () => {
    const { service, sendSms } = make();
    await service.notify(handoff);
    const { to, body } = sendSms.mock.calls[0]?.[0];
    expect(to).toBe('+15555550001');
    expect(body).toContain('(848) 345-8488 needs you. Reason: caller asked for "the owner"');
    expect(body).toContain('Reply here');
    expect(body).toContain('https://randyswrench.com/conversations/conv_1');
  });

  it('does not offer replies when the assistant failed (nothing would pass them on)', async () => {
    const { service, sendSms } = make();
    await service.notify({ ...handoff, callerWasTold: 'We hit a snag.' });
    expect(sendSms.mock.calls[0]?.[0].body).not.toContain('Reply here');
  });

  it('keeps the reason out of insurance texts', async () => {
    const { service, sendSms } = make();
    await service.notify({ ...handoff, operator: { ...operator, category: 'insurance' } });
    expect(sendSms.mock.calls[0]?.[0].body).not.toContain('Reason');
  });

  it('still emails when the text fails', async () => {
    const { service, send, sendSms } = make();
    sendSms.mockRejectedValue(new Error('twilio down'));
    await service.notify(handoff);
    expect(send).toHaveBeenCalledWith(expect.objectContaining({ to: 'pat@example.com' }));
  });
});

describe('notifyEmergency', () => {
  const emergency = {
    operator,
    conversationId: 'conv_1',
    callerPhoneE164: '+18483458488',
    reason: 'Basement is flooding',
  };

  it('texts and emails the operator', async () => {
    const { service, send, sendSms } = make();
    await service.notifyEmergency(emergency);
    expect(sendSms.mock.calls[0]?.[0].to).toBe('+15555550001');
    expect(sendSms.mock.calls[0]?.[0].body).toContain('EMERGENCY from (848) 345-8488: Basement is flooding');
    expect(send).toHaveBeenCalledWith(
      expect.objectContaining({ to: 'pat@example.com', subject: 'EMERGENCY: (848) 345-8488' }),
    );
  });

  it('still emails an operator with no phone on file, or when the text fails', async () => {
    const { service, send, sendSms } = make();
    await service.notifyEmergency({ ...emergency, operator: { ...operator, personal_phone_e164: null } });
    sendSms.mockRejectedValue(new Error('twilio down'));
    await service.notifyEmergency(emergency);
    expect(send).toHaveBeenCalledTimes(2);
  });

  it('alerts once per emergency, but never goes quiet because the database failed', async () => {
    const { service, sendSms, claim } = make();
    claim.mockResolvedValueOnce({ data: [], error: null }).mockResolvedValueOnce({ data: [], error: null });
    await service.notifyEmergency(emergency);
    expect(sendSms).not.toHaveBeenCalled();
    claim.mockResolvedValueOnce({ data: null, error: { message: 'down' } });
    await service.notifyEmergency(emergency);
    expect(sendSms).toHaveBeenCalledTimes(1);
  });
});
