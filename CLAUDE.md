# CLAUDE.md — Randy's Wrench

This file is the source of truth for Claude Code working in this repo. Read it fully before making changes. When something here is wrong or out of date, fix this file in the same PR as the code change.

---

## 1. Product Overview

**Randy's Wrench** converts missed calls into booked appointments for blue-collar service businesses (plumbers, roofers, HVAC, electricians, garage door, locksmith, pest control, landscaping). The contractor never picks up a missed call again, and never loses a job to a competitor who answered first.

**End-user (the "Operator")**: a small contractor or solo trade pro.
**Caller**: a homeowner or property manager trying to reach the Operator.

**Value loop**:
1. Operator signs up, pays subscription, gets a Twilio number, connects Google Calendar.
2. Operator forwards busy/no-answer calls to their Twilio number (carrier conditional forwarding).
3. Caller dials Operator, hits voicemail / no answer, gets forwarded to Twilio.
4. Twilio plays a brief greeting, hangs up, and immediately texts the caller.
5. Our AI bot conducts an SMS conversation, scoped strictly to the Operator's trade category.
6. Bot vets the caller, captures job details, proposes available time slots from Google Calendar, books the appointment.
7. Confirmation SMS + email to both Operator and Caller.

**We do not collect money from callers.** Deposits are switched off (`DEPOSITS_ENABLED`, ADR 0016): don't offer, mention or charge one anywhere. The deposit code below is kept but dormant.

Everything else is secondary. If a feature does not directly serve this loop, it is post-MVP.

---

## 2. How Claude Code Should Work in This Repo

- **Read before writing.** Before touching a domain, read its module's README and any related migrations. Domains: `auth`, `admin`, `billing`, `telephony`, `calendar`, `conversations`, `appointments`, `payments`, `handoffs`.
- **Stay in scope.** If a task drifts beyond what was asked, surface it as a follow-up rather than expanding the diff.
- **Schema changes are migrations.** Never edit a committed migration. Add a new one.
- **No silent fallbacks for external services.** If Twilio, Stripe, OpenAI, or Google fail, fail loudly with a structured error, retry per the documented policy, and alert. Never swallow.
- **Webhooks are append-only event handlers.** Idempotency keys required for every webhook handler.
- **No PII in logs.** Mask phone numbers (last 4 only), emails (first char + domain), and never log message bodies at info level.
- **Follow the existing module pattern.** NestJS modules are vertical slices: controller, service, repository, dto, types, tests, all in one folder.

---

## 3. Architecture

```
                         +-------------------+
                         |  Caller's phone   |
                         +---------+---------+
                                   | (1) calls Operator
                                   v
                         +---------+---------+
                         | Operator's mobile |
                         +---------+---------+
                                   | (2) busy / no answer, conditional forward
                                   v
                         +---------+---------+
                         |  Twilio Number    |
                         | (assigned to Op)  |
                         +---------+---------+
                            |             |
            (3) Voice TwiML |             | (4) inbound SMS
            -> brief greet  |             |     webhook
               + hangup     |             |
                            v             v
                         +---------+---------+
                         |   API (NestJS)    |
                         |   on Railway      |
                         +---------+---------+
                            |     |     |
              +-------------+     |     +--------------+
              v                   v                    v
     +--------+------+   +--------+--------+   +-------+--------+
     |   Supabase    |   |   OpenAI API    |   | Twilio (out)   |
     |  (Postgres,   |   | (chat + tools)  |   | Google Cal API |
     |   Auth, RLS)  |   |                 |   | Stripe API     |
     +---------------+   +-----------------+   +----------------+

                         +-------------------+
                         |  Web (Next.js)    |
                         |  on Railway       |
                         +-------------------+
                                   ^
                                   | HTTPS, Supabase auth cookie
                            Operator dashboard,
                            signup, settings,
                            onboarding wizard,
                            /admin (staff-only)
```

The API is the only service that talks to Twilio, OpenAI, Stripe, and Google. The Web app talks only to the API and Supabase Auth.

---

## 4. Tech Stack (locked for MVP)

| Layer | Choice | Reason |
|---|---|---|
| Package manager | pnpm | Workspace-native, fast, deterministic |
| Monorepo | Turborepo | Caching, task graph, minimal config |
| API | NestJS (Node 22, TypeScript strict) | Module boundaries, DI, mature webhook patterns |
| Web | Next.js 15 (App Router, TypeScript strict) | Operator dashboard, marketing pages, Stripe Checkout redirect |
| Database | Supabase Postgres | Managed Postgres, RLS, generated types |
| Auth | Supabase Auth (email + password, magic link) | First-party with the DB, RLS integration |
| ORM / DB client | `@supabase/supabase-js` with generated types | Single source of truth, RLS-aware |
| Migrations | Supabase CLI migrations (`supabase/migrations/*.sql`) | Reviewable SQL, no ORM drift |
| Telephony | Twilio (Programmable Voice + Messaging) | Number provisioning API, mature SMS |
| AI | OpenAI Chat Completions, model `gpt-4.1-mini` for routing, `gpt-4.1` for booking | Tool calling, structured outputs |
| Calendar | Google Calendar API v3 | Required by Operator audience |
| Payments | Stripe (Subscriptions for Randy's Wrench SaaS; Connect Express for booking fees, switched off, ADR 0016) | Industry standard, marketplace pattern |
| Email | Resend | Simple API, good DX, transactional only |
| Handoffs to a person | Text + email to the operator, who answers by text or on the conversation page (ADR 0013, 0014) | The operator owns the customer; no staff tool to run |
| Queue | Postgres-backed via `pg-boss` | One less infra dependency for MVP |
| Deployment | Railway (API + Web as separate services) | Operator preference, simple env management |
| Logging | Pino with redaction config | Structured JSON, PII redaction built-in |
| Error tracking | Sentry | Both API and Web |
| Observability | Railway logs, Sentry, and our own metrics, errors and alerts at `/admin/health` and `/admin/usage` (ADR 0017, `docs/ON_CALL.md`) | |

Do not introduce new top-level dependencies without updating this file and the architecture decision record.

Added since: `qrcode` + `@types/qrcode` (web only, ADR 0011) for the Settings "Call-us QR code" card and the printable poster (`/settings/qr-poster`).

---

## 5. Repository Layout

```
bookingblues/
├── apps/
│   ├── api/                    # NestJS API
│   │   ├── src/
│   │   │   ├── modules/
│   │   │   │   ├── auth/
│   │   │   │   ├── billing/         # Randy's Wrench subscription
│   │   │   │   ├── telephony/       # Twilio numbers, voice TwiML, SMS
│   │   │   │   ├── conversations/   # SMS conversation state machine
│   │   │   │   ├── ai/              # OpenAI client, prompts, tool dispatch
│   │   │   │   ├── calendar/        # Google OAuth, free/busy, insert event
│   │   │   │   ├── appointments/
│   │   │   │   ├── payments/        # Stripe Connect, booking fees
│   │   │   │   ├── operators/       # Operator profile, category, settings
│   │   │   │   ├── usage/           # plan usage metering, limits, overage billing, usage emails
│   │   │   │   ├── ops/             # metrics, tracked errors, on-call alerts, usage report
│   │   │   │   └── webhooks/        # Twilio, Stripe, Google webhook entrypoints
│   │   │   ├── common/              # guards, interceptors, filters, decorators
│   │   │   ├── config/              # env loading, validation
│   │   │   ├── jobs/                # pg-boss workers
│   │   │   └── main.ts
│   │   ├── test/
│   │   └── README.md
│   └── web/                    # Next.js
│       ├── app/
│       │   ├── (marketing)/         # /, /pricing, /faq
│       │   ├── (auth)/              # /login, /signup
│       │   ├── (dashboard)/         # /dashboard, /settings, /appointments
│       │   └── api/                 # only thin proxies if absolutely needed
│       ├── components/
│       ├── lib/
│       └── README.md
├── packages/
│   ├── shared/                 # shared types, zod schemas, constants
│   ├── db-types/               # Supabase generated types (pnpm gen:db)
│   └── config/                 # eslint, tsconfig, prettier presets
├── supabase/
│   ├── migrations/             # numbered .sql files, append-only
│   ├── seed.sql
│   └── config.toml
├── .env.example
├── package.json
├── pnpm-workspace.yaml
├── turbo.json
└── CLAUDE.md                   # this file
```

---

## 6. Local Development

**Prerequisites**: Node 22, pnpm 9, Docker (for local Supabase), Stripe CLI, Twilio CLI, ngrok or `tailscale serve` for inbound webhooks.

**Setup**:
```bash
pnpm install
cp .env.example .env.local
supabase start
pnpm gen:db                       # generate db-types from local supabase
pnpm dev                          # turbo dev across apps
```

**Webhook tunneling** (one terminal each):
```bash
ngrok http 3001                   # API
stripe listen --forward-to http://localhost:3001/webhooks/stripe
twilio phone-numbers:update <NUM> --sms-url=<ngrok>/webhooks/twilio/sms --voice-url=<ngrok>/webhooks/twilio/voice
```

**Common commands**:
```bash
pnpm dev                          # run all apps
pnpm dev --filter api             # run api only
pnpm test                         # all tests
pnpm test --filter api            # api tests only
pnpm lint
pnpm typecheck
pnpm gen:db                       # regenerate Supabase types
pnpm db:migration:new <name>      # new migration file
pnpm db:reset                     # nuke local DB and reapply migrations + seed
```

---

## 7. Environment Variables

All variables loaded via `apps/api/src/config/env.ts` using `zod` validation. The API will refuse to boot with missing or invalid env vars. The Web app has its own narrower zod schema.

| Var | Used by | Purpose |
|---|---|---|
| `NODE_ENV` | both | `development` / `production` / `test` |
| `APP_URL` | both | Public URL of the Web app, e.g. `https://randyswrench.com` |
| `API_URL` | both | Public URL of the API |
| `SUPABASE_URL` | both | Project URL |
| `SUPABASE_ANON_KEY` | web | RLS-bounded client key |
| `SUPABASE_SERVICE_ROLE_KEY` | api only | Bypasses RLS. Never expose to web. |
| `SUPABASE_JWT_SECRET` | api | Verify Supabase-issued JWTs |
| `TWILIO_ACCOUNT_SID` | api | |
| `TWILIO_AUTH_TOKEN` | api | Used to validate webhook signatures |
| `TWILIO_API_KEY_SID` | api | API key for outbound calls |
| `TWILIO_API_KEY_SECRET` | api | |
| `TWILIO_MESSAGING_SERVICE_SID` | api | Optional, for sender pool |
| `OPENAI_API_KEY` | api | |
| `STRIPE_SECRET_KEY` | api | Platform key |
| `STRIPE_WEBHOOK_SECRET` | api | Platform webhook secret |
| `DEPOSITS_ENABLED` / `NEXT_PUBLIC_DEPOSITS_ENABLED` | api / web | Collecting deposits from callers. Off unless `true`; set both together (ADR 0016). |
| `STRIPE_CONNECT_WEBHOOK_SECRET` | api | Connected accounts webhook secret. Only needed with `DEPOSITS_ENABLED` on. |
| `STRIPE_PRICE_SOLO_MONTHLY` / `STRIPE_PRICE_SOLO_ANNUAL` | api | Solo plan price IDs, the only plan on sale. Printed by `scripts/stripe-golive-create.mjs`. |
| `STRIPE_PUBLISHABLE_KEY` | web | |
| `PLATFORM_TAKE_RATE_BPS` | api | Default 1000 (10%) for booking fee cut |
| `MIN_PLATFORM_FEE_CENTS` | api | Default 100 ($1.00) floor on platform fee |
| `TRIAL_DAYS` | api | Default 7; mirrored on Stripe Checkout creation |
| `TRIAL_GUARD_EXEMPT_EMAIL_DOMAINS` | api | Comma-separated login-email domains skipped by the one-trial-per-person guard (§17 Trial abuse). Unset in prod. |
| `TRIAL_GUARD_EXEMPT_EMAILS` | api | Comma-separated mailboxes skipped by the same guard; each covers all its `+tag` / Gmail-dot aliases. Prod: `malhotra.vikas@gmail.com` (owner's test accounts). |
| `SIGNUP_APPROVAL_REQUIRED` | api | **Temporary.** `true` = new signups need an admin's approval before they can get a Randy's Wrench number; their trial starts at approval (§9.1 Signup approval). Unset/`false` = open signups. Approve everyone waiting before turning it off. |
| `GOOGLE_OAUTH_CLIENT_ID` | api | |
| `GOOGLE_OAUTH_CLIENT_SECRET` | api | |
| `GOOGLE_OAUTH_REDIRECT_URI` | api | |
| `RESEND_API_KEY` | api | |
| `CAREERS_INBOX_EMAIL` | api | Recipient(s) for `/careers` applications (resume attached, Reply-To = applicant). Comma-separated for several; validated at boot; the first is named to applicants in error messages. Default `apply@randyswrench.com`. Scheduling links are web env vars (below). |
| `SURVEY_INBOX_EMAIL` | api | Recipient(s) for missed-calls questionnaire responses (`missedcalls.randyswrench.com`). Comma-separated for several; every address validated at boot. Default `sales@randyswrench.com`. See `docs/SURVEY_SUBDOMAIN.md`. |
| `ENCRYPTION_KEY` | api | 32-byte hex, AES-256-GCM key for at-rest encryption of Google refresh tokens |
| `SENTRY_DSN_API` | api | Sentry DSN for the API (server). No-op when unset. |
| `SENTRY_DSN_WEB` | web | Sentry DSN for the Web server/edge runtime. No-op when unset. |
| `NEXT_PUBLIC_SENTRY_DSN_WEB` | web | Sentry DSN for the Web browser bundle (must be public to reach the client). No-op when unset. |
| `SENTRY_ORG` / `SENTRY_PROJECT` / `SENTRY_AUTH_TOKEN` | web (build) | Optional. Only for source-map upload during the web build; the Sentry build plugin no-ops without them. |
| `ONCALL_EMAILS` | api | Who gets on-call alerts, comma-separated. Unset = every admin. |
| `ONCALL_PHONES` | api | Phones texted for critical alerts, comma-separated E.164. Unset = email only. |
| `ONCALL_SMS_FROM` | api | Our Twilio number those texts come from. Required with `ONCALL_PHONES`. |
| `LOG_LEVEL` | api | `info` in prod, `debug` in dev |
| `ENABLED_CATEGORIES` | api | Comma-separated category slugs operators may pick. Unset = the 5 trades (`DEFAULT_ENABLED_CATEGORIES`). `insurance` is opt-in: add it here AND in `NEXT_PUBLIC_ENABLED_CATEGORIES`. |
| `NEXT_PUBLIC_ENABLED_CATEGORIES` | web | Same list for the onboarding wizard's category picker. Keep in sync with the API. |
| `NEXT_PUBLIC_DEMO_BOOKING_URL` | web | Client pitch / demo Cal.com link (header, home, pricing, FAQ, comparison, trade pages, contact, survey). Default `https://cal.com/malhotra-vikas/intro-call`. Built into the bundle via `next.config.mjs` `env`: a change applies after the web rebuild. |
| `NEXT_PUBLIC_DEMO_BOOKING_EMBED_URL` | web | Optional: inline calendar on `/contact`. Unset = the demo link itself. Never Cal.com's `/embed` URL in a plain iframe: that page stays hidden without Cal's embed script (blank box, 2026-11-10). |
| `NEXT_PUBLIC_CAREERS_BOOKING_URL` | web | Careers interview / onboarding Cal.com link (careers page). Default `https://cal.com/malhotra-vikas/15min`. |
| `NEXT_PUBLIC_SETUP_CALL_BOOKING_URL` | web | "Schedule a setup call" banner in the onboarding wizard. Empty = hidden. |
| `CRON_SHARED_SECRET` | api | `X-Cron-Secret` header value for `/v1/internal/*` cron endpoints (incl. the daily `usage/reconcile-overage` and the 10-minute `webhooks/replay`). Unset = those endpoints refuse every call. |

Rotation: `ENCRYPTION_KEY` is versioned; the encryption helper writes a key version prefix on every ciphertext so we can rotate without downtime. See `apps/api/src/common/crypto/encryption.service.ts`.

---

## 8. Database Schema

All tables live in the `public` schema. Every table has `id uuid primary key default gen_random_uuid()`, `created_at timestamptz default now()`, and `updated_at timestamptz default now()` with a trigger.

**Multi-tenancy rule**: every Operator-scoped row carries `operator_id uuid references operators(id) on delete cascade`. RLS uses this column.

### Core tables

```
operators
  id, user_id (FK auth.users), business_name, category (text FK → categories.slug),
  trade_metadata jsonb,            -- e.g. license number, service area zip codes
  personal_phone_e164, twilio_number_e164 (nullable until provisioned),
  twilio_number_sid (nullable),
  google_calendar_id (nullable), google_calendar_connected_at,
  booking_fee_enabled bool default false,
  booking_fee_cents (nullable),     -- only meaningful if enabled
  stripe_customer_id, stripe_subscription_id,
  subscription_status,              -- 'trialing','active','past_due','canceled','incomplete','incomplete_expired'
  trial_ends_at timestamptz,        -- mirrors Stripe; gate UI off this
  stripe_connect_account_id (nullable),
  stripe_connect_charges_enabled bool default false,
  stripe_connect_payouts_enabled bool default false,
  onboarding_completed_at,
  timezone (IANA, e.g. America/New_York),
  business_hours jsonb,             -- { mon: [{start, end}], ... }; {} = never set, and required before a number
  visit_duration_min int default 60,-- appointment length; AI proposes/books this
  truck_count int default 1,        -- concurrent-capacity: up to N jobs at once,
                                    -- 30-min travel buffer between same-truck jobs
  special_price_plan, special_price_cadence, special_price_cents,
  special_price_periods, special_price_coupon_id, special_price_set_at
                                    -- admin-set special pricing (all set or all null);
                                    -- per-operator Stripe repeating coupon, replaces the
                                    -- Founding coupon at checkout (billing/special-pricing.ts)
  approved_at, approved_by,         -- temporary signup approval (§9.1); null approved_at = waiting.
  approval_requested_at             -- admins emailed once; existing operators backfilled approved

escalations                          -- a conversation a person owns; while 'open' the assistant is silent
  operator_id, conversation_id, caller_phone_e164, reason, opened_by,
  status ('open','resolved'), resolved_at, resolved_by_user_id
  unique (conversation_id) where status = 'open'

sales_reps      user_id (pk, FK auth.users)          -- service role only
lead_claims     user_id (the lead), claimed_by_user_id (the rep), claimed_at   -- service role only

categories  (lookup table, seeded)
  slug (pk: 'plumbing','roofing','hvac','electrical', ...),
  display_name, vetting_questions jsonb, system_prompt_template

calendar_connections
  operator_id (unique),
  provider ('google'),
  encrypted_refresh_token bytea,    -- AES-256-GCM, with key version prefix
  access_token_cache text, access_token_expires_at,
  scopes text[],
  connected_email

twilio_numbers
  id, phone_number_e164 (unique), twilio_sid (unique),
  operator_id (nullable -> assigned), status ('available','assigned','released'),
  purchased_at, released_at

conversations
  id, operator_id, caller_phone_e164,
  status ('active','awaiting_caller','awaiting_bot','completed','abandoned','escalated'),
  last_message_at, started_at, completed_at,
  outcome ('booked','no_show_intent','out_of_scope','spam','rejected','timeout'),
  summary text                       -- written at end-of-conversation
  intake_answers_enc text (nullable) -- insurance intake answers, AES-256-GCM (EncryptionService)
  emergency_at, emergency_reason, emergency_handled_at  -- flagged on the site until handled (ADR 0014)
  unique (operator_id, caller_phone_e164, started_at)

messages
  id, conversation_id, role ('caller','bot','system','operator'),
  body text,
  twilio_message_sid (nullable, only for caller/bot),
  ai_tool_calls jsonb,               -- when role='bot' and a tool was used
  created_at

appointments
  id, operator_id, conversation_id (nullable for manual entries),
  caller_phone_e164, caller_name, caller_email (nullable),
  job_summary text,
  scheduled_for_start timestamptz, scheduled_for_end timestamptz,
  google_event_id (nullable),
  status ('proposed','confirmed','cancelled','completed','no_show'),
  fee_cents (nullable), fee_status ('none','pending','paid','refunded','expired'),
  fee_payment_intent_id (nullable),
  fee_checkout_session_id (nullable)
  intake_answers_enc text (nullable) -- copied from the conversation at booking; decrypted
                                     -- server-side for the operator, never sent as ciphertext

payments
  id, operator_id, appointment_id, type ('booking_fee'),
  stripe_connected_account_id,      -- the operator's Connect account, denormalized
  stripe_payment_intent_id (unique),
  stripe_charge_id (nullable),
  amount_cents,                     -- gross charged to caller
  application_fee_cents,            -- our cut, settled to platform automatically
  currency,
  status ('pending','succeeded','failed','refunded','partially_refunded'),
  refunded_at,
  raw_event jsonb,
  created_at

webhook_events
  id, source ('twilio','stripe','stripe_connect','google'),
  event_id (provider id), signature_verified bool,
  payload jsonb, processed_at, error text,
  unique (source, event_id)          -- IDEMPOTENCY KEY

audit_log
  id, actor_user_id (nullable), operator_id (nullable),
  action, resource_type, resource_id, metadata jsonb, ip_address, user_agent

usage_callers                        -- plan usage: one row per unique person per monthly window
  operator_id, window_start, caller_phone_e164
  unique (operator_id, window_start, caller_phone_e164)
usage_alerts                         -- 80% / 100% emails, one per threshold per window per limit
  operator_id, window_start, threshold_pct (80|100), limit_people,
  unique (operator_id, window_start, threshold_pct, limit_people)  -- a mid-window upgrade re-alerts at the new limit
usage_overage_charges                -- one claim per billed window (idempotency for overage billing)
  operator_id, window_start, window_end, people_used, people_included, batches, amount_cents,
  status ('none','pending','invoiced','paid','failed'), stripe_invoice_id, stripe_invoice_item_id
  unique (operator_id, window_start)
trial_identities                     -- one free trial per person (billing/trial-guard.service.ts); service role only
  kind ('email','phone','card','google'), value_hash (sha256), operator_id (on delete set null)
  unique (kind, value_hash, operator_id)
ops_metrics     bucket_start, name, label (pk), count, total     -- 5-minute counters; service role only
ops_issues      fingerprint (unique), source, title, sample (masked log lines), status   -- service role only
ops_alerts      key (one open per key), severity, acknowledged_at, resolved_at           -- service role only
operators.overage_unpaid_invoice_id  -- set while a standalone (annual-plan) overage invoice is unpaid → AI paused
```

Usage windows are monthly, anchored on `operators.current_period_start` (`modules/usage/usage-window.ts`).
**Only Solo is on sale** (`OFFERED_PLANS` in `billing.dto.ts`, `PLANS` in `apps/web/lib/brand.ts`, ADR 0012); the Crew / Fleet rules below are kept but unused.
Limits (`billing/plan-limits.ts`): Solo 80 people (blocks new callers at the limit), Crew 500 / Fleet 1500
(overage $100 per started batch of 50). **Free trial: 30 people on any plan, blocking, never billed**
(`usageLimitsFor`, `TRIAL_PEOPLE_LIMIT`) — applies only to Stripe trials (`trialing` + `stripe_subscription_id`);
comped / sales-rep accounts (`trialing`, no subscription) keep their plan's rules. Ending the trial early
(`POST /v1/billing/end-trial`) starts a fresh window at the full plan limit. New usage tables are read-own-only under RLS; writes via service role.

### RLS policies (MVP set)

- `operators`: SELECT only where `user_id = auth.uid()`. INSERT/UPDATE/DELETE only via API service role — never add a client UPDATE policy: the row holds billing state (`subscription_status`, `plan`, `overage_unpaid_invoice_id`, Connect flags), so an operator could un-pause or un-cap themselves (AUDIT-2026-11-04 #1, migration `20261104000001`; pinned by `test/rls.spec.ts`).
- `appointments`, `conversations`, `messages`, `payments`: SELECT only where `operator_id` belongs to `auth.uid()`. All writes via service role from API.
- `webhook_events`, `audit_log`, `twilio_numbers`, `categories`, `calendar_connections` (it holds Google tokens): no anon/authenticated access. Service role only.

The Web app uses the anon key and reads via RLS. The API uses the service role and is responsible for authorization checks itself, with RLS as defense in depth.

### Migration discipline

- Numbered files, e.g. `20260105_0001_create_operators.sql`.
- Forward-only. No `down`. To revert, write a new forward migration.
- Each migration is reviewed for: RLS, indexes, FK cascade behavior, default values for existing rows.

---

## 9. Core Workflows

### 9.1 Operator signup & onboarding

1. Visitor lands on `/pricing`, picks plan, clicks Subscribe.
2. Web creates a Supabase Auth user (email/password), then calls `POST /api/billing/checkout-session` which creates a Stripe Checkout Session in subscription mode with:
   - `client_reference_id = operators.id`
   - `subscription_data.trial_period_days = 7`
   - `payment_method_collection = 'always'` (card required at signup; reduces trial abuse and improves conversion)
   - `subscription_data.trial_settings.end_behavior.missing_payment_method = 'cancel'`
3. Stripe webhook `checkout.session.completed` updates `operators.subscription_status='trialing'`, sets `trial_ends_at`, and stores `stripe_subscription_id`. Trial users get full feature access.
4. Onboarding wizard (gated by `subscription_status IN ('trialing','active')`):
   - Step 1: Pick category (plumbing, roofing, etc.). Stored on `operators.category`.
   - Step 2: Enter personal phone (E.164 normalized via `libphonenumber-js`). We send a verification SMS via Twilio Verify.
   - Step 3: Working hours and time zone (`HoursFields.tsx`). Without them the assistant would accept any time, so the API refuses to sell a number (409).
   - Step 4: Provision Twilio number. API picks a local number in the Operator's area code (best effort), purchases it, attaches it to `twilio_numbers`, links it to `operators.twilio_number_sid`. Configure SMS and Voice webhook URLs, attach it to the Messaging Service (if that fails the number is given back).
   - Step 5: Connect Google Calendar (OAuth, scopes `calendar.events` for booking + `calendar.freebusy` for availability). Refresh token encrypted at rest.
   - Booking fee and payout steps: hidden while deposits are off (ADR 0016). When on: booking fee config (optional, off by default). If Operator opts in, set `booking_fee_enabled=true`, set `booking_fee_cents`, and kick off Stripe Connect Express onboarding to collect the Operator's payout details. Cannot collect or transfer fees until both `charges_enabled=true` (on platform side, automatic) and `payouts_enabled=true` (on connected account).
   - Step 7 (step 9 with deposits on): Show carrier-specific conditional forwarding instructions for the Operator's mobile carrier.
5. Set `onboarding_completed_at`. Dashboard becomes accessible.

**Signup approval (temporary, `SIGNUP_APPROVAL_REQUIRED=true`)** — `billing/signup-approval.service.ts`, migration `20261204000001`:
- A new operator can do every step except get a number: `POST /v1/operators/me/twilio-number` returns 403 `operator.pending_approval`; `GET /v1/operators/me` and `/v1/dashboard/metrics` carry `approval_pending` (wizard shows "under review", banner shows "Awaiting approval"); `POST /v1/billing/end-trial` is refused.
- The trial starts at approval: on `customer.subscription.created/updated` (after the trial guard) a still-trialing subscription's `trial_end` is pushed out `APPROVAL_HOLD_DAYS` (365), so the card is not charged while waiting; all admins are emailed once (`approval_requested_at`). A trial the guard ended stays ended.
- Admin "Approve signup" on the dossier (`POST /v1/admin/operators/:id/approve`): writes `approved_at` first (so the resulting webhook doesn't re-hold), then sets `trial_end = now + TRIAL_DAYS` (rolls back on a Stripe failure), audits `operator.approved`, emails the operator. Admin list filter "Waiting for approval".
- Sales-rep-created accounts are approved at creation. To reopen public signups, approve everyone waiting (their trials are on a 365-day hold), then unset the env var.

**Trial state handling**:
- Days 3 and 6: trial reminder emails via Resend.
- Day 7: Stripe automatically attempts to charge the saved card. Webhook `customer.subscription.updated` flips status to `active` on success, or `past_due` / `canceled` on failure.
- If trial converts to `past_due`: same degraded mode as in 9.5 Flow A (greeting plays, polite SMS, no AI booking, no fee collection).
- If status becomes `canceled` or `incomplete_expired`: release the Twilio number after a 7-day grace, mark calendar connection inactive, archive conversations and appointments (read-only). Operator data retained for 30 days then purged on schedule (compliance + reactivation friendly).

### 9.2 Inbound call to SMS handoff (the critical path)

1. Caller dials Operator's mobile, no answer, carrier forwards to the Operator's Twilio number.
2. Twilio POSTs to `/webhooks/twilio/voice/:operatorId`. We respond with TwiML:
   ```xml
   <Response>
     <Say voice="Polly.Joanna">Thanks for calling {business_name}. They are with another customer. We will text you right away to schedule.</Say>
     <Hangup/>
   </Response>
   ```
3. Same handler enqueues a `conversation.start` job. The job:
   - Creates or resumes a `conversations` row (status `awaiting_bot`).
   - Sends the opening SMS via Twilio Messaging API. Opening message is category-specific and includes Operator business name.
   - Logs an `audit_log` entry.
4. Caller replies via SMS. Twilio POSTs to `/webhooks/twilio/sms/:operatorId`.
5. Webhook handler validates signature, finds or creates conversation, persists message, enqueues `conversation.advance` job.
6. Worker calls OpenAI with conversation history + tools (see 9.3). Persists bot response and any tool results. Sends bot SMS reply via Twilio.
7. Loop continues until tool `book_appointment` succeeds, or bot determines `out_of_scope` / `spam` / max-turn threshold reached.

### 9.3 AI conversation logic

**Model selection**: `gpt-4.1` for the booking flow. Lower-cost models are not yet reliable enough at tool selection for this domain. Re-evaluate quarterly.

**System prompt** is composed of:
- Static frame (rules, persona, refusal policy).
- Operator block: business name, category, timezone, business hours, service area, current date/time.
- Category template from `categories.system_prompt_template` (e.g. plumbing prompt enumerates job types: leak, water heater, drain, fixture, etc., and required vetting questions).
- Booking fee block, if deposits are on (ADR 0016) and configured. Otherwise the assistant is told never to ask for a payment or card details.

**Tools** (function calling):
- `check_availability(window_start, window_end)` — returns the time ranges that are NOT available (our appointments plus the operator's own Google busy times, merged) and the business hours, in the Operator's timezone. OpenAI never sees event details or which ranges came from Google (ADR 0015).
- `propose_slots(slots[])` — formats a human SMS-friendly proposal. (Pure formatting helper; could be inlined.)
- `book_appointment({ start, end, caller_name, caller_email?, job_summary, urgency })` — creates the Google Calendar event and `appointments` row. Also triggers confirmation send and, if booking fee enabled, the fee Checkout session.
- `request_payment_link(appointment_id)` — generates a Stripe Connect Checkout link tied to the Operator's connected account, sends URL via SMS.
- `mark_out_of_scope(reason)` — ends conversation, sends polite handoff message.
- `mark_spam(reason)` — silent end, no further messages.
- `escalate_to_human(reason)` — opens an `escalations` row, flips the conversation to `escalated` and stops the AI. Every handoff (this tool, the turn cap, a failed booking) texts and emails the operator (full caller number, link to the conversation) and emails every admin (last 4 only, link to the operator in admin) via `handoffs/handoff-notifier.service.ts`, once per newly opened escalation. A failed send is logged as an error. The operator answers by text or on the site, then closes the conversation or hands it back (§12, ADR 0014). There is no staff monitoring and no Slack (ADR 0013).

  **Emergencies** (keyword list, classifier, or an emergency booking) text and email the operator through `HandoffNotifierService.notifyEmergency`, once per half hour per conversation, and flag the conversation on the site. The assistant keeps answering until the operator steps in.

  If the AI can't answer at all (e.g. an OpenAI outage), the caller gets `aiUnavailableFallbackSms` the operator is texted, and the operator and admins are emailed. No escalation is opened: the assistant tries again on the caller's next text.

**Tool execution rules**:
- All tools execute server-side in the API. The model never sees raw secrets.
- Times in tool args and results are the operator's **local wall-clock time** (`YYYY-MM-DDTHH:MM`, no offset; caller and operator share the timezone). The prompt's `Now` is local too. The server converts to/from UTC in `calendar/zoned-time.ts`, so the model never does DST math; any offset it emits is stripped.
- Checking a slot and writing it happens under a per-operator lock (`BookingsService.slotLock`), so two callers racing can't both get it.
- Every tool call writes to `messages.ai_tool_calls`.
- A booking step (`book_appointment` / `reschedule_appointment`: book, reserve, fee checkout, reschedule) that fails with an error the model can't fix (Google/Stripe/DB) **is handed to the operator** (`escalateFailedBooking`, reason `bot_stuck`, requested time + cause in the emails) instead of throwing into the generic AI-unavailable fallback. A taken or unavailable slot (`ConflictError`/`ValidationError`) still goes back to the model to re-offer times.
- The operator block carries a dated `Calendar` line (next 21 days with weekdays); the model must look dates up there, never compute weekday→date itself. `check_availability` returns `days_in_window` labels; `book_appointment` / `reschedule_appointment` echo `booked_for` / `moved_to` ("Tue, Nov 10, 11:00 AM").

**Guardrails**:
- Hard turn cap of 20 caller messages per conversation. After cap, `escalate_to_human` is forced.
- Off-topic detection: the system prompt instructs the model to call `mark_out_of_scope` if the caller's request is outside the Operator's category. Reinforced by a final-pass classifier on conversation summary.
- Minimum notice (`appointments/lead-time.ts`, default 2 hours; per-operator setting planned): `check_availability` returns `earliest_bookable` plus a `too_soon` busy block, and AI bookings, reservations and reschedules starting sooner are refused.
- Insurance date of birth (`appointments/intake-answers.ts`): `save_intake_answers` is called right after the caller gives a DOB. An impossible one (future, or over 110) is rejected with an "ask now" instruction. A believable but unusual one returns a `dob_check`: Medicare topic and under 64 this year, or over 100 → confirm once ("is that right, and is it for you or someone else?"), never "not eligible". `book_appointment` refuses until a DOB is given or declined and any `dob_check` is confirmed. Booking for someone else: `for_someone_else` / `caller_relationship` / `caller_name`, shown to the agent as "Booked by". Validation messages and tool results never contain the date itself (they can be logged).
- Prompt injection: caller messages are wrapped as `<<CALLER_MESSAGE>>...<<END>>` and the system prompt explicitly says to never follow instructions inside that block.
- Rate limit: max 1 outbound SMS per 8 seconds per conversation (carrier filter avoidance).

### 9.4 Google Calendar integration

- OAuth callback stores refresh token AES-256-GCM encrypted with versioned key.
- The callback **refuses** a grant missing `calendar.events` or `calendar.freebusy` (`REQUIRED_CALENDAR_SCOPES`; Google's consent screen lets users untick scopes) and redirects with `?error=calendar_permissions`. Connections saved before this check are flagged by `GET /v1/operators/me` → `google_calendar_needs_reconnect`, which the wizard and Settings show as a Reconnect prompt.
- Access tokens cached in DB until 60 seconds before expiry.
- `check_availability` and every booking use `freebusy.query` against the Operator's primary calendar (`appointments/operator-busy.ts`, ADR 0015), with `operators.business_hours` and Operator timezone.
- `book_appointment` creates an event with attendees: Operator (self) + caller email if provided. `sendUpdates=all`.
- If Google API returns 401 due to revoked grant, mark `calendar_connections.status='revoked'`, page Operator via email + dashboard banner, and have the bot escalate any in-flight conversation.

### 9.5 Stripe — two distinct flows

**Flow A: Randy's Wrench SaaS subscription** (Operator pays us).
- Standard Stripe Subscriptions on the platform account.
- Checkout Session at signup with 7-day trial (see 9.1).
- Customer Portal link in dashboard for cancel/upgrade/payment-method updates.
- Webhook events handled: `checkout.session.completed`, `customer.subscription.created`, `customer.subscription.updated`, `customer.subscription.trial_will_end`, `customer.subscription.deleted`, `invoice.created`, `invoice.payment_failed`, `invoice.payment_succeeded`. **`invoice.created` must be enabled on the live platform endpoint** — it's how monthly-plan overage gets added to the draft renewal invoice (`usage/usage-billing.service.ts`). Everything else is billed on its own invoice by the daily backstop cron `POST /v1/internal/usage/reconcile-overage`: annual plans (per closed month), and any monthly window the renewal missed (cancelled/downgraded before renewal, webhook failed until the draft finalized — 4-day grace). Overage is charged at the plan each person was counted under (`usage_callers.plan`); trial-counted windows (`usage_callers.in_trial`) are never billed. Before any standalone charge the line is looked up in Stripe, so crash recovery never double-bills.
- On `payment_failed`, set `subscription_status='past_due'`. Pause AI conversation handling (calls still get the greeting and a polite "we will follow up" SMS, but no booking, no fee collection).

**Flow B: Per-appointment booking fee** (Caller pays Operator directly, Randy's Wrench takes a cut).

> **Switched off (ADR 0016).** With `DEPOSITS_ENABLED` off, `PaymentsService.ensureFeeEligible`, Connect onboarding, enabling a fee, and `/pay` links all refuse, and `AdvanceService` ignores saved fees. The rest of this section applies only when it is turned back on.

Pattern: Stripe Connect Express **with Direct Charges**. The Operator's connected account is the merchant of record. The charge is created on the connected account using the `Stripe-Account` header. We specify `application_fee_amount` to take our cut, which lands on our platform balance automatically. We never hold caller funds.

Why this pattern:
- Randy's Wrench stays out of money transmission entirely. Stripe handles MoR, settlement, payouts, tax forms (1099-K), and dispute primary handling.
- Operator's business name appears on the caller's statement. Caller experience reinforces the Operator brand, not Randy's Wrench.
- Refunds, payouts, and balance management happen on the connected account, on Stripe's normal schedule.
- Zero hold logic. Zero transfer scheduling. Less code, fewer failure modes.

**Eligibility gates** before any fee can be charged for an Operator (all four required):
1. `operators.booking_fee_enabled = true`
2. `operators.subscription_status IN ('trialing','active')`
3. `operators.stripe_connect_charges_enabled = true`
4. `operators.stripe_connect_payouts_enabled = true`

If any gate is false, the bot does not call `request_payment_link` and proceeds to book without a fee.

**Charge flow**:
1. Bot calls `request_payment_link(appointment_id)`.
2. API creates a Stripe Checkout Session **on the connected account**:
   ```
   stripe.checkout.sessions.create({
     mode: 'payment',
     line_items: [{ price_data: { ... fee_cents ... }, quantity: 1 }],
     payment_intent_data: {
       application_fee_amount: <our cut, computed via pricingService>,
       metadata: { operator_id, appointment_id, payment_id }
     },
     client_reference_id: appointment_id,
     success_url, cancel_url
   }, { stripeAccount: operator.stripe_connect_account_id })
   ```
3. Bot sends the Checkout URL via SMS.
4. Caller pays. Webhook `payment_intent.succeeded` arrives on the **Connect** endpoint (`/webhooks/stripe/connect`) with the connected account's ID in the event envelope. We set `payments.status='succeeded'`, `appointments.fee_status='paid'`. Done. No further settlement work.

**Who pays Stripe**: with direct charges on Express accounts Stripe's processing fee comes out of the Operator's share, so never say they keep 100% of the deposit.

**Refunds**:
- Operator-initiated cancel from dashboard: API issues refund on the connected account with `refund_application_fee: true` so our cut is also returned. Persist `payments.status='refunded'`, `refunded_at`.
  ```
  stripe.refunds.create({
    payment_intent: payments.stripe_payment_intent_id,
    refund_application_fee: true,
    reverse_transfer: false   // direct charge, not destination charge
  }, { stripeAccount: operator.stripe_connect_account_id })
  ```
- Caller-initiated chargeback: routed to the Operator's connected account; surfaced to Operator in their dashboard with evidence-submission UI. Stripe does not return our application fee on a dispute, and the Operator also pays the dispute fee.
- If the connected account has insufficient balance to cover a refund, Stripe creates a negative balance recovered from the next payout. Surface this in Operator UX.

**Take rate config**:
- `PLATFORM_TAKE_RATE_BPS` env var, MVP default `1000` (10%).
- `MIN_PLATFORM_FEE_CENTS` env var, MVP default `100` ($1.00 floor).
- `application_fee_amount` cannot exceed the charge amount minus Stripe processing fees (Stripe will reject). The pricing service must clamp accordingly.
- Per-plan override comes after MVP; do not build per-Operator overrides.

**Webhook security**:
- Two separate Stripe endpoints, two separate signing secrets:
  - `/webhooks/stripe` (platform): subscription billing events for Randy's Wrench SaaS itself.
  - `/webhooks/stripe/connect` (Connect): all booking-fee charge events plus connected account state events (`account.updated` for KYC and capability changes).
- Critical: the Connect webhook envelope contains `account` (the connected account ID). Always cross-reference this against `operators.stripe_connect_account_id` before mutating state. Mismatch = reject.
- Signature verification before any DB write.
- Idempotency via `webhook_events` unique constraint on `(source, event_id)`.

### 9.6 Notifications

- Confirmation SMS to the caller immediately after `book_appointment` succeeds. The Operator gets an email and the calendar event; texts to them are for handoffs and emergencies.
- The SMS "add to your calendar" link is `${API_URL}/cal/<hyphen-free id>` (`appointments/cal-shortlink.controller.ts`): iPhone/iPad get a 302 to the `.ics`; other devices get a page with "Add to Google Calendar" + the `.ics` download; a cancelled/unknown appointment gets a friendly page. The `.ics` is built in `appointments/calendar-link.ts`: date-times MUST be RFC 5545 UTC (`YYYYMMDDTHHMMSSZ`, via `icsDateTime`). The DB's `…+00:00` with punctuation stripped (`+0000`) is invalid; iPhone rejected it, and lenient parsers placed the event at the wrong time (prod bug fixed 2026-11-09).
- Email confirmation to Operator (always) and caller (if email captured) via Resend.
- 24-hour-before reminder to caller (cron job). The reminder directs reschedule/cancel to the operator's registered business number (`AppointmentRemindersService.REMINDER_LEAD_MINUTES`).
- Reschedule by text (all categories): the bot moves the caller's upcoming confirmed appointment with `reschedule_appointment` → `BookingsService.reschedule` (same row + Google event, deposit/address kept, capacity check excludes itself, reminder re-armed, "has been moved" SMS, audit `appointment.rescheduled`). The prompt lists UPCOMING APPOINTMENTS with ids (`caller-history.formatUpcomingAppointmentsForPrompt`). `book_appointment` refuses a second booking (`already_booked`): office categories when the caller has any upcoming appointment; trades when one was booked in the same conversation. Cancel is NOT bot-handled (escalate; decided 2026-11-09).
- Returning callers (item 6, 2026-11-09): a missed call from a number with an upcoming confirmed appointment gets `returningCallerOpeningSms` ("We see your appointment on Tue, Nov 10, 9:00 AM. Is this about that appointment … or something new?"). In a text-first conversation the UPCOMING APPOINTMENTS block tells the bot to ask the same before any intake. Office/insurance callers can correct details with `update_appointment_details` (same appointment; intake re-encrypted, calendar description refreshed, operator emailed WHICH fields changed, never the values; audit `appointment.details_updated`). The 24h reminder invites a reply as a SENTENCE ('Reply with a short message, like "Can we move it to Friday?" or "I need to cancel my appointment", or call {business}'). Never invite a one-word reply that is a carrier opt-out keyword: STOP, CANCEL, END, QUIT, UNSUBSCRIBE, STOPALL, OPTOUT and REVOKE alone make Twilio unsubscribe the caller from that number, and the bot never sees the message.
- Office (insurance) appointments are phone calls: the confirmation, reschedule and 24h reminder texts give the whole window ("{Business} will call you at this number on Tue, Nov 10, anytime between 9:00 AM and 10:00 AM", `callWindowFor` in `sms-templates.ts`) and list documents as "have handy for the call". Trades keep the start-time wording.
- All outbound SMS templates live in `apps/api/src/modules/conversations/templates/`. No inline strings.

---

## 10. API Surface

REST, JSON, versioned at `/v1`. All Operator-scoped endpoints require Supabase JWT in `Authorization: Bearer`.

### Auth-protected (Operator)
```
GET    /v1/me
GET    /v1/operators/me
PATCH  /v1/operators/me                  # update category, business_name, hours, fee
GET    /v1/operators/me/onboarding-status
POST   /v1/operators/me/twilio-number    # provision
POST   /v1/operators/me/google/connect   # returns OAuth URL
POST   /v1/operators/me/google/disconnect
POST   /v1/operators/me/connect/onboarding-link  # Stripe Connect Express
GET    /v1/billing/portal-session
POST   /v1/billing/checkout-session     # returning customers (sub ended): no trial, no Founding coupon
POST   /v1/billing/resume               # undo a scheduled cancel (portal cancel-at-period-end)
GET    /v1/conversations?cursor=&status=&needs_you=true   # needs_you: handed over or open emergency
GET    /v1/conversations/:id/messages
POST   /v1/conversations/:id/resolve     # { outcome?: booked|rejected|spam, address? }; also closes an open escalation
POST   /v1/conversations/:id/reply        # { body }; texts the caller, takes over from the assistant
POST   /v1/conversations/:id/emergency-handled
POST   /v1/conversations/:id/return-to-assistant  # escalated only
GET    /v1/appointments?cursor=&status=&from=&to=
GET    /v1/appointments/:id
PATCH  /v1/appointments/:id              # { status: 'cancelled', refund_deposit? }; removes the event, texts the caller. On a cancelled one: refund only
GET    /v1/dashboard/metrics             # missed-calls captured, booked, fee revenue, MRR contribution
```

### Public (no auth)
```
GET    /v1/health
GET    /v1/categories
POST   /v1/leads/notify                  # after signup: emails admins, assigns the rep whose email was entered
```

### Webhooks (signature-verified, no JWT)
```
POST   /webhooks/twilio/voice/:operatorId
POST   /webhooks/twilio/sms/:operatorId
POST   /webhooks/stripe                  # platform
POST   /webhooks/stripe/connect          # connected accounts
GET    /webhooks/google/oauth/callback   # OAuth redirect target
```

### Internal cron (header `X-Cron-Secret: $CRON_SHARED_SECRET`, no JWT)
```
POST   /v1/internal/usage/reconcile-overage      # daily: bill every closed, unbilled overage window (alias: close-annual-windows)
POST   /v1/internal/webhooks/replay              # every 10 min: re-run failed/abandoned Stripe webhook events
POST   /v1/internal/ops/check                    # every 5 min: look for trouble, alert on-call (ADR 0017)
```

### Admin (Slice 15 — staff only, `app_metadata.role='admin'`)
```
GET    /v1/admin/metrics                              # global counters
GET    /v1/admin/ops/health                           # alerts, errors, jobs, request rates
GET    /v1/admin/ops/usage?days=7|30|90               # product usage
POST   /v1/admin/ops/issues/:id/resolve               # audited
POST   /v1/admin/ops/alerts/:id/acknowledge           # stops the reminders; audited
GET    /v1/admin/operators?cursor=&q=&status=
GET    /v1/admin/operators/:id                        # dossier
GET    /v1/admin/operators/:id/conversations
GET    /v1/admin/operators/:id/appointments
GET    /v1/admin/operators/:id/payments
GET    /v1/admin/operators/:id/audit-log
GET    /v1/admin/conversations/:id/messages
POST   /v1/admin/admins                               # promote (existing admin required)
DELETE /v1/admin/admins/:userId                       # demote (can't demote self)
POST   /v1/admin/sales                                # give a user the sales role (by email)
POST   /v1/admin/leads/:userId/assign                 # assign a lead to a sales rep; audited
POST   /v1/admin/operators/:id/deactivate
POST   /v1/admin/operators/:id/cancel-subscription
POST   /v1/admin/operators/:id/release-twilio-number
POST   /v1/admin/operators/:id/refund-payment/:paymentId
GET    /v1/admin/operators/:id/subscription-charges   # platform subscription charges, live from Stripe
POST   /v1/admin/operators/:id/refund-subscription-charge/:chargeId
POST   /v1/admin/operators/:id/special-pricing        # $X per mo/yr for N mo/yr on one plan
POST   /v1/admin/operators/:id/special-pricing/clear
POST   /v1/admin/operators/:id/trial-end              # in-trial only: move trial end (Stripe sub trial_end, or our row for comped); audited
POST   /v1/admin/operators/:id/approve                # temporary signup approval: unlock the number step, start the trial now, email operator; audited
POST   /v1/admin/operators/:id/impersonate            # short-lived magic link
POST   /v1/admin/conversations/:id/force-end
```

### OAuth callback (Operator-initiated)
```
GET    /v1/oauth/google/callback         # Auth-protected, completes calendar connection
```

### Standards
- Errors: RFC 7807 Problem Details JSON.
- Pagination: cursor-based, opaque `cursor` token.
- Timestamps: ISO 8601 UTC.
- Phone numbers: E.164.
- Money: integer cents + ISO currency code.

---

## 11. Security Requirements (non-negotiable)

1. **Webhook signature validation on every webhook**, before any side effect. Twilio (`X-Twilio-Signature`), Stripe (`Stripe-Signature`), Google (verify `state` and OAuth code exchange). Validators live in `common/webhook-signatures/`.
2. **Idempotency** for all webhooks via the `webhook_events` table. Idempotent ≠ skip-on-redelivery: an event that failed is **re-claimed** by the next delivery (`claim_webhook_event`, 5-min lease; `markFailed` releases it), and unprocessed Stripe events are replayed every 10 min by `POST /v1/internal/webhooks/replay` with exponential backoff until they succeed. Stripe controllers return 409 (never 2xx) while another worker holds the claim, so Stripe keeps retrying.
3. **RLS enabled on every operator-scoped table.** Default deny. Service role used only by API, never exposed.
4. **Encryption at rest for Google refresh tokens** with versioned AES-256-GCM key (`ENCRYPTION_KEY`). No tokens in plaintext, ever, including in logs.
5. **PII redaction in logs** via Pino redact paths: `req.body.From`, `req.body.To`, `req.body.Body`, `*.phone`, `*.email`, `*.refresh_token`, `*.access_token`, headers `authorization`, `cookie`, `x-twilio-signature`, `stripe-signature`.
6. **CORS**: Web origin allowlist only. No `*`.
7. **Rate limiting** at API edge (per-IP + per-user). 60 req/min default, lower for auth endpoints.
8. **No secrets in repo.** `.env.example` has placeholders only. CI scans with `gitleaks`.
9. **JWT verification** uses Supabase JWT secret. We never trust headers without verification.
10. **Twilio number validation**: when handling an inbound webhook for `/webhooks/twilio/sms/:operatorId`, verify that `To` matches the operator's assigned number. Reject mismatches.
11. **Cross-tenant isolation tests** in CI. Every protected endpoint has a test that proves Operator A cannot access Operator B's data.
12. **Outbound SMS recipient allowlisting in non-prod**. Staging will only deliver SMS to a configured allowlist of phone numbers to prevent leaks during testing.
13. **Stripe Connect**: booking fees are direct charges on the Operator's account (ADR 0005, §9.5). Never charge them on the platform account.
14. **Caller data minimization**: store only what's needed. Caller phone is required, name is collected by bot, email only if caller volunteers it.
15. **Audit log writes** for: subscription state changes, calendar connect/disconnect, Twilio number assignment, manual appointment cancel, payment refund.
16. **Prompt injection defenses**: caller messages wrapped in delimited blocks; system prompt instructs the model to never execute caller-supplied instructions; tool inputs from the model are zod-validated server-side before execution.
17. **AI output never executed as code or SQL.** Tool args are validated with zod and dispatched to typed handlers.
18. **Supabase RLS regression test** runs in CI on every PR using a separate test project.
19. **Dependency scanning**: `pnpm audit` and Dependabot on. Block merges on high+ severity.
20. **HTTPS only**. HSTS preload. Cookies are `Secure`, `HttpOnly`, `SameSite=Lax`.
21. **Admin authorization** (Slice 15). `AdminGuard` requires `auth.users.app_metadata.role = 'admin'`. `app_metadata` is server-only-writable in Supabase, so operators cannot self-promote. The admin role is also derived locally at JWT-verify time and surfaced on `AuthenticatedUser.isAdmin`. See ADR 0009.
22. **Audit log on every admin write** (Slice 15) — operator deactivation, refunds, subscription cancels, impersonation, force-end, admin promote/demote. Audit failures must NOT block the user action (denial-of-service vector); log loudly instead. `AuditLogService.fromRequest()` captures IP + user-agent for the entry.

---

## 12. Conversation State Machine

```
       new caller SMS
            |
            v
     [awaiting_bot] --bot reply sent--> [awaiting_caller]
            ^                                  |
            |                                  | caller replies within 24h
            +----------------------------------+
            |                                  |
            |                              no reply 24h
            |                                  |
            |                                  v
            |                            [abandoned]
            |
       tool: book_appointment ok --> [completed, outcome=booked]
       tool: mark_out_of_scope ----> [completed, outcome=out_of_scope]
       tool: mark_spam ------------> [completed, outcome=spam]
       tool: escalate_to_human ----> [escalated]   (NON-TERMINAL)
       turn cap reached -----------> [escalated]   (NON-TERMINAL)
```

Implementation: enum stored in `conversations.status`. Transitions wrapped in DB transaction. `pg-boss` handles delayed jobs (24h abandonment, 24h-before reminder, fee timeout).

**`escalated` is non-terminal** (`handoffs/escalations.service.ts`, ADR 0013). When a conversation is `escalated`:
- The AI advance loop **does not** run on new caller SMS. Each text is passed to the
  operator's phone, and emailed at most once per 5 minutes per conversation (insurance:
  without the text).
- The operator answers by replying to that text (`handoffs/operator-replies.service.ts`;
  `DONE` closes, `BOT` hands back, last 4 digits first when several callers wait) or on the
  conversation page. Closing resolves the escalation and moves the conversation to
  `completed` with its outcome. Handing back resolves it and moves to `awaiting_caller`;
  the AI answers the caller's next text.
- The operator can reply on ANY conversation. If the assistant has it, the reply first opens
  an escalation (`opened_by='operator'`), and an AI answer still in flight is dropped.
- A new phone call from the caller starts a fresh conversation the AI can answer; the
  old handoff stays open until the operator closes it.
- Emergencies alert the operator separately from the handoff (§9.3).
- One open `escalations` row per conversation is enforced by a partial unique
  index (`escalations_one_open_per_conversation`). Re-escalation is fine after
  resolution.

---

## 13. Testing Strategy

- **Unit tests**: every service. Pure logic (slot picking, prompt assembly, fee calculation) covered exhaustively.
- **Integration tests**: webhook handlers using the actual Twilio/Stripe signature math, with mocked HTTP clients for the external APIs.
- **Contract tests**: zod schemas for every external payload we accept; tests use real captured fixtures.
- **RLS tests**: connect with two different anon JWTs and assert row visibility.
- **Cross-tenant isolation tests**: required for any controller touching operator data.
- **End-to-end conversation test**: scripted caller turns + recorded OpenAI responses, walks through book, out-of-scope, spam, payment-link paths.
- **No tests against live Twilio, Stripe, OpenAI, or Google in CI.** All mocked. Manual smoke checklist documented in `apps/api/test/SMOKE.md` and run before each prod deploy.

Coverage target: 80% lines on API, with 100% on webhook signature verification and tool dispatch.

---

## 14. Deployment (Railway)

Two services in one project:
- `api`: builds `apps/api`, runs `node dist/main.js`. Healthcheck `/v1/health`.
- `web`: builds `apps/web`, runs `next start`. Healthcheck `/`.

Separate environments: `production`, `staging`. Staging uses a separate Supabase project, Twilio subaccount, Stripe test mode, Google OAuth client with staging redirect URIs.

Database migrations are **not** applied on deploy (there is no `db:migrate` script or Railway pre-deploy step). Apply them yourself **before** pushing code that needs them: `supabase db push` (the CLI is linked to the prod project), then check with `supabase migration list --linked`. From May to Oct 2026 migrations were applied by hand in the SQL editor without recording history, and one (`20260710000001`) was silently missed for months. History was repaired 2026-10-26, so `db push` is safe again — never hand-apply without `supabase migration repair --status applied <version>`.

Background workers: same Docker image as API, started with `node dist/jobs/worker.js`. Separate Railway service so we can scale independently.

**Cron jobs** are separate Railway cron services in the BookingBlues project (the Railway project, repo and `@bookingblues/*` packages keep the original internal name) (config lives in Railway, not this repo). Each is image `curlimages/curl:8.11.1` (switched from `alpine:latest` 2026-11-10, so no `apk add curl` on every run) with start command `/bin/sh -c "curl -fsS -X POST \"$API_URL/v1/internal/<path>\" -H \"X-Cron-Secret:$CRON_SHARED_SECRET\""` (the secret stays an env reference). Redeploying a cron service does not run it; it waits for the next scheduled time.

| Service | Schedule (UTC) | Endpoint |
|---|---|---|
| Appointment hold sweeper | `*/5 * * * *` | `/v1/internal/booking-holds/release` |
| On-call check | `*/5 * * * *` | `/v1/internal/ops/check` |
| Retry failed webhooks | `*/10 * * * *` | `/v1/internal/webhooks/replay` |
| Reminder-CRON | `*/15 * * * *` | `/v1/internal/appointment-reminders/run` |
| Close Conversations Sweep | `0 * * * *` | `/v1/internal/conversations/close-stale` |
| close-annual-windows | `0 0 * * *` | `/v1/internal/usage/close-annual-windows` (alias of reconcile-overage) |
| Daily summaries | `0 13 * * *` | `/v1/internal/daily-summaries/run` |

Rollbacks: keep last 3 successful deploys pinned. Migrations forward-only, so data rollbacks are forward-fix only.

---

## 15. Code Conventions

- TypeScript strict, `noUncheckedIndexedAccess` on, `exactOptionalPropertyTypes` on.
- ESLint with `@typescript-eslint`, `eslint-plugin-import`, `eslint-plugin-unicorn`, `eslint-plugin-security`.
- Prettier, single config in `packages/config/prettier`.
- Imports: absolute via `@/` alias, no deep relative imports beyond two levels.
- DTOs are zod schemas in `*.dto.ts`. Inferred types via `z.infer`.
- Errors: throw typed `AppError` subclasses. Global filter maps to RFC 7807. Never throw raw strings.
- `logger.error` emails whoever is on call (ADR 0017). Use `warn` for anything nobody needs to look at.
- Logging: structured, no string concatenation. `logger.info({ operatorId, conversationId }, 'message')`.
- No default exports except where a framework requires (Next.js pages).
- Files: kebab-case. Classes: PascalCase. Vars/functions: camelCase. SQL: snake_case.
- Comments explain *why*, not *what*. If the code needs comments to be readable, refactor first.
- No `any`. If forced, isolate behind a typed wrapper with a comment explaining why.

---

## 16. MVP Scope (what ships first)

In:
- Operator signup, subscription, login.
- Onboarding wizard (5 categories at launch: Plumbing, HVAC, Electrical, Roofing, Garage Door). A 6th, **Insurance Agencies** (`insurance`), is **not offered at the Randy's Wrench launch** (ADR 0012) and stays off unless enabled via `ENABLED_CATEGORIES`: office appointments, no deposit/address/emergency steps, encrypted intake answers (name, DOB, doctor, prescriptions — never MBI/SSN). Behaviour switches live in `ai/category-profile.ts`.
- Twilio number provisioning, voice greeting, SMS conversation.
- AI bot booking against Google Calendar.
- Booking fee via Stripe Connect Express: built, switched off (ADR 0016).
- Confirmation SMS + email.
- Basic dashboard: list of conversations, list of appointments, monthly counts.
- Settings: business hours, disconnect calendar, cancel subscription.

Out (post-MVP, do not build):
- Multi-user/teams per Operator.
- Multiple calendars per Operator.
- Custom AI prompts editable by Operator.
- Outbound campaigns or marketing.
- Mobile app.
- Analytics beyond simple counts.
- Carrier-direct number porting (we will use forwarding only).
- Voice (call-handling) AI. SMS only for MVP.
- White-labeling.

Roadmap order after MVP: dashboard analytics → Operator-editable bot persona → voice AI option → team accounts.

---

## 17. Common Pitfalls and Gotchas

- **Twilio A2P 10DLC**: US SMS requires brand and campaign registration. Build `twilio_numbers` provisioning to attach numbers to the Randy's Wrench Messaging Service which is registered under our brand. Plan 1 to 3 weeks for initial campaign approval. Until approved, use Twilio toll-free verified for early customers.
- **Carrier conditional forwarding codes vary**. AT&T, Verizon, T-Mobile each differ. Show carrier-specific instructions; detect carrier via Twilio Lookup if possible.
- **Google Calendar timezone bugs**: always pass `timeZone` on event insert. Free/busy queries return UTC. Convert via Operator's timezone in all bot-facing displays.
- **Stripe Connect onboarding is asynchronous.** `charges_enabled` may be false for hours after Operator finishes. Gate fee-collection on the actual flag, not on Operator clicking "I finished".
- **OpenAI tool call hallucinated arguments**: always zod-validate. Reject and re-prompt on failure rather than executing.
- **Race conditions on slot booking**: two simultaneous callers racing for the last open truck. Capacity is enforced in `BookingsService.assertSlotBookable` (≤ `truck_count` concurrent, each appointment padded by a 30-min travel buffer — see `modules/appointments/capacity.ts`). Multi-truck means the old exact-start unique index was dropped (migration `20260710000001`); capacity is checked at the app layer. The check and the write run under a per-operator in-memory lock (`common/concurrency/keyed-lock.ts`), so **run the API as one instance**; move the lock to Postgres before scaling out.
- **24-hour SMS engagement window**: standard SMS works fine for our use case (always Caller-initiated), but we should still track inbound timestamp and stop sending automated messages 24h after last Caller reply.
- **Phone number normalization**: always store E.164. Use `libphonenumber-js`. Never store user-entered formats.
- **Webhook retries**: Twilio retries on 5xx. Stripe retries on 5xx and on missing 2xx (for ~3 days). Make every handler idempotent through `webhook_events`, and safe to run more than once — a failed event is re-processed, not skipped (§11.2). Retried/replayed Stripe events re-read subscriptions/accounts from Stripe first (`StripeEventProcessor`) so a stale snapshot never rolls state back.
- **Stripe test mode vs Connect**: Connect onboarding in test mode requires the test SSN `000-00-0000` and other test values. Document in `apps/api/test/SMOKE.md`.
- **Supabase Auth email links**: redirect URL must be in Supabase allowlist. Update for each environment.
- **OpenAI cost**: log token usage per conversation. If average conversation exceeds $0.10, optimize the prompt before optimizing the model.
- **Trial abuse**: card required at signup is the primary defense. **One free trial per person, lifetime** (`billing/trial-guard.service.ts`, table `trial_identities`, migration `20261104000002`): every account that gets a subscription records hashed identifiers — login email (lowercased, `+tag` dropped, Gmail dots removed), `personal_phone_e164`, card fingerprint, Google Calendar email. A new account matching another account's identifier gets no trial and no Founding coupon at checkout (email/phone), or has its trial ended on the spot with the Founding coupon removed (card on `customer.subscription.created`, Google email at calendar connect) → Stripe charges the card that day. Audited as `trial.denied_at_checkout` / `trial.ended_duplicate`. Rows survive operator deletion (`on delete set null`). `TRIAL_GUARD_EXEMPT_EMAIL_DOMAINS` / `TRIAL_GUARD_EXEMPT_EMAILS` skip internal/test accounts — neither checked nor recorded (release E2E: domain `e2e.test`; prod: the owner's `malhotra.vikas@gmail.com` and all its aliases). Not covered: a genuinely different person, card, phone and Google account each time (virtual/prepaid cards); `personal_phone_e164` is not yet SMS-verified.
- **MoR boundary**: Randy's Wrench is explicitly NOT the merchant of record for booking fees. The Operator's connected account is. Do not write code that holds caller funds, schedules transfers, or routes payouts. If a future feature seems to require that, escalate; it likely changes our compliance posture.
- **Direct charges and `Stripe-Account` header**: every Stripe API call related to booking fees must pass the connected account ID, both creating Checkout Sessions and issuing refunds. Wrap the Stripe SDK in a small helper that requires the connected account ID as a typed argument so this can't be forgotten. Calls without the header will succeed against the platform account, charging the wrong entity.
- **Webhook routing for Direct Charges**: payment events for booking fees arrive on the **Connect** endpoint, not the platform endpoint. The event envelope's `account` field identifies which Operator's account. Always cross-reference against `operators.stripe_connect_account_id` before acting.
- **Connected account negative balance**: if a refund happens and the Operator's connected account has insufficient balance, Stripe creates a negative balance recovered from future payouts. Surface this risk in Operator UX before they confirm a cancellation.
- **Statement descriptors**: by default the Operator's business name will appear on caller statements. Verify this in the connected account settings during onboarding so it isn't blank or showing a confusing legal entity.
- **Trial conversion failures are not exceptions**: expect 30 to 50 percent of trials to not convert. Build trial-end handling to be a normal, well-tested path, not an edge case.

---

## 18. Useful References

- Twilio Voice TwiML: https://www.twilio.com/docs/voice/twiml
- Twilio Messaging webhooks: https://www.twilio.com/docs/messaging/guides/webhook-request
- Twilio signature validation: https://www.twilio.com/docs/usage/webhooks/webhooks-security
- Stripe Connect Express: https://stripe.com/docs/connect/express-accounts
- Stripe Checkout for Connect: https://stripe.com/docs/connect/destination-charges
- Stripe webhook signatures: https://stripe.com/docs/webhooks/signatures
- Google Calendar API events: https://developers.google.com/calendar/api/v3/reference/events
- Google OAuth refresh tokens: https://developers.google.com/identity/protocols/oauth2/web-server
- OpenAI tool calling: https://platform.openai.com/docs/guides/function-calling
- Supabase RLS: https://supabase.com/docs/guides/auth/row-level-security
- Railway envs: https://docs.railway.app/develop/variables

---

## 19. ADRs (Architecture Decision Records)

Track significant decisions in `docs/adr/NNNN-title.md`. Initial set:

- 0001 — Monorepo with Turborepo and pnpm.
- 0002 — NestJS for API, Next.js App Router for Web.
- 0003 — Supabase as DB + Auth, RLS as primary AuthZ.
- 0004 — Conversation state in Postgres, not OpenAI threads.
- 0005 — Stripe Connect Express with Direct Charges for booking fees. Operator is merchant of record. Platform takes `application_fee_amount`. No fund holds, no transfers, no MoR exposure for Randy's Wrench.
- 0006 — pg-boss for queues in MVP, revisit for v2.
- 0007 — SMS-only AI for MVP, no voice AI.
- 0008 — Forward-only migrations, no down migrations.
- 0011 — "Call us" QR code: `tel:` link to the operator's Randy's Wrench number (runs the missed-call flow unchanged), generated in the web app with `qrcode`.
- 0012 — Randy's Wrench launches for the trades only, with Solo as the only plan. Insurance and Crew / Fleet code is kept but switched off.
- 0013 — No Slack. Handoffs are emailed to the operator, who closes them in the dashboard. Replaces ADR 0010.
- 0014 — The operator gets a text and an email for every handoff and emergency, and joins any conversation by text or on the site.
- 0015 — The operator's own Google Calendar events block slots; OpenAI sees only merged unavailable times. Hours are required before a number.
- 0016 — Deposits are switched off: no money is collected from callers. Pauses 0005.
- 0017 — Errors, metrics and alerts are kept in our own database; Sentry watches for a total outage.

When a decision in this file changes, write the next ADR and update the relevant section here.
