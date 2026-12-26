import type { INestApplication } from '@nestjs/common';
import request from 'supertest';

import { OpenAIService } from '../src/common/openai/openai.service';
import { SupabaseService } from '../src/common/supabase/supabase.service';
import { TwilioService } from '../src/common/twilio/twilio.service';
import { AdvanceService } from '../src/modules/ai/advance.service';
import { BookingsService } from '../src/modules/appointments/bookings.service';
import { CalendarService } from '../src/modules/calendar/calendar.service';
import { claimConversation } from '../src/modules/conversations/claim-conversation';
import { HandoffNotifierService } from '../src/modules/handoffs/handoff-notifier.service';
import { PaymentsService } from '../src/modules/payments/payments.service';

import { buildTestApp } from './helpers/app';
import { describeIfSupabase, setupTenants, teardownTenants, type TestTenant } from './helpers/tenants';

const CALLER = '+15555550123';
const DAY = 86_400_000;
const slot = (daysAhead: number, hourUtc: number) => {
  const d = new Date(Date.now() + daysAhead * DAY);
  d.setUTCHours(hourUtc, 0, 0, 0);
  return { startIso: d.toISOString(), endIso: new Date(d.getTime() + 3_600_000).toISOString() };
};

/** The booking pipeline against a real database; Google, Twilio, Stripe and OpenAI are stand-ins. */
describeIfSupabase('Bookings', () => {
  let app: INestApplication;
  let tenants: readonly TestTenant[];
  let bookings: BookingsService;
  let db: ReturnType<SupabaseService['db']>;
  let freeBusy: jest.SpyInstance;
  let insertEvent: jest.SpyInstance;
  let deleteEvent: jest.SpyInstance;
  let sendSms: jest.SpyInstance;
  let notify: jest.SpyInstance;
  let refund: jest.SpyInstance;

  beforeAll(async () => {
    app = await buildTestApp();
    tenants = await setupTenants(2);
    const get = <T>(token: new (...args: never[]) => T): T => app.get(token, { strict: false });
    bookings = get(BookingsService);
    db = get(SupabaseService).db();
    const calendar = get(CalendarService);
    freeBusy = jest.spyOn(calendar, 'freeBusy');
    insertEvent = jest.spyOn(calendar, 'insertEvent');
    deleteEvent = jest.spyOn(calendar, 'deleteEvent');
    sendSms = jest.spyOn(get(TwilioService), 'sendSms');
    notify = jest.spyOn(get(HandoffNotifierService), 'notify');
    refund = jest.spyOn(get(PaymentsService), 'refundForAppointment');
    jest.spyOn(get(PaymentsService), 'isCheckoutPaid').mockResolvedValue(false);
    await db
      .from('operators')
      .update({
        timezone: 'UTC',
        business_hours: Object.fromEntries(
          ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'].map((d) => [d, [{ start: '00:00', end: '23:59' }]]),
        ),
        category: 'plumbing',
        subscription_status: 'active',
        truck_count: 1,
      })
      .in('id', tenants.map((t) => t.operatorId));
    for (const [i, t] of tenants.entries()) {
      await db.from('operators').update({ twilio_number_e164: `+1555555900${i}` }).eq('id', t.operatorId);
    }
  });

  beforeEach(async () => {
    freeBusy.mockReset().mockResolvedValue([]);
    insertEvent.mockReset().mockImplementation(async () => ({ id: `ev_${Math.random()}`, htmlLink: null }));
    deleteEvent.mockReset().mockResolvedValue(undefined);
    sendSms.mockReset().mockImplementation(async () => ({ sid: `SM${Math.random()}` }));
    notify.mockReset().mockResolvedValue(undefined);
    refund.mockReset().mockResolvedValue(undefined);
    await db.from('appointments').delete().in('operator_id', tenants.map((t) => t.operatorId));
    await db.from('conversations').delete().in('operator_id', tenants.map((t) => t.operatorId));
  });

  afterAll(async () => {
    if (tenants) await teardownTenants(tenants);
    if (app) await app.close();
  });

  const loadOperator = async (t: TestTenant) =>
    (await db.from('operators').select('*').eq('id', t.operatorId).single()).data!;
  const newConversation = async (t: TestTenant) =>
    (
      await db
        .from('conversations')
        .insert({ operator_id: t.operatorId, caller_phone_e164: CALLER, status: 'awaiting_caller' })
        .select('*')
        .single()
    ).data!;
  const job = async (t: TestTenant, conversationId: string | null = null) => ({
    operator: await loadOperator(t),
    conversationId,
    callerPhoneE164: CALLER,
    callerName: 'Sam Caller',
    jobSummary: 'Leaking faucet',
  });
  const appointment = async (id: string) =>
    (await db.from('appointments').select('*').eq('id', id).single()).data!;
  const texts = (): string[] => sendSms.mock.calls.map((c) => c[0].body as string);

  it("refuses a time that is taken on the operator's own calendar", async () => {
    const s = slot(3, 15);
    freeBusy.mockResolvedValue([{ start: s.startIso, end: s.endIso }]);
    await expect(bookings.book({ ...(await job(tenants[0]!)), ...s })).rejects.toThrow('just taken');
    expect(insertEvent).not.toHaveBeenCalled();
  });

  it('gives the last slot to one of two callers who ask at the same moment', async () => {
    const s = slot(9, 15);
    const results = await Promise.allSettled([
      bookings.book({ ...(await job(tenants[0]!)), ...s }),
      bookings.reserve({ ...(await job(tenants[0]!)), ...s }),
    ]);
    expect(results.map((r) => r.status).sort()).toEqual(['fulfilled', 'rejected']);
  });

  it('books nothing when the calendar cannot be read', async () => {
    freeBusy.mockRejectedValue(new Error('google down'));
    await expect(bookings.book({ ...(await job(tenants[0]!)), ...slot(3, 15) })).rejects.toThrow('google down');
    expect(insertEvent).not.toHaveBeenCalled();
  });

  it('does not count our own appointment twice, and can move it onto itself', async () => {
    const s = slot(3, 15);
    const { appointmentId } = await bookings.book({ ...(await job(tenants[0]!)), ...s });
    freeBusy.mockResolvedValue([{ start: s.startIso, end: s.endIso }]);
    jest.spyOn(app.get(CalendarService, { strict: false }), 'patchEvent').mockResolvedValue(undefined);
    const halfHourLater = {
      startIso: new Date(Date.parse(s.startIso) + 1_800_000).toISOString(),
      endIso: new Date(Date.parse(s.endIso) + 1_800_000).toISOString(),
    };
    await bookings.reschedule({
      operator: await loadOperator(tenants[0]!),
      appointmentId,
      callerPhoneE164: CALLER,
      conversationId: null,
      ...halfHourLater,
    });
    expect(Date.parse((await appointment(appointmentId)).scheduled_for_start)).toBe(Date.parse(halfHourLater.startIso));
  });

  describe('a deposit paid after the hold lapsed', () => {
    const lapsedHold = async (s: { startIso: string; endIso: string }) => {
      const convo = await newConversation(tenants[0]!);
      const { appointmentId } = await bookings.reserve({ ...(await job(tenants[0]!, convo.id)), ...s });
      await db.from('appointments').update({ created_at: new Date(Date.now() - 3_600_000).toISOString() }).eq('id', appointmentId);
      await bookings.releaseExpiredHolds();
      expect((await appointment(appointmentId)).status).toBe('cancelled');
      sendSms.mockClear();
      return { appointmentId, convo };
    };

    it('is booked when the time is still free', async () => {
      const { appointmentId } = await lapsedHold(slot(4, 15));
      await bookings.confirmPaidBooking(appointmentId);
      expect((await appointment(appointmentId)).status).toBe('confirmed');
      expect(notify).not.toHaveBeenCalled();
    });

    it('goes to the operator when someone else has the time', async () => {
      const s = slot(4, 15);
      const { appointmentId, convo } = await lapsedHold(s);
      await bookings.book({ ...(await job(tenants[0]!)), callerPhoneE164: '+15555550999', ...s });
      insertEvent.mockClear();
      await bookings.confirmPaidBooking(appointmentId);
      await bookings.confirmPaidBooking(appointmentId); // Stripe redelivers
      expect(insertEvent).not.toHaveBeenCalled();
      expect((await appointment(appointmentId)).status).toBe('cancelled');
      expect(notify).toHaveBeenCalledTimes(1);
      expect(texts()).toEqual([expect.stringContaining('We got your deposit')]);
      const { data } = await db.from('conversations').select('status').eq('id', convo.id).single();
      expect(data!.status).toBe('escalated');
    });
  });

  it('tells the operator once when a paid booking cannot reach the calendar, then confirms it on retry', async () => {
    const convo = await newConversation(tenants[0]!);
    const { appointmentId } = await bookings.reserve({ ...(await job(tenants[0]!, convo.id)), ...slot(5, 15) });
    insertEvent.mockRejectedValue(new Error('google down'));
    await expect(bookings.confirmPaidBooking(appointmentId)).rejects.toThrow('google down');
    await expect(bookings.confirmPaidBooking(appointmentId)).rejects.toThrow('google down');
    expect(notify).toHaveBeenCalledTimes(1);
    insertEvent.mockResolvedValue({ id: 'ev_retry', htmlLink: null });
    await bookings.confirmPaidBooking(appointmentId);
    expect((await appointment(appointmentId)).status).toBe('confirmed');
  });

  describe('PATCH /v1/appointments/:id', () => {
    const cancel = (t: TestTenant, id: string, body: object = { status: 'cancelled' }) =>
      request(app.getHttpServer())
        .patch(`/v1/appointments/${id}`)
        .set('Authorization', `Bearer ${t.accessToken}`)
        .send(body);

    it("cannot cancel another operator's appointment", async () => {
      const { appointmentId } = await bookings.book({ ...(await job(tenants[1]!)), ...slot(6, 15) });
      expect((await cancel(tenants[0]!, appointmentId)).status).toBe(404);
      expect((await appointment(appointmentId)).status).toBe('confirmed');
      expect(deleteEvent).not.toHaveBeenCalled();
    });

    it('frees the time, removes the event, refunds and texts the caller', async () => {
      const { appointmentId } = await bookings.book({ ...(await job(tenants[0]!)), ...slot(6, 15) });
      await db.from('appointments').update({ fee_status: 'paid' }).eq('id', appointmentId);
      sendSms.mockClear();
      const res = await cancel(tenants[0]!, appointmentId, { status: 'cancelled', refund_deposit: true });
      expect(res.body).toEqual({ refunded: true, calendar_updated: true, caller_texted: true });
      expect((await appointment(appointmentId)).status).toBe('cancelled');
      expect(deleteEvent).toHaveBeenCalledTimes(1);
      expect(refund).toHaveBeenCalledTimes(1);
      expect(texts()).toEqual([expect.stringMatching(/cancelled.*refunded/)]);
      expect((await cancel(tenants[0]!, appointmentId)).status).toBe(409);
    });

    it('changes nothing when the refund fails', async () => {
      const { appointmentId } = await bookings.book({ ...(await job(tenants[0]!)), ...slot(6, 15) });
      await db.from('appointments').update({ fee_status: 'paid' }).eq('id', appointmentId);
      refund.mockRejectedValue(new Error('stripe down'));
      const res = await cancel(tenants[0]!, appointmentId, { status: 'cancelled', refund_deposit: true });
      expect(res.status).toBe(500);
      expect((await appointment(appointmentId)).status).toBe('confirmed');
    });
  });

  it('lets exactly one request claim a conversation, against the real database', async () => {
    const convo = await newConversation(tenants[0]!);
    const claim = () =>
      claimConversation(db, convo.id, 'emergency_at', new Date(Date.now() - 60_000).toISOString(), {
        emergency_at: new Date().toISOString(),
      });
    expect((await Promise.all([claim(), claim(), claim()])).filter(Boolean)).toHaveLength(1);
    await db.from('conversations').update({ emergency_at: new Date(Date.now() - 120_000).toISOString() }).eq('id', convo.id);
    expect(await claim()).toBe(true);
  });

  it('answers a text that came in while the assistant was replying', async () => {
    const t = tenants[0]!;
    const convo = await newConversation(t);
    const say = (body: string) =>
      db.from('messages').insert({ conversation_id: convo.id, role: 'caller', body });
    await say('My sink leaks');
    const seen: string[] = [];
    const create = jest.fn(async (req: { messages: Array<{ role: string; content: string }> }) => {
      seen.push(req.messages.at(-1)!.content);
      if (seen.length === 1) await say('Actually it is the toilet');
      return { choices: [{ message: { role: 'assistant', content: `reply ${seen.length}` } }] };
    });
    jest
      .spyOn(app.get(OpenAIService, { strict: false }), 'client_')
      .mockReturnValue({ chat: { completions: { create } } } as never);
    await app.get(AdvanceService, { strict: false }).advance({
      operator: await loadOperator(t),
      conversation: convo,
      callerPhoneE164: CALLER,
    });
    expect(seen).toEqual([expect.stringContaining('sink'), expect.stringContaining('toilet')]);
    expect(texts()).toEqual(['reply 1', 'reply 2']);
  });
});
