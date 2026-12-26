import type { Response } from 'express';
import type { PinoLogger } from 'nestjs-pino';

import type { Tables } from '@bookingblues/db-types';

import type { StripeService } from '../../common/stripe/stripe.service';
import type { SupabaseService } from '../../common/supabase/supabase.service';
import { type Env, loadEnv } from '../../config/env';
import { assembleSystemPrompt } from '../ai/prompts';
import { toolDefinitionsFor } from '../ai/tool-definitions';
import { ConnectOnboardingService } from './connect-onboarding.service';
import { PaymentRedirectController } from './payment-redirect.controller';

/** docs/adr/0016: with DEPOSITS_ENABLED off nobody is asked to pay, whatever the operator row says. */
const BASE: NodeJS.ProcessEnv = {
  NODE_ENV: 'development',
  APP_URL: 'http://localhost:3000',
  API_URL: 'http://localhost:3001',
};
const MONEY = /deposit|payment link|booking fee applies|upfront|held slot|held-slot|fee paid/i;

const operator = {
  business_name: 'Acme Plumbing',
  category: 'plumbing',
  timezone: 'America/New_York',
  business_hours: {},
  service_zip_codes: [],
  service_radius_zones: [],
  visit_duration_min: 60,
  truck_count: 1,
  subscription_status: 'active',
  booking_fee_enabled: false,
  booking_fee_cents: 5000,
  stripe_connect_charges_enabled: true,
  stripe_connect_payouts_enabled: true,
} as unknown as Tables<'operators'>;

const promptFor = (op: Tables<'operators'>): string =>
  assembleSystemPrompt({ operator: op, category: null, nowIso: '2026-12-26T15:00:00Z' });

describe('deposits switched off', () => {
  const env: Env = loadEnv(BASE);
  // Any database or Stripe call would throw on these.
  const supabase = {} as SupabaseService;
  const stripe = {} as StripeService;
  const logger = { setContext: jest.fn(), info: jest.fn() } as unknown as PinoLogger;

  it('is the default, and only an explicit true turns it on', () => {
    expect(env.DEPOSITS_ENABLED).toBe(false);
    expect(loadEnv({ ...BASE, DEPOSITS_ENABLED: 'true' }).DEPOSITS_ENABLED).toBe(true);
    expect(() => loadEnv({ ...BASE, DEPOSITS_ENABLED: 'yes' })).toThrow();
  });

  it('refuses to start payout setup', async () => {
    const service = new ConnectOnboardingService(stripe, supabase, logger, env);
    await expect(service.createOnboardingLink('u-1', null)).rejects.toThrow('Deposits are not available.');
  });

  it('never forwards a payment link to Stripe', async () => {
    const redirect = jest.fn();
    const controller = new PaymentRedirectController(supabase, stripe, logger, env);
    await controller.redirect('0'.repeat(32), { redirect } as unknown as Response);
    expect(redirect).toHaveBeenCalledWith(302, 'http://localhost:3000/booking/result?status=unavailable');
  });

  it('tells the assistant not to ask for money', () => {
    const prompt = promptFor(operator);
    expect(prompt).toContain('NEVER ask the caller for a deposit, a payment or card details');
    expect(prompt.replace(/- NEVER ask the caller for a deposit[^.]*\./, '')).not.toMatch(MONEY);
    expect(JSON.stringify(toolDefinitionsFor('plumbing'))).not.toMatch(MONEY);
  });

  it('keeps the deposit wording for when it is turned back on', () => {
    const prompt = promptFor({ ...operator, booking_fee_enabled: true });
    expect(prompt).toContain('BOOKING & PAYMENT');
    expect(prompt).toContain('$50.00');
    expect(prompt).not.toContain('NEVER ask the caller for a deposit');
    expect(JSON.stringify(toolDefinitionsFor('plumbing', true))).toContain('secure payment link');
  });
});
