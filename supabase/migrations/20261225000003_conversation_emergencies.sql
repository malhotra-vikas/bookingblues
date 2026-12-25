-- Emergencies stay visible on the site until the operator deals with them (ADR 0014).
-- RLS is unchanged: conversations are already read-own-only.
alter table public.conversations
  add column emergency_at timestamptz,
  add column emergency_reason text,
  add column emergency_handled_at timestamptz;

create index conversations_open_emergency_idx
  on public.conversations (operator_id, emergency_at desc)
  where emergency_at is not null and emergency_handled_at is null;
