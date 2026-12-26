# On-call

Start at `/admin/health`. It lists active alerts, open errors with their log lines, and
whether each scheduled job is running. Railway has the full API log.

## Setup

1. **Sentry**: create an account with two projects, API (Node) and web (Next.js). Put the API
   DSN in `SENTRY_DSN_API`, and the web DSN in both `SENTRY_DSN_WEB` and
   `NEXT_PUBLIC_SENTRY_DSN_WEB`. The last one needs a web rebuild.
2. **Who gets alerts** (API variables):
   - `ONCALL_EMAILS`: comma-separated. Unset = every admin.
   - `ONCALL_PHONES`: comma-separated, like `+17325550100`. Unset = no texts.
   - `ONCALL_SMS_FROM`: a number in our Twilio account that is approved for texting. Use one
     that isn't assigned to a contractor. Required when `ONCALL_PHONES` is set.
3. **Railway cron service** "On-call check", `*/5 * * * *`, calling
   `/v1/internal/ops/check` (command in CLAUDE.md §14). Until it runs, `/admin/health` says
   alerts are off.
4. In Sentry, open Crons after the first run. The monitor `api-health-check` creates itself.
   Add an alert that emails you when it is missed or fails. This is the only alarm for a
   total outage.
5. Test it: pause the cron service for 15 minutes and confirm Sentry emails you.

## What each alert means

| Alert | Look at first |
|---|---|
| Caller waiting for a reply | The conversation in admin. If there are several, OpenAI's status, then the API log. |
| The assistant is failing | OpenAI's status page, then the account's credit and limits. Callers got a "someone will text you back" message and the contractor was texted. |
| Events not processed | `webhook_events` where `processed_at` is null. The `error` column says why. Stripe events retry by themselves; a stuck Twilio event may be a caller who never got a text. |
| Texts are not being delivered | `messages.delivery_error_code`, then the Twilio balance and campaign registration. |
| High error rate | Errors on `/admin/health`, and the last deploy. Roll back in Railway if it started there. |
| Scheduled job late | Its Railway service: does it exist, and does its last run show an error? |
| The health check is failing | Supabase's status and the project's connection limits. Nothing can be saved while the database is down. |
| Sentry: `api-health-check` missed | The API is down or the cron service stopped. Railway, `api` service, latest deploy. |

**Acknowledge** stops the reminders while you work on it. The alert clears itself when the
problem goes away. **Mark fixed** closes an error; it emails again if it comes back.
