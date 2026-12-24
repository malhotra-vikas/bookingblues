# KeeprSteady → Randy's Wrench cutover

Branch `rebrand-randyswrench` renames everything user-facing to Randy's Wrench,
moves every hostname and mailbox to `randyswrench.com`, swaps the purple palette
for blue, ships a wrench-in-a-text-bubble logo, and 301-redirects
`keeprsteady.com`, `www.` and `missedcalls.` to the new domain
(`apps/web/next.config.mjs`). It includes and replaces `rebrand-bookingblues`
(PR #23). Do not merge that one.

**Do not merge before section 2.** Merging to `main` deploys production. The
redirect sends every visitor to `randyswrench.com`, and the API's CORS allows only
`APP_URL`, so the domain and env vars must be live together with the code.

`api.keeprsteady.com` is served by the API service, not the web app, so it is not
redirected. Twilio, Stripe and Google keep calling it until section 3.

## Naming rules

| Where | Value |
|---|---|
| Display name | `Randy's Wrench`, always a straight apostrophe. A curly one (’) pushes an SMS out of GSM-7 into UCS-2, which cuts a segment from 160 to 70 characters. |
| Domain, handles, Slack bot name | `randyswrench` |
| Stripe statement descriptor | `RANDYS WRENCH` (Stripe rejects apostrophes) |
| Stripe shortened descriptor (card prefix) | 10 characters at most, e.g. `RANDYSWRCH` |
| Legal entity | Malhotra Consultants LLC (unchanged) |

Kept on purpose: the repo name, the `@bookingblues/*` packages, the Railway project
and service names, the `@bookingblues` calendar UID (changing it would duplicate
events in customers' calendars), the `keeprsteady_golive` Stripe metadata tag, committed
migrations, and dated history docs.

## 1. Prep (additive, safe before cutover)

- [ ] **Buy randyswrench.com** and put its DNS on Cloudflare.
- [ ] **Railway domains.** `@bookingblues/web`: add `randyswrench.com` and
      `www.randyswrench.com` (port 3000). `@bookingblues/api`: add
      `api.randyswrench.com` (port 3001). Keep the keeprsteady.com domains attached.
- [ ] **DNS records** for `@`, `www`, `api` (and optionally `missedcalls`) at the
      targets Railway shows. `api` must be **DNS-only (grey cloud)**: a Cloudflare
      challenge on the API blocked every webhook in June 2026. Leave the web root
      unchallenged too, for Google's verification crawler.
- [ ] **Mailboxes** `sales@`, `support@`, `apply@` reach someone. They are printed
      on the site, and support is the SMS HELP contact.
- [ ] **Resend**: add and verify `randyswrench.com` (SPF, DKIM, return-path).
- [ ] **Supabase Auth**: add `https://randyswrench.com/**` to Redirect URLs. Keep the
      keeprsteady entries. (Site URL and templates change at cutover.)
- [ ] **Google Search Console**: verify `randyswrench.com` (needed for the OAuth
      authorized domain).
- [ ] **Google OAuth client**: add redirect URI
      `https://api.randyswrench.com/webhooks/google/oauth/callback`, keep the old one.
      Prepare the consent-screen branding draft (name, logo, links). Google keeps
      showing the current branding until the draft is verified and published, and it
      must be published within 7 days of verification.
- [ ] **Twilio A2P 10DLC campaign**: this is the slow one. The registered brand
      (Malhotra Consultants LLC) stays, but the campaign's description, samples and
      opt-in URL name KeeprSteady. Twilio locks some fields after approval, so check
      whether it can be edited or a new campaign is needed. Twilio quotes up to 5
      business days for standard campaign vetting. The reviewer must be able to open
      the opt-in page on the new domain, so this may only clear after cutover.

## 2. Cutover (one sitting)

- [ ] Railway `@bookingblues/api` vars: `APP_URL=https://randyswrench.com`,
      `API_URL=https://api.randyswrench.com`,
      `GOOGLE_OAUTH_REDIRECT_URI=https://api.randyswrench.com/webhooks/google/oauth/callback`,
      `EMAIL_FROM="Randy's Wrench <hello@randyswrench.com>"`, and
      `CAREERS_INBOX_EMAIL` / `SURVEY_INBOX_EMAIL` if they are set to old addresses.
- [ ] Railway cron services: they call `$API_URL`. Update it if it is set per service.
- [ ] Railway `@bookingblues/web` vars: `NEXT_PUBLIC_APP_URL`, `NEXT_PUBLIC_API_URL`,
      and the `NEXT_PUBLIC_*_BOOKING_URL` Cal.com links if they are set to the old
      ones (unset uses the defaults in `lib/brand.ts`).
- [ ] Merge `rebrand-randyswrench` into `main`.
- [ ] Supabase: Site URL `https://randyswrench.com`, sender name, and the templates in
      `docs/SUPABASE_EMAIL_TEMPLATES.md`.
- [ ] Stripe (live): business name, website, support email, both statement
      descriptors, product names, Checkout and Customer Portal branding (logo,
      `#1D4ED8`).
- [ ] Smoke test: `curl -sI https://keeprsteady.com/pricing` gives a 301 to
      randyswrench.com; `https://api.randyswrench.com/v1/health` gives 200; sign in,
      open the dashboard, connect Google Calendar on a test operator, get one
      Supabase and one Resend email, and run one missed call through to a booking.

**Rollback:** revert the merge and restore the old variable values. The
keeprsteady.com domains are still attached. Browsers may cache the 301s, so test on
the new domain before announcing anything.

## 3. Move integrations off api.keeprsteady.com

- [ ] **Twilio numbers**: every assigned number's Voice and SMS URLs to
      `https://api.randyswrench.com/webhooks/twilio/...` (paths unchanged). New numbers
      pick up `API_URL` automatically.
- [ ] **Stripe webhooks**: edit both endpoint URLs (platform and Connect). Editing
      keeps the signing secret; recreating does not.
- [ ] **Slack app**: request URLs, app name and icon (`docs/slack-app-manifest.yaml`).
- [ ] Finish the A2P campaign and publish the Google branding.
- [ ] Remove the old Google and Supabase redirect entries once nothing uses them.

## 4. keeprsteady.com afterwards

The redirects and `api.keeprsteady.com` only work while that domain's DNS points at
this Railway project. Finish section 3 before that changes, or any number, webhook or
OAuth client still using the old host breaks. QR posters already printed encode the
operator's phone number, not a URL, so they keep working.

## Still open

- Social profiles: set `linkedinUrl` / `instagramUrl` / `xUrl` in
  `apps/web/lib/brand.ts` when they exist. The footer hides the icons until then.
- `TERMS.version` was not bumped, so existing users are not asked to re-accept the
  Terms under the new name.
