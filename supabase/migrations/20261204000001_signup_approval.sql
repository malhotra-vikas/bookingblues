-- Temporary signup approval (on while SIGNUP_APPROVAL_REQUIRED=true).
--
-- A new operator can set everything up except their KeeprSteady number until an
-- admin approves them; their free trial is held while they wait and starts at
-- approval (billing/signup-approval.service.ts).
--
--   approved_at            null = waiting for approval
--   approved_by            the admin who approved (auth user id, no FK: users get purged)
--   approval_requested_at  set once when the admins are emailed about the signup,
--                          so a retried Stripe webhook never emails twice
--
-- Every existing operator is approved here, so nobody already live is locked out.
-- Columns live on operators, whose writes are service-role only (no client
-- UPDATE policy, migration 20261104000001), so an operator cannot approve itself.

alter table public.operators
  add column approved_at timestamptz,
  add column approved_by uuid,
  add column approval_requested_at timestamptz;

update public.operators set approved_at = now() where approved_at is null;

create index operators_pending_approval_idx
  on public.operators (created_at desc)
  where approved_at is null;
