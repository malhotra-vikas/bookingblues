# ADR 0017: Monitoring and on-call

**Status**: accepted (2026-12-26).

## Context

Most `logger.error` calls only reached Railway's log view, and nothing told us when callers
were stuck, texts bounced or a scheduled job stopped. Slack is gone (ADR 0013).

## Decision

- **Errors.** Every `error` log line becomes an issue in `ops_issues`, grouped by service and
  message, with up to 20 masked log lines from the same request, conversation or operator.
  The logger does this (`common/ops/ops-recorder.ts`), so call sites do nothing. They also go
  to Sentry.
- **Metrics.** Requests, response times, OpenAI calls and tokens are counted in memory in
  5-minute buckets and written to `ops_metrics` every 30 seconds and on shutdown. Product
  usage is read from the tables we already have (`ops_usage_report`). No deposit figures.
- **Alerts.** `POST /v1/internal/ops/check` runs every 5 minutes and applies
  `modules/ops/ops-rules.ts`. Critical alerts are texted and emailed, and repeated every 2
  hours until acknowledged. Late jobs and new errors are emailed.
- **Total outage.** Something that is down can't report itself. Each check sends a Sentry cron
  check-in (`api-health-check`), and Sentry alerts when two are missed.
- Staff see it all at `/admin/health` and `/admin/usage`. Rows are deleted after 90 days.

We did not add Datadog, PagerDuty or similar: this needs one paid account fewer, and Sentry's
free plan covers one cron monitor.

## Consequences

- Log an `error` only for something a person should look at. It will email someone.
- A crash loses up to 30 seconds of counts. Sentry still has the error.
- Alert texts need approved Twilio texting. Until then alerts arrive by email.
- Alert texts go through the same Twilio account as caller texts, so a Twilio outage is
  reported by email only.
- Nothing is recorded with `NODE_ENV=development`.
