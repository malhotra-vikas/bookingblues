import { Injectable, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import type { Json, Tables } from '@bookingblues/db-types';
import * as Sentry from '@sentry/node';
import { PinoLogger } from 'nestjs-pino';

import { NotFoundError } from '../../common/errors/app-error';
import { opsRecorder } from '../../common/ops/ops-recorder';
import { SupabaseService } from '../../common/supabase/supabase.service';
import { AI_UNAVAILABLE_MARKER, DEGRADED_HANDOFF_MARKER } from '../conversations/templates/sms-templates';

import { OncallNotifierService } from './oncall-notifier.service';
import { type AlertCondition, type JobStatus, type OpsSnapshot, evaluate, jobStatuses } from './ops-rules';

const FLUSH_MS = 30_000;
/** Text again about a critical alert nobody has acknowledged. */
const REPEAT_CRITICAL_MS = 2 * 60 * 60_000;
/** Email again about an error that keeps happening. */
const REPEAT_ISSUE_MS = 24 * 60 * 60_000;
const CHECK_FAILED_GAP_MS = 30 * 60_000;
const KEEP_DAYS = 90;
const CHECK_EVERY_MINUTES = 5;

type AlertRow = Tables<'ops_alerts'>;
type IssueRow = Tables<'ops_issues'>;

export interface CheckResult {
  readonly firing: string[];
  readonly new_issues: number;
}

export interface OpsHealth {
  readonly alerts: AlertRow[];
  readonly issues: IssueRow[];
  readonly jobs: JobStatus[];
  readonly requests_24h: OpsSnapshot['requests_24h'];
  readonly requests_hourly: OpsSnapshot['requests_hourly'];
  /** Null when the check that sends alerts has never succeeded. */
  readonly last_check_at: string | null;
}

/** Stores metrics and errors, checks for trouble every 5 minutes, and alerts (ADR 0017). */
@Injectable()
export class OpsService implements OnModuleInit, OnModuleDestroy {
  private timer: NodeJS.Timeout | null = null;
  private checkFailedAt = 0;

  constructor(
    private readonly supabase: SupabaseService,
    private readonly notifier: OncallNotifierService,
    private readonly logger: PinoLogger,
  ) {
    this.logger.setContext(OpsService.name);
  }

  onModuleInit(): void {
    this.timer = setInterval(() => void this.flush(), FLUSH_MS);
    this.timer.unref();
  }

  async onModuleDestroy(): Promise<void> {
    if (this.timer) clearInterval(this.timer);
    await this.flush();
  }

  async flush(): Promise<void> {
    const batch = opsRecorder.drain();
    if (batch.metrics.length === 0 && batch.issues.length === 0) return;
    try {
      const { error } = await this.supabase.db().rpc('ops_record', {
        p_metrics: batch.metrics as unknown as Json,
        p_issues: batch.issues as unknown as Json,
      });
      if (error) throw error;
    } catch (err) {
      opsRecorder.restore(batch);
      // A warning, not an error: an error here would itself be recorded, forever.
      this.logger.warn({ err: (err as Error).message }, 'metrics not written; will retry');
    }
  }

  /** Runs every 5 minutes. Its Sentry check-in is what notices when the whole API is down. */
  async check(): Promise<CheckResult> {
    try {
      await this.flush();
      const conditions = evaluate(await this.snapshot(), new Date());
      await this.reconcileAlerts(conditions);
      const newIssues = await this.alertNewIssues();
      await this.prune();
      this.checkIn('ok');
      return { firing: conditions.map((c) => c.key), new_issues: newIssues };
    } catch (err) {
      this.checkIn('error');
      await this.alertCheckFailed(err as Error);
      throw err;
    }
  }

  async health(): Promise<OpsHealth> {
    await this.flush();
    const db = this.supabase.db();
    const [snapshot, alerts, issues] = await Promise.all([
      this.snapshot(),
      db.from('ops_alerts').select('*').order('opened_at', { ascending: false }).limit(20),
      db.from('ops_issues').select('*').eq('status', 'open').order('last_seen_at', { ascending: false }).limit(50),
    ]);
    if (alerts.error) throw alerts.error;
    if (issues.error) throw issues.error;
    return {
      alerts: alerts.data,
      issues: issues.data,
      jobs: jobStatuses(snapshot, new Date()),
      requests_24h: snapshot.requests_24h,
      requests_hourly: snapshot.requests_hourly,
      last_check_at: snapshot.jobs.find((j) => j.path === '/v1/internal/ops/check')?.last_ok_at ?? null,
    };
  }

  async usage(days: number): Promise<Json> {
    await this.flush();
    const { data, error } = await this.supabase.db().rpc('ops_usage_report', { p_days: days });
    if (error) throw error;
    return data;
  }

  async resolveIssue(id: string): Promise<void> {
    const { data, error } = await this.supabase
      .db()
      .from('ops_issues')
      .update({ status: 'resolved', resolved_at: new Date().toISOString() })
      .eq('id', id)
      .select('id');
    if (error) throw error;
    if (data.length === 0) throw new NotFoundError('Issue not found');
  }

  async acknowledgeAlert(id: string): Promise<void> {
    const { data, error } = await this.supabase
      .db()
      .from('ops_alerts')
      .update({ acknowledged_at: new Date().toISOString() })
      .eq('id', id)
      .select('id');
    if (error) throw error;
    if (data.length === 0) throw new NotFoundError('Alert not found');
  }

  private async snapshot(): Promise<OpsSnapshot> {
    const { data, error } = await this.supabase.db().rpc('ops_snapshot', {
      p_degraded_marker: DEGRADED_HANDOFF_MARKER,
      p_fallback_marker: AI_UNAVAILABLE_MARKER,
    });
    if (error) throw error;
    return data as unknown as OpsSnapshot;
  }

  private async reconcileAlerts(conditions: ReadonlyArray<AlertCondition>): Promise<void> {
    const db = this.supabase.db();
    const { data: open, error } = await db.from('ops_alerts').select('*').is('resolved_at', null);
    if (error) throw error;

    for (const condition of conditions) {
      const existing = open.find((a) => a.key === condition.key);
      let id = existing?.id;
      if (id) {
        const { error: updErr } = await db.from('ops_alerts').update({ ...condition }).eq('id', id);
        if (updErr) throw updErr;
      } else {
        const { data, error: insErr } = await db.from('ops_alerts').insert({ ...condition }).select('id').single();
        if (insErr) throw insErr;
        id = data.id;
      }
      if (!isDue(condition, existing)) continue;

      const reached = await this.notifier.send({
        subject: existing?.last_notified_at ? `Still happening: ${condition.title}` : condition.title,
        paragraphs: [condition.detail],
        page: condition.severity === 'critical',
      });
      // Left unset when nobody was reached, so the next check tries again.
      if (reached) {
        const { error: stampErr } = await db
          .from('ops_alerts')
          .update({ last_notified_at: new Date().toISOString() })
          .eq('id', id);
        if (stampErr) throw stampErr;
      }
    }

    for (const cleared of open.filter((a) => !conditions.some((c) => c.key === a.key))) {
      const { error: clearErr } = await db
        .from('ops_alerts')
        .update({ resolved_at: new Date().toISOString() })
        .eq('id', cleared.id);
      if (clearErr) throw clearErr;
      if (cleared.last_notified_at) {
        await this.notifier.send({
          subject: `Cleared: ${cleared.title}`,
          paragraphs: ['The last check found this back to normal.'],
          page: false,
        });
      }
    }
  }

  /** One email for all errors seen for the first time, seen again after being resolved, or still going a day later. */
  private async alertNewIssues(): Promise<number> {
    const db = this.supabase.db();
    const repeatBefore = new Date(Date.now() - REPEAT_ISSUE_MS).toISOString();
    const { data, error } = await db
      .from('ops_issues')
      .select('*')
      .eq('status', 'open')
      .or(`alerted_at.is.null,alerted_at.lt.${repeatBefore}`)
      .order('last_seen_at', { ascending: false })
      .limit(20);
    if (error) throw error;
    const due = data.filter((i) => !i.alerted_at || i.last_seen_at > i.alerted_at);
    const first = due[0];
    if (!first) return 0;

    const reached = await this.notifier.send({
      subject: due.length === 1 ? `Error: ${first.title.slice(0, 100)}` : `${due.length} errors to look at`,
      paragraphs: due.map((i) => `${i.title} (${i.source}, seen ${i.occurrences}×)`),
      log: formatLogLines((first.sample as { lines?: Record<string, unknown>[] }).lines ?? []),
      page: false,
    });
    if (reached) {
      const { error: stampErr } = await db
        .from('ops_issues')
        .update({ alerted_at: new Date().toISOString() })
        .in('id', due.map((i) => i.id));
      if (stampErr) throw stampErr;
    }
    return due.length;
  }

  /** Usually the database is down, so nothing can be stored: remember the last alert in memory. */
  private async alertCheckFailed(err: Error): Promise<void> {
    if (Date.now() - this.checkFailedAt < CHECK_FAILED_GAP_MS) return;
    const reached = await this.notifier.send({
      subject: 'The health check is failing',
      paragraphs: [
        `The database may be down: ${err.message}`,
        ...opsRecorder.pendingTitles().slice(0, 5),
      ],
      page: true,
    });
    if (reached) this.checkFailedAt = Date.now();
  }

  private async prune(): Promise<void> {
    const db = this.supabase.db();
    const before = new Date(Date.now() - KEEP_DAYS * 24 * 60 * 60_000).toISOString();
    const results = await Promise.all([
      db.from('ops_metrics').delete().lt('bucket_start', before),
      db.from('ops_issues').delete().lt('last_seen_at', before),
      db.from('ops_alerts').delete().lt('resolved_at', before),
    ]);
    for (const { error } of results) if (error) throw error;
  }

  private checkIn(status: 'ok' | 'error'): void {
    Sentry.captureCheckIn(
      { monitorSlug: 'api-health-check', status },
      {
        schedule: { type: 'interval', value: CHECK_EVERY_MINUTES, unit: 'minute' },
        checkinMargin: CHECK_EVERY_MINUTES,
        failureIssueThreshold: 2,
        recoveryThreshold: 1,
      },
    );
  }
}

function isDue(condition: AlertCondition, existing: AlertRow | undefined): boolean {
  if (!existing?.last_notified_at) return true;
  if (condition.severity !== 'critical' || existing.acknowledged_at) return false;
  return Date.now() - Date.parse(existing.last_notified_at) >= REPEAT_CRITICAL_MS;
}

/** One readable line per log entry, latest kept when the email would get too long. */
function formatLogLines(lines: ReadonlyArray<Record<string, unknown>>): string {
  return lines
    .map(({ time, level, context, msg, ...rest }) => {
      const at = typeof time === 'number' ? new Date(time).toISOString().slice(11, 19) : '--:--:--';
      const extra = Object.keys(rest).length > 0 ? ` ${JSON.stringify(rest)}` : '';
      return `${at} UTC ${String(level)} ${String(context ?? '')}: ${String(msg ?? '')}${extra}`;
    })
    .join('\n')
    .slice(-6000);
}
