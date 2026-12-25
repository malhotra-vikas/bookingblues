import { ExternalServiceError, NotFoundError } from '../../common/errors/app-error';
import { bookingFailureEmailContent, classifyBookingFailure } from './booking-failure-message';

const GOOGLE_403 = new ExternalServiceError(
  'google',
  'events.insert failed: 403 {\n  "error": {\n    "code": 403,\n    "message": "Request had insufficient authentication scopes.",\n    "status": "PERMISSION_DENIED"\n  }\n}',
);

describe('classifyBookingFailure', () => {
  it('missing calendar permission (prod 2026-11-09)', () => {
    expect(classifyBookingFailure('book', GOOGLE_403)).toBe('calendar_permissions');
  });

  it('revoked / disconnected calendar', () => {
    expect(
      classifyBookingFailure('book', new ExternalServiceError('google', 'Calendar grant revoked (401 on events.insert)')),
    ).toBe('calendar_disconnected');
    expect(
      classifyBookingFailure('book', new NotFoundError('Calendar connection is revoked — operator must reconnect')),
    ).toBe('calendar_disconnected');
    expect(classifyBookingFailure('book', new NotFoundError('Calendar connection not found'))).toBe(
      'calendar_disconnected',
    );
  });

  it('other Google failures', () => {
    expect(
      classifyBookingFailure('book', new ExternalServiceError('google', 'events.insert failed: 503 backend error')),
    ).toBe('calendar_error');
  });

  it('payment link and everything else', () => {
    expect(classifyBookingFailure('fee_checkout', new Error('stripe down'))).toBe('payment_link');
    expect(classifyBookingFailure('book', new Error('db timeout'))).toBe('internal');
  });
});

describe('bookingFailureEmailContent', () => {
  const { operator, admin } = bookingFailureEmailContent({
    stage: 'book',
    err: GOOGLE_403,
    businessName: 'Jamal Insurance',
    requestedTime: 'Thu, Nov 19, 9:00 AM',
  });

  it('says what the caller wanted, why it failed and what to do, in plain words', () => {
    expect(admin.why).toContain('The caller picked Thu, Nov 19, 9:00 AM, but the appointment could not be booked.');
    expect(admin.why).toContain("Jamal Insurance's Google Calendar is connected without permission to add appointments");
    expect(admin.steps.join(' ')).toContain('Ask the operator to reconnect Google Calendar');
    expect(operator.steps[0]).toContain('add Thu, Nov 19, 9:00 AM on your calendar yourself');
  });

  it("explains the 'cancelled' entry in the caller's history", () => {
    expect(operator.why).toContain('that is this failed attempt, not the caller cancelling');
  });

  it('keeps the technical detail to one tidy line (no JSON), for admins only', () => {
    expect(admin.technical).toBe('book step · external.google 403 · events.insert failed: 403');
    expect(operator.technical).toBeUndefined();
  });

  it('reschedule says the existing appointment was not moved', () => {
    const r = bookingFailureEmailContent({
      stage: 'reschedule',
      err: GOOGLE_403,
      businessName: 'Acme',
      requestedTime: 'Fri, Nov 20, 10:00 AM',
    });
    expect(r.operator.why).toContain('asked to move their appointment to Fri, Nov 20, 10:00 AM');
    expect(r.operator.why).toContain('was NOT moved');
  });

  it('an internal error gets no reconnect step, but an engineering flag', () => {
    const r = bookingFailureEmailContent({
      stage: 'book',
      err: new Error('db timeout'),
      businessName: 'Acme',
      requestedTime: 'Fri, Nov 20, 10:00 AM',
    });
    expect([...r.operator.steps, ...r.admin.steps].join(' ')).not.toContain('econnect');
    expect(r.admin.steps.join(' ')).toContain('Flag this to engineering');
  });
});
