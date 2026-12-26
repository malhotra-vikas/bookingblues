/** Admin pages show Eastern time, where the business runs. */
const EASTERN = { timeZone: 'America/New_York' } as const;

export function easternDateTime(iso: string, seconds = false): string {
  return new Date(iso).toLocaleString('en-US', {
    ...EASTERN,
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    ...(seconds ? { second: '2-digit' } : {}),
    timeZoneName: 'short',
  });
}

export function easternHour(iso: string): string {
  return new Date(iso).toLocaleString('en-US', { ...EASTERN, weekday: 'short', hour: 'numeric' });
}

/** A plain `YYYY-MM-DD` day, which has no time zone to convert. */
export function shortDay(day: string): string {
  return new Date(`${day}T00:00:00Z`).toLocaleDateString('en-US', {
    timeZone: 'UTC',
    month: 'short',
    day: 'numeric',
  });
}
