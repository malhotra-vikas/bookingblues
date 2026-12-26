import type { Metadata } from 'next';
import Link from 'next/link';

import { StatTile } from '../../../../components/admin/StatTile';
import { TimeBars } from '../../../../components/admin/TimeBars';
import { easternDateTime, shortDay } from '../../../../lib/admin-time';
import { apiAsUser } from '../../../../lib/api';

export const metadata: Metadata = {
  title: 'Usage — Admin',
  robots: { index: false, follow: false },
};

interface UsageReport {
  accounts: { paying: number; trialing: number; past_due: number };
  signup_steps: {
    signed_up: number;
    started_trial: number;
    got_number: number;
    connected_calendar: number;
    finished_setup: number;
    first_caller: number;
    first_booking: number;
  };
  callers: {
    calls_answered: number;
    agreed_to_text: number;
    conversations: number;
    replied: number;
    booked: number;
    handed_over: number;
    emergencies: number;
    out_of_scope: number;
    spam: number;
    active_operators: number;
  };
  reply_seconds: { p50: number | null; p95: number | null };
  texts: { sent: number; failed: number };
  assistant: { calls: number; failed: number; tokens_in: number; tokens_out: number };
  daily: Array<{ day: string; conversations: number; booked: number }>;
  quiet_operators: Array<{
    id: string;
    business_name: string;
    subscription_status: string;
    last_caller_at: string | null;
  }>;
}

const PERIODS = [7, 30, 90];

export default async function AdminUsagePage({
  searchParams,
}: {
  searchParams: Promise<{ days?: string }>;
}): Promise<JSX.Element> {
  const requested = Number((await searchParams).days);
  const days = PERIODS.includes(requested) ? requested : 30;
  const report = await apiAsUser<UsageReport>(`/v1/admin/ops/usage?days=${days}`).catch(() => null);

  return (
    <section className="space-y-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold dark:text-slate-100">Usage</h1>
        <nav aria-label="Period" className="flex gap-1 text-sm">
          {PERIODS.map((p) => (
            <Link
              key={p}
              href={`/admin/usage?days=${p}`}
              aria-current={p === days ? 'page' : undefined}
              className={`rounded-md px-3 py-1.5 no-underline ${
                p === days ? 'bg-accent text-white' : 'text-muted hover:text-ink dark:text-slate-400'
              }`}
            >
              {p} days
            </Link>
          ))}
        </nav>
      </div>
      {report ? (
        <Report report={report} />
      ) : (
        <p className="text-sm text-muted dark:text-slate-400">Couldn&apos;t load usage. Check the Health page.</p>
      )}
    </section>
  );
}

function Report({ report }: { report: UsageReport }): JSX.Element {
  const { accounts, signup_steps: signup, callers, texts, assistant } = report;
  return (
    <>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <StatTile label="Paying contractors" value={accounts.paying} note={`${accounts.trialing} more on trial`} />
        <StatTile label="Contractors with a caller" value={callers.active_operators} note="in this period" />
        <StatTile label="Jobs booked" value={callers.booked} note={`${percent(callers.booked, callers.replied)} of callers who replied`} />
        <StatTile
          label="Typical reply time"
          value={seconds(report.reply_seconds.p50)}
          note={`95% within ${seconds(report.reply_seconds.p95)}`}
        />
      </div>

      <div className="space-y-3">
        <h2 className="text-lg font-semibold dark:text-slate-100">Conversations by day</h2>
        <TimeBars
          bars={report.daily.map((d) => ({ label: shortDay(d.day), total: d.conversations, part: d.booked }))}
          totalName="Conversations"
          partName="Booked"
          periodName="Day"
        />
      </div>

      <div className="grid gap-8 lg:grid-cols-2">
        <Steps
          title="From missed call to booked job"
          steps={[
            ['Calls answered', callers.calls_answered],
            ['Agreed to a text', callers.agreed_to_text],
            ['Conversations started', callers.conversations],
            ['Caller replied', callers.replied],
            ['Job booked', callers.booked],
          ]}
          note="Conversations can outnumber calls, because some people text the number without calling."
        />
        <Steps
          title="New signups"
          steps={[
            ['Signed up', signup.signed_up],
            ['Started a trial', signup.started_trial],
            ['Got a number', signup.got_number],
            ['Connected a calendar', signup.connected_calendar],
            ['Finished setup', signup.finished_setup],
            ['Had a first caller', signup.first_caller],
            ['Booked a first job', signup.first_booking],
          ]}
          note="Everyone who signed up in this period, and how far they have got."
        />
      </div>

      <div className="space-y-3">
        <h2 className="text-lg font-semibold dark:text-slate-100">How conversations went</h2>
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <StatTile label="Handed to the contractor" value={callers.handed_over} note={`${percent(callers.handed_over, callers.conversations)} of conversations`} />
          <StatTile label="Emergencies" value={callers.emergencies} />
          <StatTile label="Outside their trade" value={callers.out_of_scope} />
          <StatTile label="Spam" value={callers.spam} />
          <StatTile label="Texts sent" value={texts.sent.toLocaleString('en-US')} note={`${texts.failed} not delivered`} />
          <StatTile label="Assistant calls" value={assistant.calls.toLocaleString('en-US')} note={`${assistant.failed} failed`} />
          <StatTile
            label="AI tokens"
            value={(assistant.tokens_in + assistant.tokens_out).toLocaleString('en-US', { notation: 'compact' })}
            note={`${assistant.tokens_out.toLocaleString('en-US', { notation: 'compact' })} written by the assistant`}
          />
          <StatTile label="Past due" value={accounts.past_due} alert={accounts.past_due > 0} />
        </div>
      </div>

      <div className="space-y-3">
        <h2 className="text-lg font-semibold dark:text-slate-100">No callers in 7 days ({report.quiet_operators.length})</h2>
        <p className="text-sm text-muted dark:text-slate-400">
          These contractors have a number but nobody is reaching it. Call forwarding is usually off.
        </p>
        <ul className="divide-y divide-slate-200 text-sm dark:divide-slate-800 dark:text-slate-200">
          {report.quiet_operators.map((o) => (
            <li key={o.id} className="flex justify-between gap-4 py-2">
              <Link href={`/admin/operators/${o.id}`}>{o.business_name}</Link>
              <span className="text-muted dark:text-slate-400">
                {o.subscription_status},{' '}
                {o.last_caller_at ? `last caller ${easternDateTime(o.last_caller_at)}` : 'never had a caller'}
              </span>
            </li>
          ))}
        </ul>
      </div>
    </>
  );
}

function Steps({
  title,
  steps,
  note,
}: {
  title: string;
  steps: ReadonlyArray<readonly [string, number]>;
  note: string;
}): JSX.Element {
  const max = Math.max(1, ...steps.map(([, n]) => n));
  return (
    <div>
      <h2 className="text-lg font-semibold dark:text-slate-100">{title}</h2>
      <dl className="mt-3 space-y-2 text-sm dark:text-slate-200">
        {steps.map(([label, n]) => (
          <div key={label} className="grid grid-cols-[10rem_1fr_3rem] items-center gap-3">
            <dt>{label}</dt>
            <dd aria-hidden className="h-3">
              <div className="h-3 rounded-r bg-accent dark:bg-accent-glow" style={{ width: `${(n / max) * 100}%` }} />
            </dd>
            <dd className="text-right font-medium tabular-nums">{n.toLocaleString('en-US')}</dd>
          </div>
        ))}
      </dl>
      <p className="mt-3 text-xs text-muted dark:text-slate-400">{note}</p>
    </div>
  );
}

function percent(part: number, whole: number): string {
  return whole === 0 ? '0%' : `${Math.round((part / whole) * 100)}%`;
}

function seconds(value: number | null): string {
  if (value === null) return '–';
  return value < 90 ? `${Math.round(value)} s` : `${Math.round(value / 60)} min`;
}
