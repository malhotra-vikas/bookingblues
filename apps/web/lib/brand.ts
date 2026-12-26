/**
 * Single source of truth for marketing copy that appears in more than one
 * place (header, footer, legal pages, metadata). Editing here updates every
 * page that imports these constants.
 */

/**
 * Scheduling links (Cal.com) come from Railway env vars on the web service so
 * they can change without a code edit. NEXT_PUBLIC_* values are built into the
 * bundle (next.config.mjs `env`), so a change takes effect after the web
 * service rebuilds (Railway redeploys on a variable change). The defaults keep
 * every page working when a variable is unset.
 */
const DEFAULT_DEMO_BOOKING_URL = 'https://cal.com/malhotra-vikas/intro-call';
const DEFAULT_CAREERS_BOOKING_URL = 'https://cal.com/malhotra-vikas/15min';

function urlFromEnv(value: string | undefined, fallback: string): string {
  const v = value?.trim();
  if (!v) return fallback;
  try {
    return new URL(v).toString();
  } catch {
    return fallback; // a malformed value must not break every marketing page
  }
}

const demoBookingUrl = urlFromEnv(process.env.NEXT_PUBLIC_DEMO_BOOKING_URL, DEFAULT_DEMO_BOOKING_URL);

export const BRAND = {
  name: "Randy's Wrench",
  // Registered legal entity behind the Randy's Wrench product + the A2P 10DLC brand.
  // Shown site-wide (footer) so the website visibly matches the registered brand
  // for carrier/TCR vetting.
  legalEntity: 'Malhotra Consultants LLC',
  domain: 'randyswrench.com',
  // Optional vanity alias for the missed-calls questionnaire. The page's real
  // home is randyswrench.com/survey — Railway must register a custom domain
  // before it can terminate TLS for a hostname, so this subdomain only works if
  // it's either added in Railway (then middleware rewrites its root to /survey)
  // or redirected to the apex at the Cloudflare edge. See docs/SURVEY_SUBDOMAIN.md.
  surveyHost: 'missedcalls.randyswrench.com',
  salesEmail: 'sales@randyswrench.com',
  supportEmail: 'support@randyswrench.com',
  applyEmail: 'apply@randyswrench.com',
  // Careers interview / onboarding call (careers page).
  careersBookingUrl: urlFromEnv(process.env.NEXT_PUBLIC_CAREERS_BOOKING_URL, DEFAULT_CAREERS_BOOKING_URL),
  // Client pitch / demo call (header, home, pricing, FAQ, contact, survey ...).
  demoBookingUrl,
  // Inline iframe on /contact: the plain booking page, unless overridden.
  // NOT Cal.com's `/embed` route: that page stays hidden until Cal's own
  // embed script on the parent page sets it up, so a plain iframe showed a
  // blank box (verified in Chrome 2026-11-10). The normal page renders fine.
  demoBookingEmbedUrl: urlFromEnv(process.env.NEXT_PUBLIC_DEMO_BOOKING_EMBED_URL, demoBookingUrl),
  // Social profiles. The KeeprSteady LinkedIn / Instagram / X accounts stayed
  // with KeeprSteady when the product moved to the Randy's Wrench brand
  // (2026-12). Set a URL once the Randy's Wrench profile exists; null hides the
  // icon in the footer and drops it from the Organization JSON-LD.
  linkedinUrl: null as string | null,
  instagramUrl: null as string | null,
  xUrl: null as string | null,
} as const;

/**
 * Current Terms of Service / Privacy Policy version. Bump `version` whenever
 * the legal text materially changes — the middleware re-accept gate compares
 * each user's recorded `terms_version` against this and forces re-acceptance
 * on the next gated page load. Keep `version` === the effective date shown on
 * the /terms and /privacy pages so the recorded value matches what the user
 * actually saw.
 */
export const TERMS = {
  version: '2026-12-26',
  effectiveDate: 'December 26, 2026',
} as const;

export const TRIAL_COPY = {
  durationLabel: '7-day free trial',
  chargeReassurance: 'No charge until day 8 — cancel in 2 clicks from Settings.',
  cardOnFile: 'Card on file to start · Cancel in 2 clicks from Settings — no email, no phone call.',
} as const;

/**
 * Taking deposits from callers is switched off for now (docs/adr/0016). Hides the
 * deposit and payout settings; the API has its own switch, DEPOSITS_ENABLED, and
 * refuses to collect while it is off. Turn both on together. The marketing, terms
 * and privacy pages say nothing is collected, so rewrite those first.
 */
export const DEPOSITS_ENABLED = process.env.NEXT_PUBLIC_DEPOSITS_ENABLED === 'true';

/**
 * Plans on sale. Randy's Wrench launched with Solo only (docs/adr/0012). Mirrors
 * OFFERED_PLANS in apps/api/src/modules/billing/billing.dto.ts; the Crew and Fleet
 * rules still exist in the API, so adding one back means editing both lists.
 */
export type PlanSlug = 'solo';

export interface Plan {
  slug: PlanSlug;
  name: string;
  /** One-line "who this is for" shown under the plan name on the pricing card. */
  tagline: string;
  monthlyPriceUsd: number;
  annualPriceUsd: number;
  conversationsPerMonth: number;
  approxMessagesPerMonth: number;
  // Only used while DEPOSITS_ENABLED. Take rate charged on top of the deposit (paid by the caller). Mirrors the API defaults in
  // apps/api/src/modules/billing/plan-policy.ts + env PLATFORM_TAKE_RATE_BPS_*.
  platformFeePct: number;
  depositMode: 'off-by-default' | 'on-by-default' | 'mandatory';
  features: string[];
  recommended: boolean;
}

export const PLANS: readonly Plan[] = [
  {
    slug: 'solo',
    name: 'Solo',
    tagline: "For the tradesperson who can't answer under a sink.",
    // NOTE: this is the fallback price only. The live price a visitor sees and
    // is charged comes from the Stripe Price behind STRIPE_PRICE_SOLO_MONTHLY /
    // _ANNUAL (read via /v1/plans). Updating the number here does NOT change
    // billing until the Stripe Price is updated too. Keep the two in sync.
    monthlyPriceUsd: 199,
    annualPriceUsd: 1_990,
    conversationsPerMonth: 80,
    approxMessagesPerMonth: 960,
    platformFeePct: 15,
    depositMode: 'off-by-default',
    features: [
      'Your own dedicated business text line',
      'AI qualifies, books & confirms every missed-call lead',
      'Books around what’s already on your Google Calendar',
      'Confirmation texts + email to you and the customer',
      'No overage charges',
    ],
    recommended: true,
  },
] as const;

export function depositLabel(mode: Plan['depositMode']): string {
  switch (mode) {
    case 'off-by-default':
      return 'Optional — enable anytime';
    case 'on-by-default':
      return 'On by default — disable in onboarding';
    case 'mandatory':
      return 'Mandatory — cannot be disabled';
  }
}
