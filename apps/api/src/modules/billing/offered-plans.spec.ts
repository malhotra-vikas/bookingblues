import { SetSpecialPricingSchema } from '../admin/admin.dto';
import { usageAlertEmail } from '../usage/usage-emails';
import { CreateCheckoutSessionSchema } from './billing.dto';

describe('plans on sale (ADR 0012)', () => {
  it('checkout accepts Solo and refuses the retired plans', () => {
    expect(CreateCheckoutSessionSchema.safeParse({ plan: 'solo' }).success).toBe(true);
    expect(CreateCheckoutSessionSchema.safeParse({ plan: 'crew' }).success).toBe(false);
    expect(CreateCheckoutSessionSchema.safeParse({ plan: 'fleet' }).success).toBe(false);
  });

  it('admin special pricing only applies to a plan on sale', () => {
    const base = { cadence: 'monthly', price_cents: 9_900, periods: 3, reason: 'pilot' };
    expect(SetSpecialPricingSchema.safeParse({ ...base, plan: 'solo' }).success).toBe(true);
    expect(SetSpecialPricingSchema.safeParse({ ...base, plan: 'crew' }).success).toBe(false);
  });

  it.each([80, 100] as const)('the Solo %i%% email never offers a plan that is not on sale', (threshold) => {
    const { operator, admin } = usageAlertEmail({
      operator: { id: 'op', businessName: 'Acme Plumbing', plan: 'solo' },
      threshold,
      used: threshold === 100 ? 80 : 64,
      limit: 80,
      policy: 'block',
      resetsAt: new Date('2027-01-31T00:00:00Z'),
      appUrl: 'https://randyswrench.com',
    });
    for (const text of [operator.text, operator.html, admin.text]) {
      expect(text).not.toMatch(/crew|fleet|upgrade/i);
    }
    expect(operator.text).toContain('https://randyswrench.com/contact');
  });
});
