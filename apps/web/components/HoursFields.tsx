'use client';

/** Working hours and time zone inputs, shared by onboarding and Settings. */

export type StoredHours = Record<string, { start: string; end: string }[]> | null;

export interface DayHours {
  open: boolean;
  start: string;
  end: string;
}
export type WeekHours = Record<string, DayHours>;

const DAYS: ReadonlyArray<{ key: string; label: string }> = [
  { key: 'mon', label: 'Monday' },
  { key: 'tue', label: 'Tuesday' },
  { key: 'wed', label: 'Wednesday' },
  { key: 'thu', label: 'Thursday' },
  { key: 'fri', label: 'Friday' },
  { key: 'sat', label: 'Saturday' },
  { key: 'sun', label: 'Sunday' },
];
const WEEKEND = new Set(['sat', 'sun']);

const US_TIME_ZONES: ReadonlyArray<{ id: string; label: string }> = [
  { id: 'America/New_York', label: 'Eastern' },
  { id: 'America/Chicago', label: 'Central' },
  { id: 'America/Denver', label: 'Mountain' },
  { id: 'America/Phoenix', label: 'Arizona (no daylight saving)' },
  { id: 'America/Los_Angeles', label: 'Pacific' },
  { id: 'America/Anchorage', label: 'Alaska' },
  { id: 'Pacific/Honolulu', label: 'Hawaii' },
];

/** With no saved hours the API would book around the clock, so callers must ask for them. */
export function hoursAreSet(stored: StoredHours | undefined): boolean {
  return Object.values(stored ?? {}).some((windows) => windows.length > 0);
}

/** First interval per day. Before anything is saved, suggest Monday to Friday. */
export function toWeekHours(stored: StoredHours | undefined): WeekHours {
  const saved = hoursAreSet(stored);
  return Object.fromEntries(
    DAYS.map(({ key }) => {
      const window = stored?.[key]?.[0];
      return [
        key,
        window
          ? { open: true, start: window.start, end: window.end }
          : { open: !saved && !WEEKEND.has(key), start: '08:00', end: '17:00' },
      ];
    }),
  );
}

export function toStoredHours(week: WeekHours): Record<string, { start: string; end: string }[]> {
  return Object.fromEntries(
    Object.entries(week)
      .filter(([, d]) => d.open)
      .map(([key, d]) => [key, [{ start: d.start, end: d.end }]]),
  );
}

export function weekHoursInvalid(week: WeekHours): boolean {
  const open = Object.values(week).filter((d) => d.open);
  return open.length === 0 || open.some((d) => !(d.start < d.end));
}

/** The browser's time zone when it's a US one we list, else what's already saved. */
export function suggestedTimeZone(saved: string): string {
  const here = Intl.DateTimeFormat().resolvedOptions().timeZone;
  return US_TIME_ZONES.some((z) => z.id === here) ? here : saved;
}

const INPUT =
  'rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 dark:text-slate-100 px-2 py-1 text-sm';

export function HoursFields({
  value,
  onChange,
}: {
  value: WeekHours;
  onChange: (next: WeekHours) => void;
}): JSX.Element {
  const set = (key: string, patch: Partial<DayHours>): void =>
    onChange({ ...value, [key]: { ...value[key]!, ...patch } });
  return (
    <div className="space-y-2">
      {DAYS.map(({ key, label }) => {
        const d = value[key]!;
        return (
          <div key={key} className="flex flex-wrap items-center gap-3 text-sm">
            <label className="flex items-center gap-2 w-32 shrink-0">
              <input
                type="checkbox"
                checked={d.open}
                onChange={(e) => set(key, { open: e.target.checked })}
              />
              <span className="text-ink dark:text-slate-100">{label}</span>
            </label>
            {d.open ? (
              <div className="flex items-center gap-2">
                <input
                  type="time"
                  aria-label={`${label} opens`}
                  value={d.start}
                  onChange={(e) => set(key, { start: e.target.value })}
                  className={INPUT}
                />
                <span className="text-muted dark:text-slate-400">to</span>
                <input
                  type="time"
                  aria-label={`${label} closes`}
                  value={d.end}
                  onChange={(e) => set(key, { end: e.target.value })}
                  className={INPUT}
                />
                {d.start < d.end ? null : (
                  <span className="text-xs text-red-600">end must be after start</span>
                )}
              </div>
            ) : (
              <span className="text-xs text-muted dark:text-slate-400">Closed</span>
            )}
          </div>
        );
      })}
      {Object.values(value).some((d) => d.open) ? null : (
        <p className="text-xs text-red-600">Pick at least one day.</p>
      )}
    </div>
  );
}

export function TimeZoneSelect({
  value,
  onChange,
}: {
  value: string;
  onChange: (tz: string) => void;
}): JSX.Element {
  return (
    <select
      aria-label="Time zone"
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className={`${INPUT} py-2`}
    >
      {US_TIME_ZONES.some((z) => z.id === value) ? null : <option value={value}>{value}</option>}
      {US_TIME_ZONES.map((z) => (
        <option key={z.id} value={z.id}>
          {z.label}
        </option>
      ))}
    </select>
  );
}
