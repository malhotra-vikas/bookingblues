# Google OAuth verification: AI/ML Limited Use reply

> **Rewritten 2026-12-26 for Randy's Wrench (ADR 0015).** KeeprSteady told Google that no calendar
> data of any kind reached OpenAI. That was only true because the assistant ignored the contractor's
> own calendar and could book over it. Randy's Wrench reads free/busy times and OpenAI sees the merged
> list of unavailable time ranges, so the old reply must not be reused. Never send event details.

Google's Third-Party Data Safety Team asked us to confirm AI/ML Limited Use
compliance during sensitive-scope verification (scopes `calendar.events`,
`calendar.freebusy`, `userinfo.email`). Their three asks and our position:

1. **Transfer of user data to third-party AI services** — OpenAI
   receives only unavailable time ranges, merged on our server from our own
   `appointments` table, the operator's business hours and Google free/busy
   (`apps/api/src/modules/ai/tool-handlers.ts` `checkAvailability`). It never sees
   which ranges came from Google, and we never read event details. Event details we write
   *to* Google (via `calendar.events`) originate from the caller's SMS + operator
   config and are never returned to the model.
2. **List of third-party AI integrations + tiers** — OpenAI only, standard API
   (usage-based / pay-as-you-go), Chat Completions API, models `gpt-4.1` and
   `gpt-4.1-mini`. Under OpenAI's API data-usage policy, API-submitted data is not
   used to train OpenAI's models.
3. **Self-hosted/offline model disclosure** — N/A; we use OpenAI's hosted API.

**Privacy policy updated** (`apps/web/app/(marketing)/privacy/page.tsx`, deploy
before replying): added OpenAI to the Section 5 sub-processor list, named OpenAI
as the AI boundary in the Section 4a AI/ML clause (what OpenAI receives and what it never receives), and added the `userinfo.email`
scope to the Section 4a scope list (it was requested in code but omitted from the
policy).

---

## Email reply (paste into the reply to the Third-Party Data Safety Team)

Subject: Re: [your verification thread subject]

Hello,

Thank you for the review and the clear guidance. We have confirmed our
application's compliance with the Limited Use requirements and completed the
requested actions. Details below.

**1. Transfer of Google user data to third-party AI services.**

Our application (Randy's Wrench, operated by Malhotra Consultants LLC) sends one
third-party AI service a minimal, derived form of free/busy data, only to provide the
scheduling feature the user turned on. Specifically:

- The only third-party AI service we use is OpenAI, which powers an SMS
  conversation assistant that helps a homeowner schedule a service appointment
  with the contractor they just called.
- So the assistant only offers times that are really open, our server merges
  (a) appointments booked through our platform, (b) the contractor's business hours
  and (c) Google free/busy times into one list of unavailable time ranges. The
  assistant receives that list (start and end times only), not where each range
  came from.
- It **never** receives event details (titles, attendees, descriptions, locations),
  and our application does not read them.
- The confirmed appointment is written to Google Calendar with the `calendar.events`
  scope.
- We request the `calendar.freebusy` scope (free/busy only, never event content),
  `calendar.events` (to create the confirmed appointment), and `userinfo.email`
  (to label the connected account). We request no Gmail, Drive, Photos, or other
  Workspace scopes.

OpenAI does not use data sent through its API to train or improve its models unless
the customer opts in, and we have not opted in. We do not use Google user data to train
any model ourselves.

**2. List of third-party AI integrations and plan/tier.**

- **Provider:** OpenAI
- **Product/tier:** OpenAI API (standard usage-based / pay-as-you-go API plan),
  Chat Completions API, models `gpt-4.1` and `gpt-4.1-mini`.
- **Data sent to OpenAI:** the End User's SMS message content and the
  contractor's business configuration (business name, trade category, timezone,
  business hours), and the list of unavailable time ranges described above.
- Per OpenAI's API data-usage policy, data submitted via the API is not used to
  train or improve OpenAI's models.

**3. Self-hosted / offline models.**

Not applicable. We use OpenAI's standard hosted API rather than a self-hosted or
offline model.

**Privacy policy disclosure.**

We have updated our privacy policy at https://randyswrench.com/privacy to reflect
the above. The "Google User Data — Limited Use" section now states that
OpenAI receives only unavailable time ranges and never event details, and OpenAI is
listed in our sub-processor list with a description of exactly what data it receives.

Please let us know if any further information or a new demonstration video would
be helpful.

Best regards,
[Your name]
Malhotra Consultants LLC / Randy's Wrench
