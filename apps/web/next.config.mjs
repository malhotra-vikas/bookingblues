import { withSentryConfig } from '@sentry/nextjs/config';

/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  transpilePackages: ['@bookingblues/shared'],
  // Force build-time inlining of these public env vars. Turbopack (Next 16
  // default) doesn't always inline `process.env.NEXT_PUBLIC_X` when it's
  // accessed only inside an object-literal field in `lib/env.ts` — vars
  // referenced directly elsewhere (e.g. `process.env.NEXT_PUBLIC_SUPABASE_URL`
  // in middleware.ts) get inlined, but ones only seen through the
  // `publicEnv` zod schema don't. Declaring them here makes Next inject
  // them as compile-time constants everywhere. Confirmed via grepping the
  // production bundle on 2026-05-15.
  env: {
    NEXT_PUBLIC_ENABLED_CATEGORIES: process.env.NEXT_PUBLIC_ENABLED_CATEGORIES,
    NEXT_PUBLIC_DEPOSITS_ENABLED: process.env.NEXT_PUBLIC_DEPOSITS_ENABLED,
    NEXT_PUBLIC_SETUP_CALL_BOOKING_URL: process.env.NEXT_PUBLIC_SETUP_CALL_BOOKING_URL,
    NEXT_PUBLIC_PLATFORM_TAKE_RATE_BPS: process.env.NEXT_PUBLIC_PLATFORM_TAKE_RATE_BPS,
    NEXT_PUBLIC_DEFAULT_BOOKING_FEE_CENTS: process.env.NEXT_PUBLIC_DEFAULT_BOOKING_FEE_CENTS,
    // Cal.com scheduling links (lib/brand.ts); unset = the defaults there.
    NEXT_PUBLIC_DEMO_BOOKING_URL: process.env.NEXT_PUBLIC_DEMO_BOOKING_URL,
    NEXT_PUBLIC_DEMO_BOOKING_EMBED_URL: process.env.NEXT_PUBLIC_DEMO_BOOKING_EMBED_URL,
    NEXT_PUBLIC_CAREERS_BOOKING_URL: process.env.NEXT_PUBLIC_CAREERS_BOOKING_URL,
  },
  // Browser security headers on every page. frame-ancestors stops another site from loading ours
  // in a hidden frame and tricking a signed-in contractor into clicking (cancel, refund, end trial).
  // No script-src: Next.js inlines scripts, so that needs per-request nonces.
  async headers() {
    return [
      {
        source: '/:path*',
        headers: [
          {
            key: 'Content-Security-Policy',
            value: "frame-ancestors 'none'; object-src 'none'; base-uri 'self'; form-action 'self'",
          },
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
          { key: 'Strict-Transport-Security', value: 'max-age=31536000; includeSubDomains' },
        ],
      },
    ];
  },
  // Renamed marketing URLs. Keep old paths permanently redirecting so links
  // already shared (emails, flyers, QR codes) and search rankings carry over.
  async redirects() {
    return [
      // Old brand domain (KeeprSteady, renamed to Randy's Wrench 2026-12). While
      // keeprsteady.com / www / missedcalls still point at this web service,
      // send every path (assets included) to the same path on the new domain.
      // api.keeprsteady.com is served by the API service, not here, so Twilio /
      // Stripe / Google callbacks on the old API host are unaffected.
      {
        source: '/:path*',
        has: [{ type: 'host', value: '(www\\.)?keeprsteady\\.com' }],
        destination: 'https://randyswrench.com/:path*',
        statusCode: 301,
      },
      {
        source: '/:path*',
        has: [{ type: 'host', value: 'missedcalls\\.keeprsteady\\.com' }],
        destination: 'https://randyswrench.com/survey',
        statusCode: 301,
      },
      // Randy's Wrench launched for the trades only (docs/adr/0012). Temporary, because
      // the insurance pages may come back.
      {
        source: '/for/:page(insurance-agents|medicare-agents|fmos)',
        destination: '/',
        permanent: false,
      },
    ];
  },
};

// Wrap with Sentry. Source-map upload only happens when SENTRY_AUTH_TOKEN +
// org/project are present (prod CI); otherwise the build plugin no-ops. `silent`
// keeps local/CI build logs quiet; telemetry off.
export default withSentryConfig(nextConfig, {
  silent: true,
  telemetry: false,
  org: process.env.SENTRY_ORG,
  project: process.env.SENTRY_PROJECT,
  authToken: process.env.SENTRY_AUTH_TOKEN,
});
