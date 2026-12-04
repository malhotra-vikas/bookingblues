import Link from 'next/link';

import { PlanSync } from '../../../components/PlanSync';
import { SettingsPanel } from '../../../components/SettingsPanel';
import { ApiError, apiAsUser } from '../../../lib/api';

interface Operator {
  id: string;
  business_name: string;
  category: string | null;
  timezone: string;
  personal_phone_e164: string | null;
  twilio_number_e164: string | null;
  google_calendar_id: string | null;
  booking_fee_enabled: boolean;
  booking_fee_cents: number | null;
  emergency_visit_fee_cents: number | null;
  allow_unpaid_emergency_booking: boolean;
  visit_duration_min: number;
  truck_count: number;
  business_hours: Record<string, { start: string; end: string }[]> | null;
  service_zip_codes: string[] | null;
  service_radius_zones: Array<{ center_zip: string; radius_miles: number }> | null;
  subscription_status: string | null;
  plan: string | null;
  plan_cadence: string | null;
  special_price_plan: string | null;
  special_price_cadence: string | null;
  special_price_cents: number | null;
  special_price_periods: number | null;
  trial_ends_at: string | null;
  approval_pending?: boolean;
  subscription_cancel_at: string | null;
  stripe_connect_account_id: string | null;
  stripe_connect_charges_enabled: boolean;
  stripe_connect_payouts_enabled: boolean;
}

export default async function SettingsPage({
  searchParams,
}: {
  searchParams: Promise<{ billing?: string }>;
}): Promise<JSX.Element> {
  const sp = await searchParams;
  let operator: Operator | null = null;
  let notFound = false;
  try {
    operator = await apiAsUser<Operator>('/v1/operators/me');
  } catch (err) {
    if (err instanceof ApiError && err.status === 404) notFound = true;
    else throw err;
  }

  if (notFound || !operator) {
    return (
      <div className="space-y-3">
        <h1 className="text-2xl font-semibold dark:text-slate-100">Settings</h1>
        <p className="text-sm text-muted dark:text-slate-400">
          Finish onboarding to access settings.{' '}
          <Link href="/onboarding" className="text-accent dark:text-accent-light">
            Go to onboarding
          </Link>
          .
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-2xl font-semibold dark:text-slate-100">Settings</h1>
      </header>
      {/* Set by the billing-portal return_url (billing.service.ts). */}
      <PlanSync
        active={sp.billing === 'updated'}
        signature={[operator.subscription_status, operator.plan, operator.plan_cadence, operator.subscription_cancel_at].join('|')}
      />
      <SettingsPanel operator={operator} />
    </div>
  );
}
