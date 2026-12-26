import { createHash } from 'node:crypto';

import * as Sentry from '@sentry/node';

import { maskDeep, maskText } from './mask';

const BUCKET_MS = 5 * 60_000;
const RECENT_LINES = 400;
const SAMPLE_LINES = 20;
/** One bad deploy can log endless variations; past this the counters still tell the story. */
const MAX_PENDING_ISSUES = 100;
const MAX_PENDING_METRICS = 5_000;
const SENTRY_GAP_MS = 5 * 60_000;

type LogLine = Record<string, unknown>;

export interface MetricRow {
  readonly bucket_start: string;
  readonly name: string;
  readonly label: string;
  count: number;
  total: number;
}

export interface IssueRow {
  readonly fingerprint: string;
  readonly source: string;
  title: string;
  count: number;
  sample: { error: unknown; lines: unknown[]; release: string | null };
  readonly first_seen_at: string;
  last_seen_at: string;
}

export interface OpsBatch {
  readonly metrics: MetricRow[];
  readonly issues: IssueRow[];
}

/**
 * Holds counters and errors in memory until OpsService writes them to the database
 * (ADR 0017). It reads the finished log lines, so every `logger.error` in the code base
 * becomes a tracked issue without the call site knowing about it.
 *
 * Must never throw or log: it runs inside the logger.
 */
export class OpsRecorder {
  private metrics = new Map<string, MetricRow>();
  private issues = new Map<string, IssueRow>();
  private readonly recent: LogLine[] = [];
  private readonly sentAt = new Map<string, number>();

  count(name: string, label = '', total = 0): void {
    const bucket = new Date(Math.floor(Date.now() / BUCKET_MS) * BUCKET_MS).toISOString();
    this.addMetric({ bucket_start: bucket, name, label, count: 1, total });
  }

  /** One finished JSON log line, already redacted by Pino. */
  logLine(json: string): void {
    try {
      const line = JSON.parse(json) as LogLine;
      this.recent.push(line);
      if (this.recent.length > RECENT_LINES) this.recent.shift();
      // pino-http's own "request failed" line repeats what the error filter just logged.
      const isError = line.level === 'error' || line.level === 'fatal';
      if (isError && line.responseTime === undefined) this.addIssue(line);
    } catch {
      // Not JSON: nothing to track, and the line itself was still printed.
    }
  }

  drain(): OpsBatch {
    const batch = { metrics: [...this.metrics.values()], issues: [...this.issues.values()] };
    this.metrics = new Map();
    this.issues = new Map();
    return batch;
  }

  /** Put a batch back after a failed write, so a database outage doesn't lose what it caused. */
  restore(batch: OpsBatch): void {
    for (const row of batch.metrics) this.addMetric(row);
    for (const row of batch.issues) {
      const newer = this.issues.get(row.fingerprint);
      this.issues.set(row.fingerprint, newer
        ? { ...newer, count: newer.count + row.count, first_seen_at: row.first_seen_at }
        : row);
    }
  }

  /** The open errors not yet written, for an alert sent while the database is down. */
  pendingTitles(): string[] {
    return [...this.issues.values()].map((i) => i.title);
  }

  private addMetric(row: MetricRow): void {
    const key = `${row.bucket_start}|${row.name}|${row.label}`;
    const existing = this.metrics.get(key);
    if (existing) {
      existing.count += row.count;
      existing.total += row.total;
    } else if (this.metrics.size < MAX_PENDING_METRICS) {
      this.metrics.set(key, { ...row });
    }
  }

  private addIssue(line: LogLine): void {
    const source = typeof line.context === 'string' ? line.context : 'api';
    const message = typeof line.msg === 'string' ? line.msg : 'error';
    // Without a cause, name the route: otherwise every unexplained failure is one issue.
    const cause = causeOf(line.err) || (line.err ? requestName(line) : null);
    const title = maskText(cause && cause !== message ? `${message}: ${cause}` : message).slice(0, 300);
    const fingerprint = createHash('sha256')
      .update(`${source}|${withoutSpecifics(title)}`)
      .digest('hex')
      .slice(0, 32);
    const now = new Date().toISOString();
    const existing = this.issues.get(fingerprint);
    if (!existing && this.issues.size >= MAX_PENDING_ISSUES) return;

    const sample = {
      error: tidy(line),
      lines: this.linesAround(line).map(tidy),
      release: process.env.RAILWAY_GIT_COMMIT_SHA ?? null,
    };
    this.issues.set(fingerprint, {
      fingerprint,
      source,
      title,
      count: (existing?.count ?? 0) + 1,
      sample,
      first_seen_at: existing?.first_seen_at ?? now,
      last_seen_at: now,
    });
    this.toSentry(fingerprint, source, title, sample);
  }

  /** Lines from the same request, conversation or operator; otherwise from the same service. */
  private linesAround(line: LogLine): LogLine[] {
    const keys = [requestId(line), line.conversationId, line.operatorId].filter(Boolean);
    const related = this.recent.filter((l) =>
      keys.length > 0
        ? keys.includes(requestId(l)) || keys.includes(l.conversationId) || keys.includes(l.operatorId)
        : l.context === line.context,
    );
    return related.slice(-SAMPLE_LINES);
  }

  /** The error filter reports its own exceptions, with the stack trace. This covers the rest. */
  private toSentry(fingerprint: string, source: string, title: string, sample: IssueRow['sample']): void {
    if (source === 'ProblemDetailsFilter') return;
    const now = Date.now();
    if (now - (this.sentAt.get(fingerprint) ?? 0) < SENTRY_GAP_MS) return;
    if (this.sentAt.size > 1000) this.sentAt.clear();
    this.sentAt.set(fingerprint, now);
    Sentry.captureMessage(title, {
      level: 'error',
      fingerprint: ['log', fingerprint],
      tags: { source },
      extra: { log: sample.error, lines: sample.lines },
    });
  }
}

export const opsRecorder = new OpsRecorder();

function requestId(line: LogLine): unknown {
  return (line.req as { id?: unknown } | undefined)?.id;
}

function requestName(line: LogLine): string | null {
  const req = line.req as { method?: string; url?: string } | undefined;
  return req ? `${req.method} ${req.url?.split('?')[0]}` : null;
}

function causeOf(err: unknown): string | null {
  if (typeof err === 'string') return err;
  const message = (err as { message?: unknown } | null | undefined)?.message;
  return typeof message === 'string' ? message : null;
}

/** The same error about two different people or records is one issue. */
function withoutSpecifics(title: string): string {
  return title
    .replace(/[\da-f]{8}-[\da-f-]{27,}/gi, '#')
    .replace(/\b(?=\w*\d)[\w-]{6,}\b/g, '#')
    .replace(/\d+/g, '#');
}

/** Drops fields that are the same on every line, and query strings (they can carry sign-in codes). */
function tidy(line: LogLine): unknown {
  const { pid: _pid, hostname: _host, service: _service, req, ...rest } = line;
  return maskDeep({
    ...rest,
    ...(req ? { request: requestName(line), request_id: requestId(line) } : {}),
  });
}
