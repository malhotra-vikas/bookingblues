# KeeprSteady → BookingBlues cutover (Dec 2026)

The code on branch `rebrand-bookingblues` renames everything user-facing to
BookingBlues, moves every hostname and mailbox to `bookingblues.com`, swaps the
purple palette for blue, ships the new "BB calendar" logo, and 301-redirects
`keeprsteady.com`, `www.keeprsteady.com` and `missedcalls.keeprsteady.com` to the
new domain (`apps/web/next.config.mjs`).

**Do not merge before step 2.** Merging deploys prod. The redirect sends every
visitor to `bookingblues.com`, and the API's CORS allows only `APP_URL`, so the
domain and the env vars have to be live at the same moment as the code.

`api.keeprsteady.com` is served by the API service, not the web app, so it is NOT
redirected. Twilio, Stripe and Google keep calling it until step 3 moves them.

## 1. Prep (additive, safe to do any time)

- [ ] **DNS for bookingblues.com** (Cloudflare, like keeprsteady.com). Records for
      `@`, `www`, `api` and optionally `missedcalls`, pointed at the targets Railway
      shows in step "Railway domains". `api` must be **DNS-only (grey cloud)**:
      a Cloudflare challenge on the API blocked every webhook in June 2026. Leave the
      web root un-challenged too (Google's verification crawler needs it).
- [ ] **Railway domains.** `@bookingblues/web`: add `bookingblues.com` and
      `www.bookingblues.com` (port 3000). `@bookingblues/api`: add
      `api.bookingblues.com` (port 3001). Keep the keeprsteady.com domains attached.
- [ ] **Mailboxes**: `sales@`, `support@`, `apply@` at bookingblues.com exist and
      reach someone (they are printed on the site and used as SMS HELP contact).
- [ ] **Resend**: add + verify `bookingblues.com` (SPF/DKIM/return-path records).
- [ ] **Supabase Auth**: Site URL → `https://bookingblues.com`; add
      `https://bookingblues.com/**` to Redirect URLs (keep the keeprsteady entries
      until after cutover). Email templates: replace "KeeprSteady" with
      "BookingBlues" (see `docs/SUPABASE_EMAIL_TEMPLATES.md`).
- [ ] **Google Cloud OAuth client**: add redirect URI
      `https://api.bookingblues.com/webhooks/google/oauth/callback` (keep the old one).
      Consent screen: authorized domain `bookingblues.com`, app name, logo, home /
      privacy / terms links. Changing name or logo sends the brand back to Google for
      review (days); the sensitive-scope approval itself carries over.
- [ ] **Stripe (live)**: business name, website, support email, statement descriptor
      `KEEPRSTEADY` → `BOOKINGBLUES`, Customer Portal + Checkout branding (logo,
      colour `#1D4ED8`), product names. Webhooks: edit both endpoints' URLs to
      `api.bookingblues.com` in step 3 (editing keeps the signing secret).

## 2. Cutover (do together, in one sitting)

- [ ] Railway `@bookingblues/api` vars: `APP_URL=https://bookingblues.com`,
      `API_URL=https://api.bookingblues.com`,
      `GOOGLE_OAUTH_REDIRECT_URI=https://api.bookingblues.com/webhooks/google/oauth/callback`,
      `EMAIL_FROM` → a `@bookingblues.com` sender, `CAREERS_INBOX_EMAIL`,
      `SURVEY_INBOX_EMAIL` (if set to keeprsteady addresses).
- [ ] Railway `@bookingblues/web` vars: `NEXT_PUBLIC_APP_URL`, `NEXT_PUBLIC_API_URL`,
      and `NEXT_PUBLIC_DEMO_BOOKING_URL` / `NEXT_PUBLIC_CAREERS_BOOKING_URL` /
      `NEXT_PUBLIC_SETUP_CALL_BOOKING_URL` if they still point at the old Cal.com links
      (unset = the new defaults in `lib/brand.ts`).
- [ ] Merge `rebrand-bookingblues` → `main`.
- [ ] Smoke: `curl -sI https://keeprsteady.com/pricing` → 301 to bookingblues.com;
      `curl -s https://api.bookingblues.com/v1/health` → JSON 200; sign in, open the
      dashboard, connect Google Calendar on a test operator, receive a Supabase and a
      Resend email.

## 3. Move integrations off api.keeprsteady.com

- [ ] **Twilio numbers**: update every assigned number's Voice + SMS URLs to
      `https://api.bookingblues.com/webhooks/twilio/...` (operator-id paths unchanged).
      New numbers pick up `API_URL` automatically.
- [ ] **Twilio A2P 10DLC campaign**: the brand (Malhotra Consultants LLC) is
      unchanged, but the campaign description, sample messages, opt-in URL
      (`/messaging/opt-in`) and website all say KeeprSteady / keeprsteady.com, while
      texts now say BookingBlues. Update the campaign so carriers see a match. Expect
      a re-review.
- [ ] **Stripe webhooks**: platform + Connect endpoint URLs → `api.bookingblues.com`.
- [ ] **Slack app**: request URLs (events, commands, interactivity) →
      `api.bookingblues.com`; app name/icon (manifest in `docs/slack-app-manifest.yaml`).
- [ ] Remove the old Google redirect URI and Supabase redirect entries once nothing
      uses them.

## 4. keeprsteady.com afterwards

The 301s only work while keeprsteady.com DNS points at this Railway web service.
If the domain is handed over (separation terms with Brandon), finish step 3 first:
after hand-over, `api.keeprsteady.com` stops reaching us and any number, webhook or
OAuth client still using it breaks. Printed QR posters encode the operator's Twilio
number (`tel:`), not a URL, so they are unaffected.

## Not done in code

- Social profiles: the KeeprSteady LinkedIn / Instagram / X stayed with KeeprSteady.
  Set `linkedinUrl` / `instagramUrl` / `xUrl` in `apps/web/lib/brand.ts` once
  BookingBlues profiles exist; until then the footer icons are hidden.
- Committed migrations and dated history docs (`docs/PROGRESS.md`, manual-test logs,
  `project_resume_after_restart.md`, Google verification notes) still say KeeprSteady
  on purpose: they record what was true at the time.
- `apps/api/scripts/stripe-golive-create.mjs` keeps its `keeprsteady_golive` metadata
  tag so it still matches the Stripe objects it created.
