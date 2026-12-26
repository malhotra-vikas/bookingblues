/** One number on an admin page. `alert` marks a value that needs someone to act. */
export function StatTile({
  label,
  value,
  note,
  alert = false,
}: {
  label: string;
  value: string | number;
  note?: string;
  alert?: boolean;
}): JSX.Element {
  const box = alert
    ? 'border-amber-400 bg-amber-50 dark:border-amber-700 dark:bg-amber-950/40'
    : 'border-slate-200 bg-paper dark:border-slate-800 dark:bg-slate-900';
  return (
    <div className={`rounded-lg border ${box} p-4`}>
      <div className="text-sm text-muted dark:text-slate-400">{label}</div>
      <div className="mt-1 text-2xl font-semibold text-ink dark:text-slate-100">{value}</div>
      {note ? <div className="mt-1 text-xs text-muted dark:text-slate-400">{note}</div> : null}
    </div>
  );
}
