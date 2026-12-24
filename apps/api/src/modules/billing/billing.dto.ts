import { z } from 'zod';

/**
 * Plans an operator can buy. Randy's Wrench launched with Solo only (docs/adr/0012).
 * The rules for the other plans (limits, overage, take rate) are kept, so bringing one
 * back means adding it here and in PLANS in apps/web/lib/brand.ts.
 */
export const OFFERED_PLANS = ['solo'] as const satisfies ReadonlyArray<Plan>;
export const OfferedPlanSchema = z.enum(OFFERED_PLANS);

export const PlanSchema = z.enum(['solo', 'crew', 'fleet']);
export type Plan = z.infer<typeof PlanSchema>;

export const CadenceSchema = z.enum(['monthly', 'annual']);
export type Cadence = z.infer<typeof CadenceSchema>;

export const CreateCheckoutSessionSchema = z
  .object({
    plan: OfferedPlanSchema,
    cadence: CadenceSchema.default('monthly'),
    business_name: z.string().min(1).max(200).optional(),
  })
  .strict();
export type CreateCheckoutSession = z.infer<typeof CreateCheckoutSessionSchema>;

export interface CheckoutSessionResponse {
  readonly url: string;
}

export interface PortalSessionResponse {
  readonly url: string;
}
