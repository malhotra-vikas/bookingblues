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
    NEXT_PUBLIC_SETUP_CALL_BOOKING_URL: process.env.NEXT_PUBLIC_SETUP_CALL_BOOKING_URL,
    NEXT_PUBLIC_PLATFORM_TAKE_RATE_BPS: process.env.NEXT_PUBLIC_PLATFORM_TAKE_RATE_BPS,
    NEXT_PUBLIC_DEFAULT_BOOKING_FEE_CENTS: process.env.NEXT_PUBLIC_DEFAULT_BOOKING_FEE_CENTS,
    // Cal.com scheduling links (lib/brand.ts); unset = the defaults there.
    NEXT_PUBLIC_DEMO_BOOKING_URL: process.env.NEXT_PUBLIC_DEMO_BOOKING_URL,
    NEXT_PUBLIC_DEMO_BOOKING_EMBED_URL: process.env.NEXT_PUBLIC_DEMO_BOOKING_EMBED_URL,
    NEXT_PUBLIC_CAREERS_BOOKING_URL: process.env.NEXT_PUBLIC_CAREERS_BOOKING_URL,
  },
  // Renamed marketing URLs. Keep old paths permanently redirecting so links
  // already shared (emails, flyers, QR codes) and search rankings carry over.
  async redirects() {
    return [
      { source: '/for/medicare-agents', destination: '/for/insurance-agents', permanent: true },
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
