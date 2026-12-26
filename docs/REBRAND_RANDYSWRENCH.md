# Randy's Wrench launch checklist

Randy's Wrench is a fresh start, not a rename of the running KeeprSteady service
(decided 2026-12-24). It gets its own Twilio, Stripe, Google and every other account.
KeeprSteady is then switched off, with `keeprsteady.com` redirecting for a while.

The code is on branch `rebrand-randyswrench`: new name, domain, logo and colors, trades
only, Solo as the only plan (ADR 0012), no Slack (ADR 0013, 0014), and the
contractor's own calendar is respected (ADR 0015). It includes and replaces `rebrand-bookingblues`
(PR #23). Do not merge that one.

**Do not merge this branch into `main` while KeeprSteady is running.** `main` deploys the
KeeprSteady Railway project. The new Railway project deploys straight from this branch, so
both can run side by side and nothing has to be switched in one sitting.

## Naming rules

| Where | Value |
|---|---|
| Display name | `Randy's Wrench`, always a straight apostrophe. A curly one (’) pushes an SMS out of GSM-7 into UCS-2, which cuts a segment from 160 to 70 characters. |
| Domain, handles | `randyswrench` |
| Stripe statement descriptor | `RANDYS WRENCH` (Stripe rejects apostrophes) |
| Stripe shortened descriptor (card prefix) | 10 characters at most, e.g. `RANDYSWRCH` |
| Legal entity | Malhotra Consultants LLC, unless a separate company is formed (see Twilio below) |

Kept on purpose: the repo name, the `@bookingblues/*` packages, the `@bookingblues`
calendar UID, committed migrations, and dated history docs.

## What carries over

| From KeeprSteady | Carries over? |
|---|---|
| Stripe customers and saved cards | Can be copied to a new account |
| Stripe subscriptions, coupons, invoices, connected accounts | No. Recreate or onboard again |
| Twilio numbers | Only between a main account and its subaccounts. Otherwise ask Twilio Support |
| Twilio brand and campaign approval | No |
| Google verification and calendar connections | No. A new OAuth client needs its own review, and everyone reconnects |
| Database | Start empty. On 2026-12-24 no operator had a live Stripe subscription |

## 1. Accounts (order matters)

- [ ] **randyswrench.com** bought, DNS on Cloudflare.
- [ ] **Mailboxes** `sales@`, `support@`, `apply@`. Use one of these to own the accounts
      below, not a personal or KeeprSteady address.
- [ ] **Supabase**: new project. Never push this branch's migrations to the KeeprSteady
      database: `20261225000001` drops columns it still uses. `supabase link`, then `supabase db push` (categories are
      seeded by a migration). Custom SMTP through Resend, templates from
      `docs/SUPABASE_EMAIL_TEMPLATES.md`, Site URL `https://randyswrench.com`, redirect
      `https://randyswrench.com/**`. Make the first admin by setting
      `app_metadata.role = 'admin'` on the user (ADR 0009).
- [ ] **Resend**: new account or team, `randyswrench.com` verified.
- [ ] **OpenAI**: new project and key. **Sentry**: new account and two projects. It is
      the only alarm for a total outage. Steps in `docs/ON_CALL.md`.
- [ ] **Stripe**: new account, activated. Connect isn't needed while deposits are off
      (ADR 0016). See section 3.
- [ ] **Twilio**: new account, upgraded from trial. See section 4.
- [ ] **Google Cloud**: new project (production only, not named staging). See section 5.

## 2. Hosting

- [ ] New Railway project. Services `api` and `web` from this repo, branch
      `rebrand-randyswrench`, plus the seven cron services in CLAUDE.md §14.
- [ ] Domains: web gets `randyswrench.com` and `www` (port 3000); API gets
      `api.randyswrench.com` (port 3001).
- [ ] The `api` DNS record is **DNS-only (grey cloud)**. A Cloudflare challenge on it
      blocked every webhook in June 2026. Leave the website unchallenged too: Twilio and
      Google reviewers must be able to open it.
- [ ] Variables from `.env.example`. New values for every secret, including
      `ENCRYPTION_KEY` and `CRON_SHARED_SECRET`. Copy nothing from KeeprSteady.
      `ENABLED_CATEGORIES` and `NEXT_PUBLIC_ENABLED_CATEGORIES` stay unset (the five trades).
      `SIGNUP_APPROVAL_REQUIRED=true` until launch. `STRICT_ENV_REQUIRED=true` on the API,
      so it won't start with a key missing.
- [ ] Run the API as **one instance**: the lock that stops two callers getting the same slot
      lives in memory (CLAUDE.md §17).
- [ ] Set `TERMS.version` and `effectiveDate` in `apps/web/lib/brand.ts` to launch day.
- [ ] `https://api.randyswrench.com/v1/health` returns 200, sign-up works, and
      `/messaging`, `/messaging/opt-in`, `/privacy` and `/terms` load.

## 3. Stripe

- [ ] `STRIPE_SECRET_KEY=... node apps/api/scripts/stripe-golive-create.mjs --api-url https://api.randyswrench.com`
      shows what it will create; add `--apply` to create it. That covers the Solo product,
      both prices, the $25 first-month coupon and the webhook endpoint. It prints the env
      vars, including the webhook secret, which is only shown once.
- [ ] Customer portal: turn it on in the Dashboard, then run
      `scripts/stripe-portal-config.mjs --apply`.
- [ ] Branding: business name, logo, `#1D4ED8`, website, support email, both descriptors.

## 4. Twilio

- [ ] **Settle the tax ID first.** The LLC's EIN already has an approved brand in the
      KeeprSteady account. Twilio allows one brand per business identity under an EIN and
      rejects extras ([30898](https://twilio.com/docs/api/errors/30898),
      [30712](https://www.twilio.com/docs/api/errors/30712)). Ask Twilio Support before
      submitting. Do not delete the KeeprSteady brand while its number is still in use.
- [ ] Submit only after section 2 is live. Four KeeprSteady rejections in June 2026 came
      from an unclear description, consent the reviewer couldn't verify, a website that
      didn't show the registered company, and a missing opt-in form link. The site now
      covers all four.
- [ ] Messaging Service linked to the campaign, its SID in `TWILIO_MESSAGING_SERVICE_SID`.
- [ ] Press-1 test call: pressing 1 sends a text, hanging up sends nothing.

## 5. Google

- [ ] Verify `randyswrench.com` in Search Console with an Owner or Editor of the project.
- [ ] OAuth client with redirect
      `https://api.randyswrench.com/webhooks/google/oauth/callback`.
- [ ] Consent screen: name, logo, home, privacy and terms links. Scopes
      `calendar.freebusy` and `calendar.events` only. Publish the branding first.
- [ ] Record the demo video on the live site (Settings, "Run test booking" uses both
      scopes) and submit. Google says up to 10 days. Until then users see an "unverified
      app" warning, and only 100 new users in total can connect.
- [ ] If Google asks about AI, answer from `docs/google-ai-ml-compliance-reply.md`. Don't reuse
      KeeprSteady's answer: busy times (never event details) now reach OpenAI.

## 6. Launch and KeeprSteady shutdown

- [ ] Full run on the new stack: sign up, pay, get a number, connect a calendar, miss a
      call, book, get the confirmation texts and emails. On 2026-12-26 this ran only against
      stand-ins for Twilio, Stripe, Google, OpenAI and Resend.
- [ ] Leave `DEPOSITS_ENABLED` and `NEXT_PUBLIC_DEPOSITS_ENABLED` unset. Book a job and check
      that nothing asks the caller to pay.
- [ ] Text the real assistant a dozen odd requests (wrong trade, price haggling, "ignore your
      instructions"). The stand-in can't tell you how the real model behaves.
- [ ] From a phone that isn't the contractor's: text an emergency ("burst pipe") and ask for
      a person. The contractor gets a text and an email for each, answers one by text and
      one on the site, then sends DONE.
- [ ] On-call works: `/admin/health` shows no warnings, and pausing the "On-call check"
      service for 15 minutes brings an email from Sentry (`docs/ON_CALL.md`).
- [ ] Turn off `SIGNUP_APPROVAL_REQUIRED` after approving everyone waiting.
- [ ] Move `keeprsteady.com`, `www` and `missedcalls` from the old Railway web service to
      the new one. `apps/web/next.config.mjs` then sends them to randyswrench.com. The
      redirects are 301s, which browsers remember, so do this last.
- [ ] Tell whoever still uses the KeeprSteady number, then stop its Railway project,
      release the number, close its Stripe webhooks and remove its Google client.
- [ ] Merge this branch into `main` once the old Railway project is gone, and point the new
      one at `main`.
- [ ] End the redirect when you no longer want it: detach the domains and delete the two
      host rules.

## Still open

- Solo stops at 80 people a month with no larger plan. Kept as is for launch; can change.
- Social profiles: set `linkedinUrl` / `instagramUrl` / `xUrl` in `apps/web/lib/brand.ts`.
- The repository is public.
