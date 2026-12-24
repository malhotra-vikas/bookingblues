# ADR 0012: Randy's Wrench launches for the trades only, with one plan

**Status**: accepted (2026-12-24).

## Context

KeeprSteady sold to home-service trades and to Medicare/insurance agents and FMOs, on
three plans (Solo, Crew, Fleet). Randy's Wrench starts over with new accounts, and Vikas
wants a simpler launch: trades only at first, and Solo as the only plan.

## Decision

- **Insurance is hidden, not deleted.** The marketing pages, navigation, Terms and
  Privacy sections are gone, and the old `/for/insurance-agents`, `/for/medicare-agents`
  and `/for/fmos` URLs redirect (temporarily) to the home page. The API code stays and is
  off unless `insurance` is listed in `ENABLED_CATEGORIES`, which must stay unset or
  trades-only.
- **Solo is the only plan on sale**: `OFFERED_PLANS` in
  `apps/api/src/modules/billing/billing.dto.ts` (checkout, admin special pricing and
  `/v1/plans`) and `PLANS` in `apps/web/lib/brand.ts` (every page). Crew and Fleet limits,
  overage billing and take rates stay in the API, unused.
- **Solo's rules are unchanged**: $199/month or $1,990/year, 80 people a month, 15%
  deposit fee. At 80, new callers get a "we'll call you back" text until the month resets.
  With no bigger plan to move to, the limit emails and dashboard point to us instead of an
  upgrade. This is a default, not a decision by Vikas, and can change before launch.

## Bringing something back

The removed copy is in git at `93373d8`. For a plan, add it to both lists, recreate its
Stripe prices and coupon, and restore the wording in Terms section 3, the FAQ and the limit
emails. For insurance, enable the category in both env vars and restore the pages; it also
needs its own A2P campaign.
