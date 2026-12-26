import type { PinoLogger } from 'nestjs-pino';
import type Stripe from 'stripe';
import type { Database } from '@bookingblues/db-types';
import type { SupabaseClient } from '@supabase/supabase-js';

import { type PlanAndCadence, planCadenceForPrice } from '../billing/plan-pricing';
import type { BillingEventHooks } from '../usage/usage-billing.service';

type SubscriptionStatus = Database['public']['Enums']['subscription_status'];

/**
 * Map Stripe's subscription status to the DB enum (CLAUDE.md §8).
 * 'unpaid' → past_due (treated as a billing-failure state).
 * 'paused' → canceled (paused subs are unusual; we don't yet support a paused
 * mode — operator should re-subscribe to resume).
 */
export function mapSubscriptionStatus(s: Stripe.Subscription.Status): SubscriptionStatus {
  switch (s) {
    case 'trialing':
      return 'trialing';
    case 'active':
      return 'active';
    case 'past_due':
      return 'past_due';
    case 'canceled':
      return 'canceled';
    case 'incomplete':
      return 'incomplete';
    case 'incomplete_expired':
      return 'incomplete_expired';
    case 'unpaid':
      return 'past_due';
    case 'paused':
      return 'canceled';
  }
}

function unixToIso(unix: number | null | undefined): string | null {
  return unix ? new Date(unix * 1000).toISOString() : null;
}

/**
 * Billing-period bounds. Our SDK is pinned to 2024-10-28.acacia, but webhook
 * events arrive in the account's default API version (2026-04-22.dahlia on
 * live), where the period moved from the subscription onto each item — so the
 * top-level fields are undefined there. Read either.
 */
export function periodBounds(sub: Stripe.Subscription): { start: number | null; end: number | null } {
  const legacy = sub as Partial<Pick<Stripe.Subscription, 'current_period_start' | 'current_period_end'>>;
  const item = sub.items?.data?.[0] as { current_period_start?: number; current_period_end?: number } | undefined;
  return {
    start: legacy.current_period_start ?? item?.current_period_start ?? null,
    end: legacy.current_period_end ?? item?.current_period_end ?? null,
  };
}

/** Stripe sets `cancel_at` for both portal cancel-at-period-end and explicit cancel dates. */
export function cancelAtIso(sub: Stripe.Subscription): string | null {
  if (sub.cancel_at) return unixToIso(sub.cancel_at);
  return sub.cancel_at_period_end ? unixToIso(periodBounds(sub).end) : null;
}

export interface HandlerDeps {
  readonly db: SupabaseClient<Database>;
  readonly logger: PinoLogger;
  /**
   * Stripe price ID -> {plan, cadence}, built from env. Lets the subscription
   * handler derive the operator's plan from Stripe's source-of-truth active
   * price rather than the (mutable, sometimes-absent) checkout metadata.
   */
  readonly priceMap?: ReadonlyMap<string, PlanAndCadence>;
  /** Usage overage + failed-payment pause/resume emails (modules/usage). */
  readonly billing?: BillingEventHooks;
  /** One-trial-per-person guard (billing/trial-guard.service.ts). */
  readonly trialGuard?: {
    onSubscription(sub: Stripe.Subscription, operatorId: string): Promise<void>;
  };
  /** Temporary signup approval: hold the trial + email admins (billing/signup-approval.service.ts). */
  readonly signupApproval?: {
    onSubscription(sub: Stripe.Subscription, operatorId: string): Promise<void>;
  };
}

export async function onCheckoutCompleted(
  session: Stripe.Checkout.Session,
  deps: HandlerDeps,
): Promise<void> {
  const operatorId = session.client_reference_id;
  const subscriptionId = typeof session.subscription === 'string' ? session.subscription : null;

  if (!operatorId) {
    deps.logger.warn(
      { eventType: 'checkout.session.completed', sessionId: session.id },
      'checkout.session.completed without client_reference_id; ignoring',
    );
    return;
  }
  if (!subscriptionId) {
    // Non-subscription mode session — should not happen for this flow, but skip.
    return;
  }

  const { error } = await deps.db
    .from('operators')
    .update({ stripe_subscription_id: subscriptionId })
    .eq('id', operatorId);
  if (error) throw error;
}

/**
 * Narrow `subscription.metadata.plan` / `.cadence` to the values we set at
 * checkout. Anything we don't recognise — including pre-migration
 * Starter/Pro subs or third-party-created subscriptions — is stored as
 * null so we never persist garbage.
 */
function planFromMetadata(meta: Stripe.Metadata | null): 'solo' | 'crew' | 'fleet' | null {
  const v = meta?.['plan'];
  return v === 'solo' || v === 'crew' || v === 'fleet' ? v : null;
}
function cadenceFromMetadata(meta: Stripe.Metadata | null): 'monthly' | 'annual' | null {
  const v = meta?.['cadence'];
  return v === 'monthly' || v === 'annual' ? v : null;
}

const NOT_LIVE_STATUSES: ReadonlySet<string> = new Set([
  'canceled',
  'incomplete',
  'incomplete_expired',
]);

export async function onSubscriptionUpserted(
  sub: Stripe.Subscription,
  deps: HandlerDeps,
): Promise<void> {
  const customerId = typeof sub.customer === 'string' ? sub.customer : sub.customer.id;

  const { data: operator, error: lookupErr } = await deps.db
    .from('operators')
    .select('id, subscription_status, stripe_subscription_id')
    .eq('stripe_customer_id', customerId)
    .maybeSingle();
  if (lookupErr) throw lookupErr;
  if (!operator) {
    deps.logger.warn(
      { customerId, subscriptionId: sub.id, status: sub.status },
      'No operator matches subscription customer; ignoring',
    );
    return;
  }

  // A returning customer has a new subscription; late events about the old one (or an
  // abandoned checkout) must not switch the paying account off.
  if (
    operator.stripe_subscription_id &&
    operator.stripe_subscription_id !== sub.id &&
    NOT_LIVE_STATUSES.has(sub.status) &&
    (operator.subscription_status === 'trialing' || operator.subscription_status === 'active')
  ) {
    deps.logger.info(
      { operatorId: operator.id, subscriptionId: sub.id, status: sub.status },
      'Event for a subscription that is no longer the current one; ignoring',
    );
    return;
  }

  // Stripe is the source of truth for the active price ID — pull it off the
  // subscription item rather than trusting metadata, which a user can mutate
  // (or which is simply absent on legacy / third-party subs) through the
  // Customer Portal when switching plans. Derive plan + cadence from that price;
  // fall back to checkout metadata only for prices we don't recognise.
  const stripePriceId = sub.items.data[0]?.price.id ?? null;
  const fromPrice = deps.priceMap ? planCadenceForPrice(stripePriceId, deps.priceMap) : null;
  const plan = fromPrice?.plan ?? planFromMetadata(sub.metadata);
  const cadence = fromPrice?.cadence ?? cadenceFromMetadata(sub.metadata);

  const period = periodBounds(sub);
  const nextStatus = mapSubscriptionStatus(sub.status);
  const { error } = await deps.db
    .from('operators')
    .update({
      stripe_subscription_id: sub.id,
      subscription_status: nextStatus,
      trial_ends_at: unixToIso(sub.trial_end),
      // Scheduled cancellation (portal "cancel at period end"); status stays
      // trialing/active until then. Cleared when the customer un-cancels.
      subscription_cancel_at: cancelAtIso(sub),
      // Current billing cycle — usage metering counts conversations in this
      // window (during a trial these span the trial). Falls back to calendar
      // month in the usage query when null.
      current_period_start: unixToIso(period.start),
      current_period_end: unixToIso(period.end),
      ...(plan != null ? { plan } : {}),
      ...(cadence != null ? { plan_cadence: cadence } : {}),
      ...(stripePriceId != null ? { stripe_price_id: stripePriceId } : {}),
    })
    .eq('id', operator.id);
  if (error) throw error;

  if (operator.subscription_status !== nextStatus) {
    await deps.billing?.onSubscriptionStatusChanged(operator.id, operator.subscription_status, nextStatus);
  }

  // After the sync, so a guard failure (event retried) never leaves the row stale.
  await deps.trialGuard?.onSubscription(sub, operator.id);
  // After the guard: a trial it ended for a duplicate person stays ended.
  await deps.signupApproval?.onSubscription(sub, operator.id);
}

export async function onSubscriptionDeleted(
  sub: Stripe.Subscription,
  deps: HandlerDeps,
): Promise<void> {
  const customerId = typeof sub.customer === 'string' ? sub.customer : sub.customer.id;

  const { error } = await deps.db
    .from('operators')
    .update({
      subscription_status: 'canceled',
      trial_ends_at: null,
      subscription_cancel_at: null,
    })
    .eq('stripe_customer_id', customerId)
    // Not when they already have a newer subscription.
    .or(`stripe_subscription_id.is.null,stripe_subscription_id.eq.${sub.id}`);
  if (error) throw error;
}

export async function dispatchPlatformEvent(
  event: Stripe.Event,
  deps: HandlerDeps,
): Promise<void> {
  switch (event.type) {
    case 'checkout.session.completed':
      await onCheckoutCompleted(event.data.object, deps);
      return;
    case 'customer.subscription.created':
    case 'customer.subscription.updated':
      await onSubscriptionUpserted(event.data.object, deps);
      return;
    case 'customer.subscription.deleted':
      await onSubscriptionDeleted(event.data.object, deps);
      return;
    case 'customer.subscription.trial_will_end':
      await deps.billing?.onTrialWillEnd(event.data.object);
      return;
    // Subscription status transitions arrive via customer.subscription.updated.
    // The invoice events drive usage overage billing and the failed-payment
    // pause/resume emails (modules/usage/usage-billing.service.ts).
    case 'invoice.created':
      await deps.billing?.onInvoiceCreated(event.data.object);
      return;
    case 'invoice.payment_succeeded':
      await deps.billing?.onInvoicePaymentSucceeded(event.data.object);
      return;
    case 'invoice.payment_failed':
      await deps.billing?.onInvoicePaymentFailed(event.data.object);
      return;
    default:
      // Unhandled types are fine — we ack 200 and move on.
      return;
  }
}
