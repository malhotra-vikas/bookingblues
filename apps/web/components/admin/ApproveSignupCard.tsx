'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';

import { postJson } from './OperatorActions';

interface Props {
  readonly operator: {
    readonly id: string;
    readonly business_name: string;
    readonly subscription_status: string | null;
    /** True for a Stripe trial; false for a comped trial or no checkout yet. */
    readonly has_subscription: boolean;
  };
}

/**
 * Temporary signup approval. Shown while the operator is waiting: approving
 * lets them pick their number, starts their free trial today and emails them.
 */
export function ApproveSignupCard({ operator }: Props): JSX.Element {
  const router = useRouter();
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const trialing = operator.subscription_status === 'trialing';
  const effect = trialing
    ? operator.has_subscription
      ? 'Their 7-day free trial starts now (Stripe charges their card when it ends), and they can pick their number.'
      : 'Their comped trial restarts now, and they can pick their number.'
    : operator.subscription_status == null
      ? 'They have not checked out yet. Once they do, their trial starts right away.'
      : 'They can pick their number. Their billing is not changed.';

  async function approve(): Promise<void> {
    setError(null);
    setBusy(true);
    try {
      await postJson(`/v1/admin/operators/${operator.id}/approve`, {});
      setConfirming(false);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="rounded-lg border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold text-amber-900 dark:text-amber-200">Waiting for approval</h2>
          <p className="mt-1 text-sm text-amber-900 dark:text-amber-200">
            {operator.business_name} can set everything up except their Randy&apos;s Wrench number.
            {trialing && operator.has_subscription ? ' Their trial is on hold, so their card is not charged.' : ''}
          </p>
        </div>
        {!confirming ? (
          <button
            type="button"
            onClick={() => setConfirming(true)}
            className="rounded-md bg-accent px-3 py-1.5 text-sm text-white"
          >
            Approve signup
          </button>
        ) : null}
      </div>

      {confirming ? (
        <div className="mt-4 space-y-3">
          <p className="text-sm text-amber-900 dark:text-amber-200">{effect} We&apos;ll email them that they&apos;re approved.</p>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={approve}
              disabled={busy}
              className="rounded-md bg-accent px-3 py-1.5 text-sm text-white disabled:opacity-50"
            >
              {busy ? 'Approving…' : 'Yes, approve'}
            </button>
            <button
              type="button"
              onClick={() => setConfirming(false)}
              disabled={busy}
              className="rounded-md border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-sm dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              Cancel
            </button>
          </div>
        </div>
      ) : null}
      {error ? <p className="mt-2 text-sm text-red-700 dark:text-red-400">{error}</p> : null}
    </div>
  );
}
