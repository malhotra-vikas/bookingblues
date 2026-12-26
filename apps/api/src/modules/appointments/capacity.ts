/**
 * Multi-truck capacity math (pure, unit-tested).
 *
 * An operator has `truckCount` trucks/techs, so up to that many appointments can
 * run concurrently. A travel buffer (default 30 min) must separate two jobs on
 * the SAME truck. We model each appointment as blocking a truck for
 * `[start, end + buffer]` — the visit plus travel-to-next. Two appointments can
 * share a truck only if their padded intervals do NOT overlap; the number of
 * padded intervals overlapping at any instant is the number of trucks needed.
 *
 * Events the operator put on their own Google Calendar (`external`) also take one
 * truck each, without a travel buffer: we don't know where they are (ADR 0015).
 */

export const TRAVEL_BUFFER_MIN = 30;

/**
 * Travel buffer for an operator's category: trades drive between jobs; office
 * appointments (Insurance Agencies, see ai/category-profile.ts) don't.
 */
export function travelBufferMinFor(officeAppointment: boolean): number {
  return officeAppointment ? 0 : TRAVEL_BUFFER_MIN;
}

export interface Interval {
  /** epoch ms */
  start: number;
  /** epoch ms */
  end: number;
}

/**
 * What is left of `busy` once `own` is cut out. Google's free/busy includes the
 * events we created, so without this our own appointments would count twice.
 */
export function subtractIntervals(
  busy: ReadonlyArray<Interval>,
  own: ReadonlyArray<Interval>,
): Interval[] {
  return own.reduce<Interval[]>(
    (left, cut) =>
      left.flatMap((iv) =>
        cut.end <= iv.start || cut.start >= iv.end
          ? [iv]
          : [
              { start: iv.start, end: cut.start },
              { start: cut.end, end: iv.end },
            ].filter((part) => part.end > part.start),
      ),
    [...busy],
  );
}

/** The parts of `intervals` inside `window`. */
function clip(intervals: ReadonlyArray<Interval>, window: Interval): Interval[] {
  return intervals
    .map((iv) => ({ start: Math.max(iv.start, window.start), end: Math.min(iv.end, window.end) }))
    .filter((iv) => iv.end > iv.start);
}

/** Pad an interval's END by the buffer (visit + travel-to-next). */
function padEnd(iv: Interval, bufferMs: number): Interval {
  return { start: iv.start, end: iv.end + bufferMs };
}

/**
 * Max number of intervals overlapping at any instant. Touching intervals
 * (`a.end === b.start`) do NOT overlap — an end is processed before a start at
 * the same timestamp.
 */
export function maxConcurrency(intervals: ReadonlyArray<Interval>): number {
  const points: Array<{ t: number; delta: number }> = [];
  for (const iv of intervals) {
    points.push({ t: iv.start, delta: 1 });
    points.push({ t: iv.end, delta: -1 });
  }
  // At equal times, ends (-1) before starts (+1) so touching intervals don't
  // count as concurrent.
  points.sort((a, b) => a.t - b.t || a.delta - b.delta);
  let cur = 0;
  let max = 0;
  for (const p of points) {
    cur += p.delta;
    if (cur > max) max = cur;
  }
  return max;
}

/**
 * Can a `candidate` appointment be added without exceeding `truckCount`?
 * Considers the candidate plus all existing appointments, each padded by the
 * travel buffer.
 */
export function hasCapacity(args: {
  candidate: Interval;
  existing: ReadonlyArray<Interval>;
  external?: ReadonlyArray<Interval>;
  truckCount: number;
  bufferMin?: number;
}): boolean {
  const bufferMs = (args.bufferMin ?? TRAVEL_BUFFER_MIN) * 60_000;
  const trucks = Math.max(1, args.truckCount);
  const visit = args.candidate;
  const visitAndTravel = padEnd(visit, bufferMs);
  const existing = args.existing.map((iv) => padEnd(iv, bufferMs));
  // Travel after the visit has to clear our other jobs, but not the operator's own
  // events: they can take the call or lunch from the road.
  return (
    1 + maxConcurrency(clip(existing, visitAndTravel)) <= trucks &&
    1 + maxConcurrency(clip([...existing, ...(args.external ?? [])], visit)) <= trucks
  );
}

/**
 * Intervals within `[windowStart, windowEnd]` that a new visit must not touch,
 * because ALL trucks are committed. Shown to the AI (check_availability). Each of
 * our appointments is padded on BOTH sides: a visit that ends right when another
 * starts leaves no time to drive, and `hasCapacity` would refuse it after the
 * caller had already picked it.
 */
export function fullyBookedIntervals(args: {
  existing: ReadonlyArray<Interval>;
  external?: ReadonlyArray<Interval>;
  truckCount: number;
  windowStart: number;
  windowEnd: number;
  bufferMin?: number;
}): Interval[] {
  const bufferMs = (args.bufferMin ?? TRAVEL_BUFFER_MIN) * 60_000;
  const trucks = Math.max(1, args.truckCount);
  const padded = [
    ...args.existing.map((iv) => ({ start: iv.start - bufferMs, end: iv.end + bufferMs })),
    ...(args.external ?? []),
  ];

  const points: Array<{ t: number; delta: number }> = [];
  for (const iv of padded) {
    points.push({ t: iv.start, delta: 1 });
    points.push({ t: iv.end, delta: -1 });
  }
  points.sort((a, b) => a.t - b.t || a.delta - b.delta);

  const busy: Interval[] = [];
  let cur = 0;
  let fullSince: number | null = null;
  for (const p of points) {
    const wasFull = cur >= trucks;
    cur += p.delta;
    const nowFull = cur >= trucks;
    if (!wasFull && nowFull) fullSince = p.t;
    else if (wasFull && !nowFull && fullSince != null) {
      busy.push({ start: fullSince, end: p.t });
      fullSince = null;
    }
  }
  return clip(busy, { start: args.windowStart, end: args.windowEnd });
}
