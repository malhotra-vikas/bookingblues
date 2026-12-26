'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';

import { postJson } from './OperatorActions';

/** Posts one Health-page action (mark fixed, acknowledge) and reloads the page's data. */
export function OpsActionButton({ path, label }: { path: string; label: string }): JSX.Element {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function run(): Promise<void> {
    setBusy(true);
    setError(null);
    try {
      await postJson(path, {});
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong');
    } finally {
      setBusy(false);
    }
  }

  return (
    <span className="shrink-0 text-right">
      <button
        type="button"
        onClick={run}
        disabled={busy}
        className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:hover:bg-slate-800"
      >
        {busy ? 'Saving…' : label}
      </button>
      {error ? <span className="mt-1 block text-xs text-red-700 dark:text-red-400">{error}</span> : null}
    </span>
  );
}
