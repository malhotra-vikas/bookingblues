import type { Metadata } from 'next';

import { OpsActionButton } from '../../../../components/admin/OpsActionButton';
import { StatTile } from '../../../../components/admin/StatTile';
import { TimeBars } from '../../../../components/admin/TimeBars';
import { easternDateTime, easternHour } from '../../../../lib/admin-time';
import { apiAsUser } from '../../../../lib/api';

export const metadata: Metadata = {
  title: 'Health — Admin',
  robots: { index: false, follow: false },
};

interface OpsHealth {
  alerts: Array<{
    id: string;
    severity: 'critical' | 'warning';
    title: string;
    detail: string;
    opened_at: string;
    last_notified_at: string | null;
    acknowledged_at: string | null;
    resolved_at: string | null;
  }>;
  issues: Array<{
    id: string;
    source: string;
    title: string;
    occurrences: number;
    first_seen_at: string;
    last_seen_at: string;
    sample: { lines?: Array<Record<string, unknown>>; release?: string | null };
  }>;
  jobs: Array<{ name: string; every_minutes: number; last_ok_at: string | null; late: boolean }>;
  requests_24h: { total: number; failed: number; p95_ms: number | null };
  requests_hourly: Array<{ hour: string; total: number; failed: number }>;
  last_check_at: string | null;
}

/** Three missed runs of the 5-minute check. */
const CHECK_STALE_MS = 15 * 60_000;

export default async function AdminHealthPage(): Promise<JSX.Element> {
  const health = await apiAsUser<OpsHealth>('/v1/admin/ops/health').catch(() => null);
  if (!health) {
    return (
      <section className="space-y-2">
        <h1 className="text-2xl font-semibold dark:text-slate-100">Health</h1>
        <p className="rounded-lg border border-red-300 bg-red-50 p-4 text-sm text-red-900 dark:border-red-800 dark:bg-red-950/40 dark:text-red-200">
          The API didn&apos;t answer, which is itself a problem. Check its logs in Railway.
        </p>
      </section>
    );
  }

  const open = health.alerts.filter((a) => !a.resolved_at);
  const cleared = health.alerts.filter((a) => a.resolved_at).slice(0, 5);
  const checksRunning =
    health.last_check_at !== null && Date.now() - Date.parse(health.last_check_at) < CHECK_STALE_MS;
  const { total, failed, p95_ms: p95 } = health.requests_24h;

  return (
    <section className="space-y-8">
      <h1 className="text-2xl font-semibold dark:text-slate-100">Health</h1>

      {!checksRunning ? (
        <p className="rounded-lg border border-red-300 bg-red-50 p-4 text-sm text-red-900 dark:border-red-800 dark:bg-red-950/40 dark:text-red-200">
          <strong>Alerts are off.</strong> The 5-minute check{' '}
          {health.last_check_at ? `last succeeded ${easternDateTime(health.last_check_at)}` : 'has never run'}. Look at
          the &quot;On-call check&quot; service in Railway.
        </p>
      ) : open.length === 0 ? (
        <p className="rounded-lg border border-slate-200 p-4 text-sm dark:border-slate-800 dark:text-slate-200">
          ✓ No active alerts. Last checked {easternDateTime(health.last_check_at!)}.
        </p>
      ) : null}

      {open.map((a) => (
        <div
          key={a.id}
          className="flex items-start justify-between gap-4 rounded-lg border border-amber-400 bg-amber-50 p-4 dark:border-amber-700 dark:bg-amber-950/40"
        >
          <div className="min-w-0 text-sm text-amber-950 dark:text-amber-100">
            <h2 className="font-semibold">
              {a.severity === 'critical' ? 'Critical: ' : 'Warning: '}
              {a.title}
            </h2>
            <p className="mt-1 break-words">{a.detail}</p>
            <p className="mt-1 text-xs">
              Since {easternDateTime(a.opened_at)}.{' '}
              {a.last_notified_at ? '' : 'Nobody could be reached about this. '}
              {a.acknowledged_at ? 'Acknowledged, so no more reminders.' : ''}
            </p>
          </div>
          {!a.acknowledged_at ? (
            <OpsActionButton path={`/v1/admin/ops/alerts/${a.id}/acknowledge`} label="Acknowledge" />
          ) : null}
        </div>
      ))}

      <div className="space-y-3">
        <h2 className="text-lg font-semibold dark:text-slate-100">Last 24 hours</h2>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <StatTile label="Requests" value={total.toLocaleString('en-US')} />
          <StatTile
            label="Failed requests"
            value={failed.toLocaleString('en-US')}
            {...(total > 0 ? { note: `${((failed / total) * 100).toFixed(2)}% of all requests` } : {})}
            alert={failed > 0}
          />
          <StatTile
            label="Response time"
            value={p95 === null ? '–' : p95 >= 60_000 ? 'over 30 s' : `under ${p95 / 1000} s`}
            note="for 95% of requests"
          />
        </div>
        {health.requests_hourly.length > 1 ? (
          <TimeBars
            bars={health.requests_hourly.map((h) => ({ label: easternHour(h.hour), total: h.total, part: h.failed }))}
            totalName="Requests"
            partName="Failed"
            periodName="Hour"
          />
        ) : null}
      </div>

      <div className="space-y-3">
        <h2 className="text-lg font-semibold dark:text-slate-100">Errors to fix ({health.issues.length})</h2>
        {health.issues.length === 0 ? (
          <p className="text-sm text-muted dark:text-slate-400">No open errors.</p>
        ) : (
          <ul className="divide-y divide-slate-200 rounded-lg border border-slate-200 dark:divide-slate-800 dark:border-slate-800">
            {health.issues.map((i) => (
              <li key={i.id} className="p-4">
                <div className="flex items-start justify-between gap-4">
                  <div className="min-w-0">
                    <p className="break-words text-sm font-medium dark:text-slate-100">{i.title}</p>
                    <p className="mt-1 text-xs text-muted dark:text-slate-400">
                      {i.source} · seen {i.occurrences.toLocaleString('en-US')}× · last{' '}
                      {easternDateTime(i.last_seen_at)} · first {easternDateTime(i.first_seen_at)}
                      {i.sample.release ? ` · version ${i.sample.release.slice(0, 7)}` : ''}
                    </p>
                  </div>
                  <OpsActionButton path={`/v1/admin/ops/issues/${i.id}/resolve`} label="Mark fixed" />
                </div>
                <details className="mt-2 text-sm">
                  <summary className="cursor-pointer text-muted dark:text-slate-400">Show the log</summary>
                  <pre className="mt-2 max-h-96 overflow-auto whitespace-pre-wrap break-words rounded-md bg-slate-100 p-3 text-xs dark:bg-slate-950 dark:text-slate-200">
                    {(i.sample.lines ?? []).map(logLine).join('\n')}
                  </pre>
                </details>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="space-y-3">
        <h2 className="text-lg font-semibold dark:text-slate-100">Scheduled jobs</h2>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm dark:text-slate-200">
            <thead className="text-xs text-muted dark:text-slate-400">
              <tr>
                <th className="py-2 pr-4 font-medium">Job</th>
                <th className="py-2 pr-4 font-medium">Runs every</th>
                <th className="py-2 pr-4 font-medium">Last success</th>
                <th className="py-2 font-medium">Status</th>
              </tr>
            </thead>
            <tbody>
              {health.jobs.map((j) => (
                <tr key={j.name} className="border-t border-slate-200 dark:border-slate-800">
                  <td className="py-2 pr-4">{j.name}</td>
                  <td className="py-2 pr-4">{everyLabel(j.every_minutes)}</td>
                  <td className="py-2 pr-4">{j.last_ok_at ? easternDateTime(j.last_ok_at) : 'Never'}</td>
                  <td className="py-2">{j.late ? '⚠ Late' : j.last_ok_at ? '✓ On time' : 'Waiting for first run'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {cleared.length > 0 ? (
        <div className="space-y-3">
          <h2 className="text-lg font-semibold dark:text-slate-100">Recently cleared alerts</h2>
          <ul className="space-y-1 text-sm dark:text-slate-200">
            {cleared.map((a) => (
              <li key={a.id}>
                {a.title}: {easternDateTime(a.opened_at)} to {easternDateTime(a.resolved_at!)}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </section>
  );
}

function logLine({ time, level, context, msg, ...rest }: Record<string, unknown>): string {
  const at = typeof time === 'number' ? easternDateTime(new Date(time).toISOString(), true) : '';
  const extra = Object.keys(rest).length > 0 ? ` ${JSON.stringify(rest)}` : '';
  return `${at} ${String(level)} ${String(context ?? '')}: ${String(msg ?? '')}${extra}`;
}

function everyLabel(minutes: number): string {
  if (minutes >= 1440) return 'day';
  return minutes >= 60 ? 'hour' : `${minutes} minutes`;
}
