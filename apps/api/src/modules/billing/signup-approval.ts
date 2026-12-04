/**
 * Temporary signup approval (SIGNUP_APPROVAL_REQUIRED). Pure helpers, shared by
 * the number-provisioning gate, GET /v1/operators/me and SignupApprovalService.
 */

/** How long a new signup's Stripe trial is held while it waits for approval. */
export const APPROVAL_HOLD_DAYS = 365;

/** Error code the API returns when an unapproved operator tries to get a number. */
export const PENDING_APPROVAL_CODE = 'operator.pending_approval';

/** True when the gate is on and this operator has not been approved yet. */
export function isApprovalPending(
  gateEnabled: boolean,
  operator: { readonly approved_at: string | null },
): boolean {
  return gateEnabled && operator.approved_at == null;
}
