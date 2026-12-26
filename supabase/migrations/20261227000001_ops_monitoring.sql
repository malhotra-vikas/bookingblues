-- Monitoring and on-call (ADR 0017). Service role only: no browser reads these tables.

-- Counters in 5-minute buckets. `total` is a sum of values where one makes sense (tokens).
create table public.ops_metrics (
  bucket_start timestamptz not null,
  name text not null,
  label text not null default '',
  count bigint not null default 0,
  total double precision not null default 0,
  primary key (bucket_start, name, label)
);
create index ops_metrics_name_idx on public.ops_metrics (name, bucket_start desc);

-- One row per distinct error, with the log lines around its latest occurrence.
create table public.ops_issues (
  id uuid primary key default gen_random_uuid(),
  fingerprint text not null unique,
  source text not null,
  title text not null,
  status text not null default 'open' check (status in ('open', 'resolved')),
  occurrences bigint not null default 0,
  sample jsonb not null default '{}'::jsonb,
  first_seen_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  alerted_at timestamptz,
  resolved_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index ops_issues_status_idx on public.ops_issues (status, last_seen_at desc);

-- One row per outage-type condition, open until the check sees it clear.
create table public.ops_alerts (
  id uuid primary key default gen_random_uuid(),
  key text not null,
  severity text not null check (severity in ('critical', 'warning')),
  title text not null,
  detail text not null,
  opened_at timestamptz not null default now(),
  last_notified_at timestamptz,
  acknowledged_at timestamptz,
  resolved_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index ops_alerts_one_open_per_key on public.ops_alerts (key) where resolved_at is null;
create index ops_alerts_opened_idx on public.ops_alerts (opened_at desc);

create trigger set_ops_issues_updated_at
  before update on public.ops_issues
  for each row execute function set_updated_at();
create trigger set_ops_alerts_updated_at
  before update on public.ops_alerts
  for each row execute function set_updated_at();

alter table public.ops_metrics enable row level security;
alter table public.ops_issues enable row level security;
alter table public.ops_alerts enable row level security;
revoke all on public.ops_metrics, public.ops_issues, public.ops_alerts from anon, authenticated;

-- The checks and the usage page read messages by time across all operators.
create index messages_created_idx on public.messages (created_at);

-- Adds a batch from the API's memory. Counters add up; a resolved issue that comes back
-- reopens and alerts again.
create or replace function public.ops_record(p_metrics jsonb, p_issues jsonb)
returns void
language sql
as $$
  insert into public.ops_metrics as m (bucket_start, name, label, count, total)
  select x.bucket_start, x.name, x.label, x.count, x.total
    from jsonb_to_recordset(p_metrics)
      as x(bucket_start timestamptz, name text, label text, count bigint, total double precision)
  on conflict (bucket_start, name, label) do update
    set count = m.count + excluded.count,
        total = m.total + excluded.total;

  insert into public.ops_issues as i
    (fingerprint, source, title, occurrences, sample, first_seen_at, last_seen_at)
  select x.fingerprint, x.source, x.title, x.count, x.sample, x.first_seen_at, x.last_seen_at
    from jsonb_to_recordset(p_issues)
      as x(fingerprint text, source text, title text, count bigint, sample jsonb,
           first_seen_at timestamptz, last_seen_at timestamptz)
  on conflict (fingerprint) do update
    set occurrences = i.occurrences + excluded.occurrences,
        title = excluded.title,
        sample = excluded.sample,
        last_seen_at = greatest(i.last_seen_at, excluded.last_seen_at),
        alerted_at = case when i.status = 'resolved' then null else i.alerted_at end,
        status = 'open',
        resolved_at = null;
$$;

-- Everything the 5-minute check and the admin Health page need, in one read.
-- p_degraded_marker / p_fallback_marker: fixed phrases in the "can't book online" and
-- "someone will text you back" texts (sms-templates.ts).
create or replace function public.ops_snapshot(p_degraded_marker text, p_fallback_marker text)
returns jsonb
language sql
stable
as $$
  with recent as (
    select distinct on (m.conversation_id) m.conversation_id, m.role, m.body, m.created_at
      from public.messages m
     where m.created_at > now() - interval '24 hours'
     order by m.conversation_id, m.created_at desc
  ),
  -- The caller wrote last, the assistant should have answered, and nobody owns the conversation.
  waiting as (
    select r.conversation_id, r.created_at
      from recent r
      join public.conversations c on c.id = r.conversation_id
      join public.operators o on o.id = c.operator_id
     where r.role = 'caller'
       and r.created_at < now() - interval '5 minutes'
       and c.status in ('active', 'awaiting_bot', 'awaiting_caller')
       and o.subscription_status in ('trialing', 'active')
       and o.overage_unpaid_invoice_id is null
       and o.twilio_number_e164 is not null
       and btrim(r.body) !~* '^(stop|stopall|unsubscribe|cancel|end|quit|optout|revoke|start|help)[.!]*$'
       and not exists (
         select 1 from public.escalations e
          where e.conversation_id = c.id and e.status = 'open')
       -- Over the plan limit or not paying: told once, then deliberately left alone.
       and not exists (
         select 1 from public.messages d
          where d.conversation_id = c.id and d.role = 'bot'
            and position(p_degraded_marker in d.body) > 0)
  ),
  stuck as (
    select w.source::text as source
      from public.webhook_events w
     where w.processed_at is null
       and w.created_at between now() - interval '24 hours' and now() - interval '10 minutes'
  ),
  sms as (
    select count(*) as sent,
           count(*) filter (where m.delivery_status in ('failed', 'undelivered')) as failed
      from public.messages m
     where m.created_at > now() - interval '1 hour'
       and m.twilio_message_sid is not null
       and m.role <> 'caller'
  ),
  http as (
    select bucket_start, left(label, 3) as class, count
      from public.ops_metrics
     where name = 'http' and bucket_start > now() - interval '24 hours'
  ),
  latency as (
    select label::int as le, sum(count) as n
      from public.ops_metrics
     where name = 'http.ms_le' and bucket_start > now() - interval '24 hours'
     group by 1
  ),
  latency_running as (
    select le, sum(n) over (order by le) as upto, sum(n) over () as n from latency
  ),
  jobs as (
    select split_part(label, ' ', 3) as path,
           max(bucket_start) as last_run_at,
           max(bucket_start) filter (where left(label, 3) = '2xx') as last_ok_at
      from public.ops_metrics
     where name = 'http' and split_part(label, ' ', 3) like '/v1/internal/%'
     group by 1
  )
  select jsonb_build_object(
    'callers_waiting', jsonb_build_object(
      'count', (select count(*) from waiting),
      'oldest_minutes', (select floor(extract(epoch from now() - min(created_at)) / 60) from waiting),
      'conversation_ids', (select coalesce(jsonb_agg(conversation_id), '[]'::jsonb)
                             from (select conversation_id from waiting order by created_at limit 5) w)),
    'assistant_failures_30m', (
      select count(distinct conversation_id) from public.messages
       where created_at > now() - interval '30 minutes' and role = 'bot'
         and position(p_fallback_marker in body) > 0),
    'webhooks_stuck', jsonb_build_object(
      'count', (select count(*) from stuck),
      'sources', (select coalesce(jsonb_agg(distinct source), '[]'::jsonb) from stuck)),
    'sms_1h', (select jsonb_build_object('sent', sent, 'failed', failed) from sms),
    'requests_15m', (
      select jsonb_build_object(
               'total', coalesce(sum(count), 0),
               'failed', coalesce(sum(count) filter (where class = '5xx'), 0))
        from http where bucket_start > now() - interval '15 minutes'),
    'requests_24h', (
      select jsonb_build_object(
               'total', coalesce(sum(count), 0),
               'failed', coalesce(sum(count) filter (where class = '5xx'), 0),
               'p95_ms', (select min(le) from latency_running where upto >= 0.95 * n))
        from http),
    'requests_hourly', (
      select coalesce(jsonb_agg(jsonb_build_object('hour', h, 'total', total, 'failed', failed) order by h), '[]'::jsonb)
        from (select date_trunc('hour', bucket_start) as h, sum(count) as total,
                     coalesce(sum(count) filter (where class = '5xx'), 0) as failed
                from http group by 1) x),
    'jobs', (select coalesce(jsonb_agg(to_jsonb(jobs)), '[]'::jsonb) from jobs),
    'metrics_since', (select min(bucket_start) from public.ops_metrics)
  );
$$;

-- Product usage over the last p_days (days run on Eastern time).
create or replace function public.ops_usage_report(p_days integer)
returns jsonb
language sql
stable
as $$
  with bounds as (
    select ((date_trunc('day', now() at time zone 'America/New_York')
             - make_interval(days => p_days - 1)) at time zone 'America/New_York') as since
  ),
  signups as (
    select o.id, o.subscription_status, o.stripe_subscription_id, o.twilio_number_e164,
           o.google_calendar_id, o.onboarding_completed_at,
           exists (select 1 from public.conversations c where c.operator_id = o.id) as has_caller,
           exists (select 1 from public.appointments a
                    where a.operator_id = o.id and a.status in ('confirmed', 'completed')) as has_booking
      from public.operators o, bounds where o.created_at >= bounds.since
  ),
  convos as (
    select c.id, c.operator_id, c.outcome, c.emergency_at,
           (c.started_at at time zone 'America/New_York')::date as day,
           exists (select 1 from public.messages m
                    where m.conversation_id = c.id and m.role = 'caller') as replied,
           exists (select 1 from public.appointments a
                    where a.conversation_id = c.id and a.status in ('confirmed', 'completed')) as booked,
           exists (select 1 from public.escalations e where e.conversation_id = c.id) as handed_over
      from public.conversations c, bounds where c.started_at >= bounds.since
  ),
  msgs as (
    select m.role, m.created_at, m.twilio_message_sid, m.delivery_status,
           lead(m.role) over w as next_role,
           lead(m.created_at) over w as next_at
      from public.messages m, bounds
     where m.created_at >= bounds.since
    window w as (partition by m.conversation_id order by m.created_at)
  ),
  replies as (
    select extract(epoch from next_at - created_at) as secs
      from msgs where role = 'caller' and next_role = 'bot'
  ),
  metrics as (
    select name, label, sum(count) as count, sum(total) as total
      from public.ops_metrics, bounds where bucket_start >= bounds.since
     group by 1, 2
  ),
  quiet as (
    select o.id, o.business_name, o.subscription_status::text as subscription_status,
           (select max(c.started_at) from public.conversations c where c.operator_id = o.id) as last_caller_at
      from public.operators o
      join public.twilio_numbers n on n.operator_id = o.id and n.purchased_at < now() - interval '3 days'
     where o.subscription_status in ('trialing', 'active')
       and not exists (select 1 from public.conversations c
                        where c.operator_id = o.id and c.last_message_at > now() - interval '7 days')
  )
  select jsonb_build_object(
    'days', p_days,
    'accounts', (
      select jsonb_build_object(
               'paying', count(*) filter (where subscription_status = 'active' and stripe_subscription_id is not null),
               'trialing', count(*) filter (where subscription_status = 'trialing'),
               'past_due', count(*) filter (where subscription_status = 'past_due'))
        from public.operators),
    'signup_steps', (
      select jsonb_build_object(
               'signed_up', count(*),
               'started_trial', count(*) filter (where subscription_status is not null),
               'got_number', count(*) filter (where twilio_number_e164 is not null),
               'connected_calendar', count(*) filter (where google_calendar_id is not null),
               'finished_setup', count(*) filter (where onboarding_completed_at is not null),
               'first_caller', count(*) filter (where has_caller),
               'first_booking', count(*) filter (where has_booking))
        from signups),
    'callers', (
      select jsonb_build_object(
               'calls_answered', coalesce((select sum(count) from metrics where name = 'http'
                                             and label = '2xx POST /webhooks/twilio/voice/:operatorId'), 0),
               'agreed_to_text', (select count(*) from public.sms_consents s, bounds
                                   where s.source = 'voice_ivr' and s.created_at >= bounds.since),
               'conversations', count(*),
               'replied', count(*) filter (where replied),
               'booked', count(*) filter (where booked),
               'handed_over', count(*) filter (where handed_over),
               'emergencies', count(*) filter (where emergency_at is not null),
               'out_of_scope', count(*) filter (where outcome = 'out_of_scope'),
               'spam', count(*) filter (where outcome = 'spam'),
               'active_operators', count(distinct operator_id))
        from convos),
    'reply_seconds', (
      select jsonb_build_object(
               'p50', percentile_cont(0.5) within group (order by secs),
               'p95', percentile_cont(0.95) within group (order by secs))
        from replies),
    'texts', (
      select jsonb_build_object(
               'sent', count(*),
               'failed', count(*) filter (where delivery_status in ('failed', 'undelivered')))
        from msgs where role <> 'caller' and twilio_message_sid is not null),
    'assistant', jsonb_build_object(
      'calls', coalesce((select sum(count) from metrics where name = 'ai'), 0),
      'failed', coalesce((select sum(count) from metrics where name = 'ai' and label = 'failed'), 0),
      'tokens_in', coalesce((select sum(total) from metrics where name = 'ai.tokens_in'), 0),
      'tokens_out', coalesce((select sum(total) from metrics where name = 'ai.tokens_out'), 0)),
    'daily', (
      select jsonb_agg(jsonb_build_object('day', d.day,
               'conversations', coalesce(x.conversations, 0), 'booked', coalesce(x.booked, 0)) order by d.day)
        from (select ((now() at time zone 'America/New_York')::date - g) as day
                from generate_series(0, p_days - 1) g) d
        left join (select day, count(*) as conversations, count(*) filter (where booked) as booked
                     from convos group by day) x using (day)),
    'quiet_operators', (
      select coalesce(jsonb_agg(to_jsonb(q) order by q.last_caller_at nulls first), '[]'::jsonb)
        from (select * from quiet order by last_caller_at nulls first limit 20) q)
  );
$$;

-- Supabase grants EXECUTE on public functions to anon and authenticated directly
-- (see 20261027000001).
revoke execute on function public.ops_record(jsonb, jsonb) from anon, authenticated, public;
revoke execute on function public.ops_snapshot(text, text) from anon, authenticated, public;
revoke execute on function public.ops_usage_report(integer) from anon, authenticated, public;
grant execute on function public.ops_record(jsonb, jsonb) to service_role;
grant execute on function public.ops_snapshot(text, text) to service_role;
grant execute on function public.ops_usage_report(integer) to service_role;
