# ADR 0015: The operator's own calendar blocks slots

**Status**: accepted (2026-12-26).

## Context

Availability only looked at appointments booked through us. A contractor with a dentist
appointment at 10 could be booked at 10. We had told Google that no calendar data reaches
OpenAI, which was only true because of this.

## Decision

- `check_availability` and every booking, hold and move read Google free/busy
  (`appointments/operator-busy.ts`). Each busy event takes one truck, without a travel
  buffer, because we don't know where it is. Our own appointments are cut out first so they
  don't count twice.
- If the calendar can't be read, nothing is booked and the caller goes to the operator.
- OpenAI gets one merged list of unavailable time ranges. It is never told which came from
  Google, and we never read event details. The privacy policy says so.
- Slots are checked and written under a per-operator in-memory lock
  (`common/concurrency/keyed-lock.ts`), so two callers can't both get the last one.
- An operator needs saved working hours before buying a number. Empty hours mean "any time",
  which let the assistant book at 3 AM.

## Consequences

- Google's AI questions need the new answer in `docs/google-ai-ml-compliance-reply.md`.
- An all-day event marked busy blocks that whole day on a one-truck account.
- The lock covers one API instance. Before running two, move it to Postgres.
