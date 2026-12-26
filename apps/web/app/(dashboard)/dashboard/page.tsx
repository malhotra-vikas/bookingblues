import Link from 'next/link';

import { AppointmentActions } from '../../../components/dashboard/AppointmentActions';
import { AutoRefresh } from '../../../components/dashboard/AutoRefresh';
import { PeriodSelector } from '../../../components/dashboard/PeriodSelector';
import { ResolveConversationButton } from '../../../components/dashboard/ResolveConversationButton';
import { TrialBanner } from '../../../components/TrialBanner';
import { ApiError, apiAsUser } from '../../../lib/api';
import { BRAND, DEPOSITS_ENABLED } from '../../../lib/brand';

interface Metrics {
  conversations: { total: number; booked: number; out_of_scope: number; escalated: number; active: number };
  appointments: { total: number; confirmed: number; completed: number; cancelled: number };
  fee_revenue_cents: number;
  subscription_status: string | null;
  trial_ends_at: string | null;
  subscription_cancel_at: string | null;
  approval_pending?: boolean;
  timezone: string;
  month_start_iso: string;
  usage: Usage;
}
/** Plan usage: UNIQUE PEOPLE the AI talked to this monthly window (API field names kept). */
interface Usage {
  conversations_used: number;
  conversations_limit: number | null;
  /** 'block' = Solo stops new people at the limit; 'overage' = plans that bill for extras. */
  policy?: 'block' | 'overage' | null;
  /** The 30-person free-trial cap applies instead of the plan limit. */
  trial?: boolean;
  period_start: string;
  period_end: string | null;
}
interface Conversation {
  id: string;
  caller_phone_e164: string;
  status: string;
  outcome: string | null;
  last_message_at: string | null;
  started_at: string;
  emergency_at: string | null;
  emergency_handled_at: string | null;
}
interface Appointment {
  id: string;
  caller_name: string;
  caller_phone_e164: string;
  caller_email: string | null;
  job_summary: string;
  scheduled_for_start: string;
  scheduled_for_end: string;
  status: string;
  fee_status: string;
  fee_cents: number | null;
  collect_payment_on_site: boolean;
  /** Intake answers (Insurance Agencies), decrypted by the API. Null for trades. */
  intake_answers?: ReadonlyArray<{ label: string; value: string }> | null;
}

function formatDollars(cents: number): string {
  return `$${(cents / 100).toFixed(2)}`;
}
function formatE164(e164: string): string {
  const m = e164.match(/^\+1(\d{3})(\d{3})(\d{4})$/);
  return m ? `(${m[1]}) ${m[2]}-${m[3]}` : e164;
}
function relativeTime(iso: string | null): string {
  if (!iso) return '—';
  const ms = Date.now() - new Date(iso).getTime();
  const min = Math.round(ms / 60_000);
  if (min < 1) return 'just now';
  if (min < 60) return `${min} min ago`;
  const hr = Math.round(min / 60);
  if (hr < 24) return `${hr} hr ago`;
  const days = Math.round(hr / 24);
  if (days < 7) return `${days} day${days === 1 ? '' : 's'} ago`;
  return new Date(iso).toLocaleDateString();
}
// Server component: without an explicit timeZone this renders in the server's
// zone (UTC on Railway), so a 9am Eastern job showed as 1pm.
function formatAppointmentTime(iso: string, timeZone: string | undefined): string {
  return new Date(iso).toLocaleString('en-US', {
    ...(timeZone ? { timeZone } : {}),
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

async function safeFetch<T>(path: string): Promise<T | { error: string }> {
  try {
    const r = await apiAsUser<T>(path);
    if (r === null) return { error: 'not_authenticated' };
    return r;
  } catch (err) {
    if (err instanceof ApiError) return { error: err.message };
    return { error: 'unexpected' };
  }
}

const PERIOD_LABEL: Record<string, string> = {
  month: 'this month',
  quarter: 'this quarter',
  year: 'this year',
  custom: 'custom range',
};

export default async function DashboardPage({
  searchParams,
}: {
  searchParams: Promise<{ period?: string; from?: string; to?: string; subscription?: string }>;
}): Promise<JSX.Element> {
  const sp = await searchParams;
  const period = ['month', 'quarter', 'year', 'custom'].includes(sp.period ?? '')
    ? (sp.period as string)
    : 'month';
  const qs = new URLSearchParams({ period });
  if (period === 'custom') {
    if (sp.from) qs.set('from', sp.from);
    if (sp.to) qs.set('to', sp.to);
  }

  const [metricsR, conversationsR, appointmentsR] = await Promise.all([
    safeFetch<Metrics>(`/v1/dashboard/metrics?${qs.toString()}`),
    safeFetch<{ data: Conversation[] }>('/v1/conversations'),
    safeFetch<{ data: Appointment[] }>('/v1/appointments'),
  ]);

  const noOperator =
    'error' in metricsR &&
    (metricsR.error.toLowerCase().includes('operator') || metricsR.error === 'Operator not found');

  if (noOperator) {
    return (
      <div className="space-y-4">
        <h1 className="text-2xl font-semibold dark:text-slate-100">Welcome to Randy&apos;s Wrench</h1>
        <p className="text-muted dark:text-slate-400">You haven&apos;t finished setup yet.</p>
        <Link
          href="/onboarding"
          className="inline-block rounded-md bg-accent px-4 py-2 text-white no-underline"
        >
          Start onboarding →
        </Link>
      </div>
    );
  }

  const hasMetrics = !('error' in metricsR);
  const operatorTz = 'error' in metricsR ? undefined : metricsR.timezone;

  return (
    <div className="space-y-8">
      <header className="flex items-end justify-between">
        <div>
          <h1 className="text-2xl font-semibold dark:text-slate-100">Dashboard</h1>
          {hasMetrics && (
            <p className="text-xs text-muted dark:text-slate-400 mt-1 flex items-center gap-2">
              <span>Stats for {PERIOD_LABEL[period]}</span>
              <span aria-hidden>·</span>
              <AutoRefresh />
            </p>
          )}
        </div>
        {hasMetrics ? (
          <div className="flex flex-col items-end gap-2">
            <TrialBanner
              status={metricsR.subscription_status}
              trialEndsAt={metricsR.trial_ends_at}
              cancelAt={metricsR.subscription_cancel_at}
              justSubscribed={sp.subscription === 'success'}
              approvalPending={metricsR.approval_pending === true}
            />
            <PeriodSelector />
          </div>
        ) : null}
      </header>

      {'error' in metricsR ? (
        <p className="text-sm text-red-600">Couldn&apos;t load metrics: {metricsR.error}</p>
      ) : (
        <section className={`grid grid-cols-2 gap-3 ${DEPOSITS_ENABLED ? 'sm:grid-cols-4' : 'sm:grid-cols-3'}`}>
          <Stat
            label="Conversations"
            value={metricsR.conversations.total}
            sublabel={`${metricsR.conversations.active} active · ${metricsR.conversations.escalated} escalated`}
            tone="default"
          />
          <Stat
            label="Booked"
            value={metricsR.conversations.booked}
            sublabel={metricsR.conversations.total > 0
              ? `${Math.round((metricsR.conversations.booked / metricsR.conversations.total) * 100)}% conversion`
              : 'no conversions yet'}
            tone="success"
          />
          <Stat
            label="Appointments"
            value={metricsR.appointments.total}
            sublabel={`${metricsR.appointments.confirmed} confirmed · ${metricsR.appointments.completed} done`}
            tone="info"
          />
          {DEPOSITS_ENABLED || metricsR.fee_revenue_cents > 0 ? (
            <Stat
              label="Fees collected"
              value={formatDollars(metricsR.fee_revenue_cents)}
              sublabel={metricsR.fee_revenue_cents === 0 ? 'enable in settings' : 'this month'}
              tone="accent"
            />
          ) : null}
        </section>
      )}

      {hasMetrics ? <UsageMeter usage={metricsR.usage} /> : null}

      <section>
        <div className="flex items-baseline justify-between gap-4 mb-3">
          <h2 className="text-lg font-semibold dark:text-slate-100">Recent conversations</h2>
          <Link href="/conversations" className="ml-auto text-sm text-accent">
            See all
          </Link>
          {hasMetrics && metricsR.conversations.escalated > 0 && (
            <span className="text-xs text-red-700 dark:text-red-400">
              {metricsR.conversations.escalated} waiting for you
            </span>
          )}
        </div>
        {'error' in conversationsR ? (
          <p className="text-sm text-red-600">Couldn&apos;t load: {conversationsR.error}</p>
        ) : conversationsR.data.length === 0 ? (
          <EmptyState
            title="No conversations yet"
            body="Your first missed call will show up here. Forward your business line in the last step of onboarding to get going."
            cta={{ href: '/onboarding', label: 'Finish onboarding →' }}
          />
        ) : (
          <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-700">
            <table className="min-w-full text-sm">
              <thead className="bg-slate-50 dark:bg-slate-800 text-xs uppercase tracking-wide text-muted dark:text-slate-400">
                <tr>
                  <th className="px-3 py-2 text-left">Caller</th>
                  <th className="px-3 py-2 text-left">Status</th>
                  <th className="px-3 py-2 text-left">Outcome</th>
                  <th className="px-3 py-2 text-left">Last message</th>
                  <th className="px-3 py-2 text-left"></th>
                </tr>
              </thead>
              <tbody className="dark:text-slate-200">
                {conversationsR.data.slice(0, 10).map((c) => (
                  <tr key={c.id} className="border-t border-slate-100 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/50">
                    <td className="px-3 py-2 font-mono">
                      <Link
                        href={`/conversations/${c.id}`}
                        className="text-accent dark:text-accent-light no-underline hover:underline"
                      >
                        {formatE164(c.caller_phone_e164)}
                      </Link>
                    </td>
                    <td className="px-3 py-2"><StatusBadge status={c.status} /></td>
                    <td className="px-3 py-2 text-muted dark:text-slate-400">{c.outcome ?? '—'}</td>
                    <td className="px-3 py-2 text-muted dark:text-slate-400 whitespace-nowrap">
                      {relativeTime(c.last_message_at)}
                    </td>
                    <td className="px-3 py-2 whitespace-nowrap">
                      {c.status === 'escalated' ? (
                        <Link href={`/conversations/${c.id}`} className="text-xs font-medium text-red-700 dark:text-red-400">
                          Needs you
                        </Link>
                      ) : c.emergency_at && !c.emergency_handled_at ? (
                        <Link href={`/conversations/${c.id}`} className="mr-2 text-xs font-medium text-red-700 dark:text-red-400">
                          Emergency
                        </Link>
                      ) : null}
                      <ResolveConversationButton conversationId={c.id} status={c.status} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {'error' in appointmentsR ? (
        <section>
          <h2 className="text-lg font-semibold dark:text-slate-100 mb-3">Appointments</h2>
          <p className="text-sm text-red-600">Couldn&apos;t load: {appointmentsR.error}</p>
        </section>
      ) : appointmentsR.data.length === 0 ? (
        <section>
          <h2 className="text-lg font-semibold dark:text-slate-100 mb-3">Upcoming appointments</h2>
          <EmptyState
            title="No appointments yet"
            body="Once the AI books a job for you, it will show up here with caller details and a one-tap call link."
          />
        </section>
      ) : (
        (() => {
          // Cancelled appointments get their own section, past or future, so a
          // cancelled booking never reads as upcoming (prod 2026-11-09). The
          // rest split by whether the visit is still ahead of now. Upcoming:
          // soonest first. Past and cancelled: most recent first.
          const now = Date.now();
          const active = appointmentsR.data.filter((a) => a.status !== 'cancelled');
          const cancelled = appointmentsR.data
            .filter((a) => a.status === 'cancelled')
            .sort((x, y) => +new Date(y.scheduled_for_start) - +new Date(x.scheduled_for_start));
          const upcoming = active
            .filter((a) => new Date(a.scheduled_for_start).getTime() >= now)
            .sort((x, y) => +new Date(x.scheduled_for_start) - +new Date(y.scheduled_for_start));
          const past = active
            .filter((a) => new Date(a.scheduled_for_start).getTime() < now)
            .sort((x, y) => +new Date(y.scheduled_for_start) - +new Date(x.scheduled_for_start));
          return (
            <>
              <AppointmentsTable
                title="Upcoming appointments"
                rows={upcoming}
                timeZone={operatorTz}
                emptyBody="No upcoming appointments. New bookings the AI makes will appear here."
              />
              {past.length > 0 ? <AppointmentsTable title="Past appointments" rows={past} timeZone={operatorTz} muted /> : null}
              {cancelled.length > 0 ? (
                <AppointmentsTable title="Cancelled appointments" rows={cancelled} timeZone={operatorTz} muted />
              ) : null}
            </>
          );
        })()
      )}
    </div>
  );
}

function AppointmentsTable({
  title,
  rows,
  emptyBody,
  muted,
  timeZone,
}: {
  title: string;
  rows: Appointment[];
  timeZone: string | undefined;
  emptyBody?: string;
  muted?: boolean;
}): JSX.Element {
  const showFee = DEPOSITS_ENABLED || rows.some((a) => a.fee_cents != null || a.collect_payment_on_site);
  return (
    <section className={muted ? 'opacity-90' : undefined}>
      <h2 className="text-lg font-semibold dark:text-slate-100 mb-3">
        {title}
        {rows.length > 0 ? <span className="ml-2 text-sm font-normal text-muted">({rows.length})</span> : null}
      </h2>
      {rows.length === 0 ? (
        emptyBody ? <EmptyState title="Nothing here yet" body={emptyBody} /> : null
      ) : (
        <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-700">
          <table className="min-w-full text-sm">
            <thead className="bg-slate-50 dark:bg-slate-800 text-xs uppercase tracking-wide text-muted dark:text-slate-400">
              <tr>
                <th className="px-3 py-2 text-left">When</th>
                <th className="px-3 py-2 text-left">Caller</th>
                <th className="px-3 py-2 text-left">Job</th>
                <th className="px-3 py-2 text-left">Status</th>
                {showFee ? <th className="px-3 py-2 text-left">Fee</th> : null}
                <th className="px-3 py-2 text-left"></th>
              </tr>
            </thead>
            <tbody className="dark:text-slate-200">
              {rows.map((a) => (
                <tr key={a.id} className="border-t border-slate-100 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/50">
                  <td className="px-3 py-2 whitespace-nowrap">{formatAppointmentTime(a.scheduled_for_start, timeZone)}</td>
                  <td className="px-3 py-2">
                    <div className="font-medium">{a.caller_name}</div>
                    <div className="flex items-center gap-2 text-xs text-muted dark:text-slate-400">
                      <a href={`tel:${a.caller_phone_e164}`} className="text-accent dark:text-accent-light font-mono no-underline hover:underline">
                        {formatE164(a.caller_phone_e164)}
                      </a>
                      {a.caller_email && (
                        <a href={`mailto:${a.caller_email}`} className="text-accent dark:text-accent-light no-underline hover:underline">
                          email
                        </a>
                      )}
                    </div>
                  </td>
                  <td className="px-3 py-2 max-w-md">
                    <div className="truncate">{a.job_summary}</div>
                    {a.intake_answers && a.intake_answers.length > 0 ? (
                      <details className="mt-1 text-xs">
                        <summary className="cursor-pointer text-accent dark:text-accent-light">
                          Intake answers
                        </summary>
                        <dl className="mt-1 grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 text-muted dark:text-slate-400">
                          {a.intake_answers.map((r) => (
                            <div key={r.label} className="contents">
                              <dt className="font-medium text-ink dark:text-slate-200">{r.label}</dt>
                              <dd className="whitespace-normal break-words">{r.value}</dd>
                            </div>
                          ))}
                        </dl>
                      </details>
                    ) : null}
                  </td>
                  <td className="px-3 py-2"><StatusBadge status={a.status} /></td>
                  {showFee ? (
                  <td className="px-3 py-2 whitespace-nowrap">
                    {a.collect_payment_on_site ? (
                      <span className="flex items-center gap-1.5">
                        {a.fee_cents != null ? (
                          <span className="font-medium">{formatDollars(a.fee_cents)}</span>
                        ) : null}
                        <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-800">
                          collect on site
                        </span>
                      </span>
                    ) : a.fee_cents != null && a.fee_status !== 'none' ? (
                      <span className="flex items-center gap-1.5">
                        <span className="font-medium">{formatDollars(a.fee_cents)}</span>
                        <FeeBadge status={a.fee_status} />
                      </span>
                    ) : (
                      <FeeBadge status={a.fee_status} />
                    )}
                  </td>
                  ) : null}
                  <td className="px-3 py-2 whitespace-nowrap">
                    <AppointmentActions
                      appointmentId={a.id}
                      callerName={a.caller_name}
                      when={formatAppointmentTime(a.scheduled_for_start, timeZone)}
                      status={a.status}
                      upcoming={new Date(a.scheduled_for_start).getTime() > Date.now()}
                      paidCents={a.fee_status === 'paid' ? a.fee_cents : null}
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

function UsageMeter({
  usage,
}: {
  usage: Usage;
}): JSX.Element {
  const { conversations_used: used, conversations_limit: limit, period_end, policy, trial } = usage;
  const pct = limit && limit > 0 ? Math.min(100, Math.round((used / limit) * 100)) : null;
  const atLimit = limit != null && used >= limit;
  const over = limit != null && used > limit;
  const warn = pct != null && pct >= 80 && !atLimit;
  // A trial's cap lifts when the trial ends, not at the window reset.
  const renews = period_end && !trial ? new Date(period_end).toLocaleDateString() : null;
  const blocked = atLimit && policy === 'block';

  let note: string;
  if (limit == null) note = 'People the AI talked to this period.';
  else if (trial && atLimit)
    note = `Free-trial limit reached — new callers get a “we’ll call you back” text instead of the AI. End your trial (top of the page) to start your plan and unlock its full limit.`;
  else if (trial) note = `Your free trial includes ${limit} people. Ending the trial early unlocks your plan’s full limit.`;
  else if (blocked)
    note = 'Limit reached — new callers get a “we’ll call you back” text instead of the AI.';
  else if (over && policy === 'overage')
    note = `${used - limit} over your plan — extra people are billed on your next invoice.`;
  else if (atLimit) note = 'You’ve used all the people included in your plan.';
  else note = `${pct}% of your plan used.`;

  const valueClass = atLimit
    ? 'text-red-600 dark:text-red-400'
    : warn
      ? 'text-amber-600 dark:text-amber-400'
      : 'text-ink dark:text-slate-100';
  const barClass = atLimit ? 'bg-red-500' : warn ? 'bg-amber-500' : 'bg-accent';

  return (
    <section className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-4">
      <div className="flex items-baseline justify-between">
        <span className="text-sm font-medium text-ink dark:text-slate-100">
          People the AI talked to this month
        </span>
        <span className={`text-sm font-semibold ${valueClass}`}>
          {used}
          {limit != null ? ` / ${limit}` : ''}
        </span>
      </div>
      {pct != null ? (
        <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
          <span className={`block h-full rounded-full ${barClass}`} style={{ width: `${pct}%` }} />
        </div>
      ) : null}
      <p className="mt-2 text-[11px] text-muted dark:text-slate-400">
        {note}
        {renews ? ` Resets ${renews}.` : ''}
        {blocked && !trial ? (
          <>
            {' '}
            <a href={`mailto:${BRAND.supportEmail}`} className="underline text-accent">
              Need more? Email us
            </a>
          </>
        ) : null}
      </p>
    </section>
  );
}

function Stat({
  label,
  value,
  sublabel,
  tone,
}: {
  label: string;
  value: string | number;
  sublabel?: string;
  tone: 'default' | 'success' | 'info' | 'accent';
}): JSX.Element {
  const bar = {
    default: 'bg-slate-300',
    success: 'bg-emerald-500',
    info: 'bg-blue-500',
    accent: 'bg-brand-sheen',
  }[tone];
  return (
    <div className="card-lift relative rounded-2xl border border-slate-200/70 dark:border-slate-700 bg-white/80 dark:bg-slate-900/80 backdrop-blur shadow-card p-5 overflow-hidden">
      <span className={`absolute top-0 left-0 right-0 h-1 ${bar}`} />
      <div className="text-[11px] text-muted dark:text-slate-400 uppercase tracking-wide font-medium">{label}</div>
      <div className="font-display text-3xl font-bold text-ink dark:text-slate-100 tracking-tight mt-1">{value}</div>
      {sublabel ? <div className="text-[11px] text-muted dark:text-slate-400 mt-1">{sublabel}</div> : null}
    </div>
  );
}

function StatusBadge({ status }: { status: string }): JSX.Element {
  const cls: Record<string, string> = {
    completed: 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-900',
    escalated: 'bg-red-50 text-red-700 border-red-200 dark:bg-red-950/40 dark:text-red-300 dark:border-red-900',
    confirmed: 'bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950/40 dark:text-blue-300 dark:border-blue-900',
    cancelled: 'bg-slate-100 text-slate-600 border-slate-200 dark:bg-slate-800 dark:text-slate-400 dark:border-slate-700',
    awaiting_bot: 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-900',
    awaiting_caller: 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-900',
    active: 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-900',
    abandoned: 'bg-slate-100 text-slate-600 border-slate-200 dark:bg-slate-800 dark:text-slate-400 dark:border-slate-700',
  };
  const c = cls[status] ?? 'bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700';
  return (
    <span className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-medium ${c}`}>
      {status}
    </span>
  );
}

function FeeBadge({ status }: { status: string }): JSX.Element {
  if (status === 'none') return <span className="text-xs text-muted dark:text-slate-500">—</span>;
  const cls: Record<string, string> = {
    paid: 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-900',
    pending: 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-900',
    refunded: 'bg-slate-100 text-slate-600 border-slate-200 dark:bg-slate-800 dark:text-slate-400 dark:border-slate-700',
    expired: 'bg-red-50 text-red-700 border-red-200 dark:bg-red-950/40 dark:text-red-300 dark:border-red-900',
  };
  const c = cls[status] ?? 'bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700';
  return (
    <span className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-medium ${c}`}>
      {status}
    </span>
  );
}

function EmptyState({
  title,
  body,
  cta,
}: {
  title: string;
  body: string;
  cta?: { href: string; label: string };
}): JSX.Element {
  return (
    <div className="rounded-lg border border-dashed border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 p-8 text-center">
      <p className="text-sm font-medium text-ink dark:text-slate-100">{title}</p>
      <p className="text-sm text-muted dark:text-slate-400 mt-1 max-w-md mx-auto">{body}</p>
      {cta && (
        <Link href={cta.href} className="inline-block mt-4 text-sm text-accent dark:text-accent-light no-underline hover:underline">
          {cta.label}
        </Link>
      )}
    </div>
  );
}
