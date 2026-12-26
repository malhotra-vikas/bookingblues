/** What `ops_snapshot` returns (migration 20261227000001). */
export interface OpsSnapshot {
  readonly callers_waiting: { count: number; oldest_minutes: number | null; conversation_ids: string[] };
  readonly assistant_failures_30m: number;
  readonly webhooks_stuck: { count: number; sources: string[] };
  readonly sms_1h: { sent: number; failed: number };
  readonly requests_15m: { total: number; failed: number };
  readonly requests_24h: { total: number; failed: number; p95_ms: number | null };
  readonly requests_hourly: ReadonlyArray<{ hour: string; total: number; failed: number }>;
  readonly jobs: ReadonlyArray<{ path: string; last_run_at: string; last_ok_at: string | null }>;
  readonly metrics_since: string | null;
}

export type Severity = 'critical' | 'warning';

/** `key` identifies the condition, so one outage is one alert however long it lasts. */
export interface AlertCondition {
  readonly key: string;
  readonly severity: Severity;
  readonly title: string;
  readonly detail: string;
}

/**
 * Every scheduled job in CLAUDE.md §14 that callers or billing depend on. The hold sweeper
 * is left out: it only matters while deposits are taken.
 */
export const SCHEDULED_JOBS: ReadonlyArray<{ name: string; paths: string[]; everyMinutes: number }> = [
  { name: 'Retry failed webhooks', paths: ['webhooks/replay'], everyMinutes: 10 },
  { name: 'Appointment reminders', paths: ['appointment-reminders/run'], everyMinutes: 15 },
  { name: 'Close stale conversations', paths: ['conversations/close-stale'], everyMinutes: 60 },
  {
    name: 'Overage billing',
    paths: ['usage/close-annual-windows', 'usage/reconcile-overage'],
    everyMinutes: 1440,
  },
  { name: 'Daily summaries', paths: ['daily-summaries/run'], everyMinutes: 1440 },
];

export interface JobStatus {
  readonly name: string;
  readonly every_minutes: number;
  readonly last_ok_at: string | null;
  readonly last_run_at: string | null;
  readonly late: boolean;
}

export function jobStatuses(snapshot: OpsSnapshot, now: Date): JobStatus[] {
  return SCHEDULED_JOBS.map((job) => {
    const runs = snapshot.jobs.filter((j) => job.paths.some((p) => j.path === `/v1/internal/${p}`));
    const lastOk = latest(runs.map((r) => r.last_ok_at));
    // A job nobody set up never runs at all, so count from when we started watching.
    const since = lastOk ?? snapshot.metrics_since;
    const allowed = job.everyMinutes <= 60 ? job.everyMinutes * 3 : job.everyMinutes + 120;
    return {
      name: job.name,
      every_minutes: job.everyMinutes,
      last_ok_at: lastOk,
      last_run_at: latest(runs.map((r) => r.last_run_at)),
      late: since !== null && now.getTime() - Date.parse(since) > allowed * 60_000,
    };
  });
}

export function evaluate(snapshot: OpsSnapshot, now: Date): AlertCondition[] {
  const out: AlertCondition[] = [];

  const waiting = snapshot.callers_waiting;
  if (waiting.count > 0) {
    out.push({
      key: 'callers_waiting',
      severity: 'critical',
      title: `${plural(waiting.count, 'caller')} waiting for a reply`,
      detail:
        `The assistant hasn't answered ${plural(waiting.count, 'caller')}. ` +
        `The longest has waited ${waiting.oldest_minutes ?? 0} minutes. ` +
        `Conversations: ${waiting.conversation_ids.join(', ')}.`,
    });
  }

  if (snapshot.assistant_failures_30m >= 2) {
    out.push({
      key: 'assistant_failing',
      severity: 'critical',
      title: 'The assistant is failing',
      detail:
        `${snapshot.assistant_failures_30m} callers in the last 30 minutes got the "someone will text you back" ` +
        `message instead of an answer. Check OpenAI's status and the account's credit first.`,
    });
  }

  if (snapshot.webhooks_stuck.count > 0) {
    out.push({
      key: 'webhooks_stuck',
      severity: 'critical',
      title: `${plural(snapshot.webhooks_stuck.count, 'event')} from ${snapshot.webhooks_stuck.sources.join(' and ')} not processed`,
      detail:
        `A stuck Twilio event can be a caller who agreed to a text and never got one. ` +
        `A stuck Stripe event can be a payment we haven't recorded. ` +
        `Look in webhook_events where processed_at is null; the error column says why.`,
    });
  }

  const sms = snapshot.sms_1h;
  if (sms.failed >= 3 && sms.failed / sms.sent >= 0.2) {
    out.push({
      key: 'texts_failing',
      severity: 'critical',
      title: 'Texts are not being delivered',
      detail:
        `${sms.failed} of ${sms.sent} texts in the last hour failed. ` +
        `messages.delivery_error_code has Twilio's reason. Check the campaign registration and the account balance.`,
    });
  }

  const requests = snapshot.requests_15m;
  if (requests.failed >= 5 && requests.failed / requests.total >= 0.05) {
    out.push({
      key: 'error_rate',
      severity: 'critical',
      title: 'High error rate',
      detail: `${requests.failed} of ${requests.total} requests in the last 15 minutes failed.`,
    });
  }

  for (const job of jobStatuses(snapshot, now).filter((j) => j.late)) {
    out.push({
      key: `job_late:${job.name}`,
      severity: 'warning',
      title: `Scheduled job late: ${job.name}`,
      detail: job.last_ok_at
        ? `It should run every ${job.every_minutes} minutes and last succeeded at ${job.last_ok_at}.`
        : `It should run every ${job.every_minutes} minutes and has never succeeded. Check that its Railway service exists.`,
    });
  }
  return out;
}

function latest(times: ReadonlyArray<string | null>): string | null {
  return times.reduce<string | null>(
    (max, t) => (t && (!max || Date.parse(t) > Date.parse(max)) ? t : max),
    null,
  );
}

function plural(n: number, word: string): string {
  return `${n} ${word}${n === 1 ? '' : 's'}`;
}
