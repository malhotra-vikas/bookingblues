'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';

import { publicEnv } from '../../lib/env';
import { getSupabaseBrowserClient } from '../../lib/supabase/browser';

/** Sales-rep picker on a lead row. Taking a lead off a rep happens on /admin/sales. */
export function AssignLeadSelect({
  leadUserId,
  ownerUserId,
  reps,
}: {
  leadUserId: string;
  ownerUserId: string | null;
  reps: ReadonlyArray<{ userId: string; email: string | null }>;
}): JSX.Element {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function assign(salesUserId: string): Promise<void> {
    setBusy(true);
    setError(null);
    try {
      const { data } = await getSupabaseBrowserClient().auth.getSession();
      const token = data.session?.access_token;
      const res = await fetch(`${publicEnv.NEXT_PUBLIC_API_URL}/v1/admin/leads/${leadUserId}/assign`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          ...(token ? { authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({ sales_user_id: salesUserId }),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { detail?: string };
        throw new Error(body.detail ?? `Failed (${res.status})`);
      }
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong');
    } finally {
      setBusy(false);
    }
  }

  // A demoted rep keeps their leads but is no longer in the list.
  const formerRep = ownerUserId !== null && !reps.some((r) => r.userId === ownerUserId);

  return (
    <div className="flex flex-col gap-1">
      <select
        aria-label="Sales rep"
        value={ownerUserId ?? ''}
        disabled={busy || reps.length === 0}
        onChange={(e) => void assign(e.target.value)}
        className="rounded-md border border-slate-300 bg-white px-2 py-1 text-xs disabled:opacity-60 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
      >
        <option value="" disabled>
          Unassigned
        </option>
        {formerRep ? (
          <option value={ownerUserId} disabled>
            Former rep
          </option>
        ) : null}
        {reps.map((r) => (
          <option key={r.userId} value={r.userId}>
            {r.email ?? 'Rep without email'}
          </option>
        ))}
      </select>
      {error ? <span className="text-[11px] text-red-600 dark:text-red-400">{error}</span> : null}
    </div>
  );
}
