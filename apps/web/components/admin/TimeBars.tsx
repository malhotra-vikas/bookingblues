export interface TimeBar {
  readonly label: string;
  readonly total: number;
  /** Part of `total`, drawn inside it. */
  readonly part: number;
}

/** Bars over time, each showing a total and the part of it that matters, with a table for exact numbers. */
export function TimeBars({
  bars,
  totalName,
  partName,
  periodName,
}: {
  bars: ReadonlyArray<TimeBar>;
  totalName: string;
  partName: string;
  periodName: string;
}): JSX.Element {
  const max = Math.max(1, ...bars.map((b) => b.total));
  const first = bars[0];
  const last = bars.at(-1);
  return (
    <div>
      <div className="flex gap-4 text-xs text-muted dark:text-slate-400">
        <span className="flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-sm bg-accent-glow dark:bg-accent" /> {totalName}
        </span>
        <span className="flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-sm bg-accent dark:bg-accent-glow" /> {partName}
        </span>
        <span className="ml-auto">Highest: {max.toLocaleString('en-US')}</span>
      </div>
      <div className="mt-3 flex h-36 items-stretch gap-0.5 border-b border-slate-300 dark:border-slate-700">
        {bars.map((b) => (
          <div key={b.label} className="group relative flex-1">
            <div
              className="absolute inset-x-0 bottom-0 mx-auto max-w-6 rounded-t bg-accent-glow dark:bg-accent"
              style={{ height: `${(b.total / max) * 100}%` }}
            />
            <div
              className="absolute inset-x-0 bottom-0 mx-auto max-w-6 rounded-t bg-accent dark:bg-accent-glow"
              style={{ height: `${(b.part / max) * 100}%` }}
            />
            <div className="pointer-events-none absolute bottom-full left-1/2 z-10 mb-1 hidden -translate-x-1/2 whitespace-nowrap rounded-md bg-ink px-2 py-1 text-xs text-white group-hover:block dark:bg-slate-100 dark:text-ink">
              {b.label}: {b.total} {totalName.toLowerCase()}, {b.part} {partName.toLowerCase()}
            </div>
          </div>
        ))}
      </div>
      <div className="mt-1 flex justify-between text-xs text-muted dark:text-slate-400">
        <span>{first?.label}</span>
        <span>{last?.label}</span>
      </div>
      <details className="mt-2 text-sm">
        <summary className="cursor-pointer text-muted dark:text-slate-400">Show the numbers</summary>
        <div className="mt-2 max-h-64 overflow-auto">
          <table className="w-full text-left text-xs dark:text-slate-200">
            <thead>
              <tr>
                <th className="py-1 font-medium">{periodName}</th>
                <th className="py-1 font-medium">{totalName}</th>
                <th className="py-1 font-medium">{partName}</th>
              </tr>
            </thead>
            <tbody>
              {bars.map((b) => (
                <tr key={b.label} className="border-t border-slate-100 dark:border-slate-800">
                  <td className="py-1">{b.label}</td>
                  <td className="py-1">{b.total}</td>
                  <td className="py-1">{b.part}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </div>
  );
}
