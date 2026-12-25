-- Randy's Wrench runs without Slack (ADR 0013). Handoffs go to the operator by
-- email and are closed on the conversation page; sales reps and lead owners are
-- Randy's Wrench accounts instead of Slack members.
--
-- Do NOT run this on the KeeprSteady database while KeeprSteady is running: its
-- code still reads these columns.

-- ── handoffs ────────────────────────────────────────────────────────────────
drop index if exists public.escalations_thread_idx;
alter table public.escalations
  drop column slack_channel_id,
  drop column slack_thread_ts,
  drop column fallback_email_sent_at;

-- The original table made conversation_id unique outright, which blocked a second
-- handoff on the same conversation. One OPEN escalation per conversation is still
-- enforced by escalations_one_open_per_conversation.
alter table public.escalations drop constraint if exists escalations_conversation_id_key;
create index escalations_conversation_idx on public.escalations (conversation_id);

drop index if exists public.conversations_slack_thread_idx;
alter table public.conversations
  drop column slack_channel_id,
  drop column slack_thread_ts;

drop index if exists public.messages_slack_message_ts_idx;
alter table public.messages
  drop column slack_channel_id,
  drop column slack_message_ts;

-- ── sales reps and lead owners ──────────────────────────────────────────────
alter table public.lead_claims
  add column claimed_by_user_id uuid references auth.users(id) on delete cascade;

update public.lead_claims c
  set claimed_by_user_id = l.user_id
  from public.sales_slack_links l
  where l.slack_user_id = c.claimed_by_slack_user_id;

-- A claim by a Slack member with no account has no owner to carry over.
delete from public.lead_claims where claimed_by_user_id is null;

alter table public.lead_claims
  alter column claimed_by_user_id set not null,
  drop column claimed_by_slack_user_id,
  drop column claimed_by_slack_username;
create index lead_claims_claimed_by_idx on public.lead_claims (claimed_by_user_id);

alter table public.sales_slack_links rename to sales_reps;
alter table public.sales_reps
  drop column slack_user_id,
  drop column slack_username;

-- The webhook_source enum keeps its unused 'slack' value: Postgres can't drop one.
