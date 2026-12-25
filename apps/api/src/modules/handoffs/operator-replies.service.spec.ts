import type { PinoLogger } from 'nestjs-pino';

import { ConflictError } from '../../common/errors/app-error';
import type { SupabaseService } from '../../common/supabase/supabase.service';
import type { TwilioService } from '../../common/twilio/twilio.service';
import type { Env } from '../../config/env';
import type { ConversationsService } from '../conversations/conversations.service';
import type { EscalationsService } from './escalations.service';
import { NEEDS_OPERATOR_FILTER, OperatorRepliesService } from './operator-replies.service';

const PHONE = '+15555550001';
const NUMBER = '+15555550002';
const A = '+18483458488';
const B = '+18483451234';
const operator = { id: 'op_1', user_id: 'u_1', personal_phone_e164: PHONE, twilio_number_e164: NUMBER };

interface World {
  /** Callers the operator was alerted about. */
  waiting?: string[];
  status?: string;
  /** The operator texted this number as a caller today. */
  recentCaller?: boolean;
  /** Another open conversation with the caller, started later. */
  newer?: string;
}

function make(world: World = {}) {
  const { waiting = [], status = 'escalated', recentCaller = false, newer } = world;
  const db = {
    from: () => {
      let filter = '';
      const q: Record<string, unknown> = {};
      for (const m of ['select', 'eq', 'gte', 'order', 'limit']) q[m] = () => q;
      q.or = (f: string) => {
        filter = f;
        return q;
      };
      q.then = (res: (v: unknown) => unknown) => {
        const own = /^id\.eq\.([^,]+)/.exec(filter)?.[1];
        const data =
          filter === NEEDS_OPERATOR_FILTER
            ? waiting.map((p) => ({ id: `conv_${p.slice(-4)}`, status, caller_phone_e164: p, outcome: null }))
            : own
              ? [{ id: newer ?? own }]
              : recentCaller
                ? [{ id: 'self' }]
                : [];
        return Promise.resolve({ data, error: null }).then(res);
      };
      return q;
    },
  };
  const order: string[] = [];
  const sendSms = jest.fn(async (_m: { from: string; to: string; body: string }): Promise<unknown> => {
    order.push('send');
    return { sid: 'SM1' };
  });
  const openEscalation = jest.fn(async (_a: unknown) => {
    order.push('take over');
  });
  const appendMessage = jest.fn().mockResolvedValue(undefined);
  const closeConversation = jest.fn().mockResolvedValue(undefined);
  const returnToAssistant = jest.fn().mockResolvedValue(undefined);
  const markEmergencyHandled = jest.fn().mockResolvedValue(undefined);
  const service = new OperatorRepliesService(
    { db: () => db } as unknown as SupabaseService,
    { sendSms } as unknown as TwilioService,
    {
      appendMessage,
      hasConfirmedAppointment: jest.fn().mockResolvedValue(false),
    } as unknown as ConversationsService,
    { openEscalation, closeConversation, returnToAssistant, markEmergencyHandled } as unknown as EscalationsService,
    { setContext: jest.fn(), error: jest.fn() } as unknown as PinoLogger,
    { APP_URL: 'https://randyswrench.com' } as Env,
  );
  const text = (body: string, fromE164 = PHONE): Promise<boolean> =>
    service.handleInboundText({ operator, fromE164, body });
  const sent = (): Array<{ to: string; body: string }> =>
    sendSms.mock.calls.map(([m]) => ({ to: m.to, body: m.body }));
  return {
    service,
    text,
    sent,
    order,
    sendSms,
    openEscalation,
    appendMessage,
    closeConversation,
    returnToAssistant,
    markEmergencyHandled,
  };
}

describe('texts from the operator', () => {
  it('ignores everyone else', async () => {
    const t = make({ waiting: [A] });
    expect(await t.text('hello', B)).toBe(false);
    expect(t.sendSms).not.toHaveBeenCalled();
  });

  it('passes the text to the one caller waiting and keeps it in the conversation', async () => {
    const t = make({ waiting: [A] });
    expect(await t.text('On my way')).toBe(true);
    expect(t.sent()).toEqual([{ to: A, body: 'On my way' }]);
    expect(t.appendMessage).toHaveBeenCalledWith(
      expect.objectContaining({ conversationId: 'conv_8488', role: 'operator', body: 'On my way' }),
    );
  });

  it('answering an emergency alert takes over from the assistant', async () => {
    const t = make({ waiting: [A], status: 'awaiting_caller' });
    await t.text('Shut the main valve, I am 10 minutes away');
    expect(t.order).toEqual(['take over', 'send']);
    expect(t.markEmergencyHandled).toHaveBeenCalledWith('conv_8488');
  });

  it('never guesses between two callers', async () => {
    const t = make({ waiting: [A, B] });
    await t.text('On my way');
    expect(t.sent().map((m) => m.to)).toEqual([PHONE]);
    expect(t.appendMessage).not.toHaveBeenCalled();
  });

  it('uses the last 4 digits to pick one, and leaves them out of the text', async () => {
    const t = make({ waiting: [A, B] });
    await t.text('1234 On my way');
    expect(t.sent()).toEqual([{ to: B, body: 'On my way' }]);
  });

  it('a number that matches nobody is part of the message', async () => {
    const t = make({ waiting: [A] });
    await t.text('2500 dollars for the lot');
    expect(t.sent()).toEqual([{ to: A, body: '2500 dollars for the lot' }]);
  });

  it('DONE closes and BOT hands back; neither reaches the caller', async () => {
    const t = make({ waiting: [A] });
    await t.text('Done');
    await t.text('bot');
    expect(t.closeConversation).toHaveBeenCalledWith(expect.objectContaining({ conversationId: 'conv_8488' }));
    expect(t.returnToAssistant).toHaveBeenCalledTimes(1);
    expect(t.sent().every((m) => m.to === PHONE)).toBe(true);
  });

  it('BOT on an emergency the assistant still has only clears the flag', async () => {
    const t = make({ waiting: [A], status: 'completed' });
    await t.text('BOT');
    expect(t.markEmergencyHandled).toHaveBeenCalledTimes(1);
    expect(t.returnToAssistant).not.toHaveBeenCalled();
  });

  it('STOP is for the carrier, not the caller', async () => {
    const t = make({ waiting: [A] });
    expect(await t.text('STOP')).toBe(true);
    expect(t.sendSms).not.toHaveBeenCalled();
  });

  it('tells the operator when the caller could not be reached', async () => {
    const t = make({ waiting: [A] });
    t.sendSms.mockResolvedValueOnce({ skipped: 'opted_out' });
    await t.text('On my way');
    expect(t.sent()[1]?.to).toBe(PHONE);
    expect(t.sent()[1]?.body).toContain('opted out');

    t.sendSms.mockRejectedValueOnce(new Error('twilio down'));
    await t.text('On my way');
    expect(t.sent()[3]?.body).toContain('could not be sent');
    expect(t.appendMessage).not.toHaveBeenCalled();
  });

  it('with nobody waiting, says so instead of starting the assistant on the operator', async () => {
    const t = make();
    expect(await t.text('thanks')).toBe(true);
    expect(t.sent()[0]?.body).toContain('no caller is waiting');
  });

  it('an operator trying the assistant as a caller is treated as a caller', async () => {
    expect(await make({ recentCaller: true }).text('I have a leak')).toBe(false);
    expect(await make({ waiting: [PHONE] }).text('I have a leak')).toBe(false);
  });
});

describe('replies from the website', () => {
  const conversation = { id: 'conv_1', status: 'awaiting_caller', caller_phone_e164: A };

  it('takes over before sending, so the assistant and the operator never both answer', async () => {
    const t = make();
    await t.service.replyToCaller({ operator, conversation, body: 'Hi' });
    expect(t.order).toEqual(['take over', 'send']);
    expect(t.openEscalation).toHaveBeenCalledWith(
      expect.objectContaining({ openedBy: 'operator', actorUserId: 'u_1' }),
    );
    expect(t.appendMessage).toHaveBeenCalledTimes(1);
  });

  it('refuses when the answer would land in a newer conversation', async () => {
    const t = make({ newer: 'conv_2' });
    await expect(t.service.replyToCaller({ operator, conversation, body: 'Hi' })).rejects.toBeInstanceOf(
      ConflictError,
    );
    expect(t.openEscalation).not.toHaveBeenCalled();
    expect(t.sendSms).not.toHaveBeenCalled();
  });

  it('says so when the caller opted out', async () => {
    const t = make();
    t.sendSms.mockResolvedValue({ skipped: 'opted_out' });
    await expect(t.service.replyToCaller({ operator, conversation, body: 'Hi' })).rejects.toThrow(/opted out/);
    expect(t.appendMessage).not.toHaveBeenCalled();
  });
});
