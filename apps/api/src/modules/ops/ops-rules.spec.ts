import { evaluate, jobStatuses, type OpsSnapshot } from './ops-rules';

const now = new Date('2026-12-26T18:00:00Z');
const minutesAgo = (m: number): string => new Date(now.getTime() - m * 60_000).toISOString();

function snapshot(over: Partial<OpsSnapshot> = {}): OpsSnapshot {
  return {
    callers_waiting: { count: 0, oldest_minutes: null, conversation_ids: [] },
    assistant_failures_30m: 0,
    webhooks_stuck: { count: 0, sources: [] },
    sms_1h: { sent: 0, failed: 0 },
    requests_15m: { total: 0, failed: 0 },
    requests_24h: { total: 0, failed: 0, p95_ms: null },
    requests_hourly: [],
    jobs: [],
    metrics_since: minutesAgo(1),
    ...over,
  };
}
const keys = (over: Partial<OpsSnapshot>): string[] => evaluate(snapshot(over), now).map((c) => c.key);

describe('evaluate', () => {
  it('is quiet on a new, idle site', () => expect(keys({})).toEqual([]));

  it('pages when a caller is left waiting', () => {
    const [alert] = evaluate(
      snapshot({ callers_waiting: { count: 1, oldest_minutes: 7, conversation_ids: ['c1'] } }),
      now,
    );
    expect(alert).toMatchObject({ key: 'callers_waiting', severity: 'critical', title: '1 caller waiting for a reply' });
  });

  it.each([
    ['one assistant failure (the contractor was already told)', { assistant_failures_30m: 1 }, []],
    ['two assistant failures', { assistant_failures_30m: 2 }, ['assistant_failing']],
    ['stuck events', { webhooks_stuck: { count: 1, sources: ['twilio'] } }, ['webhooks_stuck']],
    ['2 of 2 texts failed', { sms_1h: { sent: 2, failed: 2 } }, []],
    ['3 of 100 texts failed', { sms_1h: { sent: 100, failed: 3 } }, []],
    ['3 of 10 texts failed', { sms_1h: { sent: 10, failed: 3 } }, ['texts_failing']],
    ['5 of 1000 requests failed', { requests_15m: { total: 1000, failed: 5 } }, []],
    ['5 of 50 requests failed', { requests_15m: { total: 50, failed: 5 } }, ['error_rate']],
  ])('%s', (_name, over, expected) => expect(keys(over)).toEqual(expected));
});

describe('scheduled jobs', () => {
  const reminders = '/v1/internal/appointment-reminders/run';
  const status = (over: Partial<OpsSnapshot>) =>
    jobStatuses(snapshot(over), now).find((j) => j.name === 'Appointment reminders')!;

  it('is late when it runs but keeps failing', () => {
    const job = { path: reminders, last_run_at: minutesAgo(5), last_ok_at: minutesAgo(50) };
    expect(status({ jobs: [job], metrics_since: minutesAgo(500) }).late).toBe(true);
  });

  it('allows a missed run', () => {
    const job = { path: reminders, last_run_at: minutesAgo(40), last_ok_at: minutesAgo(40) };
    expect(status({ jobs: [job], metrics_since: minutesAgo(500) }).late).toBe(false);
  });

  it('notices a job nobody set up', () => {
    expect(status({ metrics_since: minutesAgo(44) }).late).toBe(false);
    expect(status({ metrics_since: minutesAgo(46) }).late).toBe(true);
  });

  it('counts either name of the overage job', () => {
    const job = { path: '/v1/internal/usage/reconcile-overage', last_run_at: minutesAgo(5), last_ok_at: minutesAgo(5) };
    const all = jobStatuses(snapshot({ jobs: [job], metrics_since: minutesAgo(9000) }), now);
    expect(all.find((j) => j.name === 'Overage billing')!.late).toBe(false);
  });
});
