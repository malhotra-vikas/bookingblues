# ADR 0016: Deposits are switched off

**Status**: accepted (2026-12-26). Pauses ADR 0005.

## Context

Vikas asked to stop collecting any money on the contractor's behalf for now, and for the
product and site to stop saying we do.

## Decision

- `DEPOSITS_ENABLED` on the API and `NEXT_PUBLIC_DEPOSITS_ENABLED` on the web, both off
  unless set to `true`.
- With it off, the API won't create a deposit checkout, start Stripe Connect onboarding, turn on
  a booking fee, or open a `/pay` link. The assistant ignores any saved fee, books straight
  away, and is told never to ask for a payment or card details. This holds even if an operator
  row says fees are on.
- The deposit and payout steps in onboarding and settings, and the fee columns, are hidden.
  Fee columns still show if a past appointment had one, so it can be refunded.
- Marketing, terms, privacy, FAQ and `llms.txt` now say we don't collect from callers. That
  wording is not behind the switch.
- The deposit code stays. The Stripe Connect webhook secret is only required when it's on.

## Consequences

- Stripe Connect isn't needed to launch. The contractor's subscription is unaffected.
- To bring deposits back: rewrite the pages above and bump `TERMS.version`, turn on Connect, run
  `stripe-golive-create.mjs --with-deposits`, then set both variables and test with a real card.
