import Link from 'next/link';

import { AutoRefresh } from '../../../components/dashboard/AutoRefresh';
import { ApiError, apiAsUser } from '../../../lib/api';
import {
  type Conversation,
  conversationLabel,
  formatPhone,
  hasOpenEmergency,
} from '../../../lib/conversations';

interface Page {
  data: Conversation[];
  next_cursor: string | null;
}

function when(iso: string | null, timeZone: string | undefined): string {
  if (!iso) return '';
  return new Date(iso).toLocaleString('en-US', {
    ...(timeZone ? { timeZone } : {}),
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

export default async function ConversationsPage({
  searchParams,
}: {
  searchParams: Promise<{ show?: string; cursor?: string }>;
}): Promise<JSX.Element> {
  const { show, cursor } = await searchParams;
  const needsYou = show === 'needs_you';
  const qs = new URLSearchParams({
    ...(needsYou ? { needs_you: 'true' } : {}),
    ...(cursor ? { cursor } : {}),
  });

  const [pageR, operatorR] = await Promise.allSettled([
    apiAsUser<Page>(`/v1/conversations?${qs.toString()}`),
    apiAsUser<{ timezone: string }>('/v1/operators/me'),
  ]);
  const page = pageR.status === 'fulfilled' ? pageR.value : null;
  const error =
    pageR.status === 'rejected' && pageR.reason instanceof ApiError
      ? pageR.reason.message
      : 'Please try again.';
  const tz = operatorR.status === 'fulfilled' ? operatorR.value?.timezone : undefined;

  const tab = (active: boolean): string =>
    `rounded-md px-3 py-1.5 text-sm font-medium no-underline ${
      active ? 'bg-accent text-white' : 'border border-slate-300 bg-white text-ink hover:bg-slate-50'
    }`;
  const older = new URLSearchParams({
    ...(needsYou ? { show: 'needs_you' } : {}),
    cursor: page?.next_cursor ?? '',
  });

  return (
    <div className="space-y-4">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold dark:text-slate-100">Conversations</h1>
          <p className="mt-1 text-sm text-muted">Open any of them to read it or text the caller yourself.</p>
        </div>
        <AutoRefresh />
      </header>

      <nav className="flex gap-2" aria-label="Filter conversations">
        <Link href="/conversations" className={tab(!needsYou)}>
          All
        </Link>
        <Link href="/conversations?show=needs_you" className={tab(needsYou)}>
          Needs you
        </Link>
      </nav>

      {!page ? (
        <p className="text-sm text-red-600">Couldn&apos;t load your conversations. {error}</p>
      ) : page.data.length === 0 ? (
        <p className="rounded-lg border border-dashed border-slate-300 bg-slate-50 p-8 text-center text-sm text-muted">
          {needsYou ? 'Nobody is waiting for you.' : 'No conversations here yet.'}
        </p>
      ) : (
        <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200 bg-white">
          {page.data.map((c) => (
            <li key={c.id}>
              <Link
                href={`/conversations/${c.id}`}
                className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-3 text-sm text-ink no-underline hover:bg-slate-50"
              >
                <span className="font-medium">{formatPhone(c.caller_phone_e164)}</span>
                {hasOpenEmergency(c) ? (
                  <span className="rounded-full bg-red-600 px-2 py-0.5 text-xs font-medium text-white">
                    Emergency
                  </span>
                ) : null}
                <span className={c.status === 'escalated' ? 'font-medium text-red-700' : 'text-muted'}>
                  {c.status === 'escalated' ? 'Needs you' : conversationLabel(c.outcome ?? c.status)}
                </span>
                <span className="ml-auto whitespace-nowrap text-xs text-muted">
                  {when(c.last_message_at, tz)}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}

      {page?.next_cursor ? (
        <Link href={`/conversations?${older.toString()}`} className="text-sm text-accent">
          Older conversations
        </Link>
      ) : null}
    </div>
  );
}
