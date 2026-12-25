'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';

import { publicEnv } from '../../lib/env';
import { getSupabaseBrowserClient } from '../../lib/supabase/browser';

type Action = 'booked' | 'rejected' | 'spam' | 'assistant';

const CLOSE_OPTIONS: ReadonlyArray<{ action: Action; label: string }> = [
  { action: 'booked', label: 'Close: job booked' },
  { action: 'rejected', label: 'Close: no job' },
  { action: 'spam', label: 'Close: spam' },
];

/** Shown while the assistant has handed the conversation to the operator. */
export function HandoffActions({
  conversationId,
  callerPhone,
}: {
  conversationId: string;
  callerPhone: string;
}): JSX.Element {
  const router = useRouter();
  const [busy, setBusy] = useState<Action | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function run(action: Action): Promise<void> {
    setBusy(action);
    setError(null);
    try {
      const { data } = await getSupabaseBrowserClient().auth.getSession();
      const token = data.session?.access_token;
      const path = action === 'assistant' ? 'return-to-assistant' : 'resolve';
      const res = await fetch(`${publicEnv.NEXT_PUBLIC_API_URL}/v1/conversations/${conversationId}/${path}`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          ...(token ? { authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify(action === 'assistant' ? {} : { outcome: action }),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { detail?: string };
        throw new Error(body.detail ?? `Failed (${res.status})`);
      }
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong');
    } finally {
      setBusy(null);
    }
  }

  const button =
    'rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-ink hover:bg-slate-50 disabled:opacity-50';

  return (
    <section className="rounded-lg border border-amber-300 bg-amber-50 p-4">
      <h2 className="text-sm font-semibold text-ink">This caller is waiting for you</h2>
      <p className="mt-1 text-sm text-ink">
        The assistant has stopped replying.{' '}
        <a href={`tel:${callerPhone}`} className="text-accent">
          Call {callerPhone}
        </a>
        , then close the conversation. If you let the assistant take over again, it answers
        the next time they text.
      </p>
      <div className="mt-3 flex flex-wrap gap-2">
        {CLOSE_OPTIONS.map((o) => (
          <button key={o.action} type="button" disabled={busy !== null} onClick={() => void run(o.action)} className={button}>
            {o.label}
          </button>
        ))}
        <button type="button" disabled={busy !== null} onClick={() => void run('assistant')} className={button}>
          Let the assistant take over
        </button>
      </div>
      {error ? <p className="mt-2 text-sm text-red-600">{error}</p> : null}
    </section>
  );
}
