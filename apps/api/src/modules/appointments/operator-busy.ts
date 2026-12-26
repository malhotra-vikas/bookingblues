import type { Tables } from '@bookingblues/db-types';

import type { SupabaseService } from '../../common/supabase/supabase.service';
import type { CalendarService } from '../calendar/calendar.service';

import { type Interval, subtractIntervals } from './capacity';

const DAY_MS = 86_400_000;
/** Longest stretch we ask Google about at once; it refuses very long windows. */
const MAX_FREE_BUSY_MS = 45 * DAY_MS;
/** Start looking this far before the window, for jobs already under way when it opens. */
const LOOK_BACK_MS = DAY_MS / 2;

/**
 * Everything already on the operator's plate around [fromMs, toMs]: our own
 * appointments (`existing`) and the busy times on their Google Calendar that
 * aren't ours (`external`). Throws when Google can't be read: offering times we
 * haven't checked is how double-bookings happen.
 */
export async function loadOperatorBusy(args: {
  supabase: SupabaseService;
  calendar: Pick<CalendarService, 'freeBusy'>;
  operator: Pick<Tables<'operators'>, 'id' | 'timezone'>;
  fromMs: number;
  toMs: number;
  /** Reschedule: the appointment being moved doesn't block its own new time. */
  excludeAppointmentId?: string;
}): Promise<{ existing: Interval[]; external: Interval[] }> {
  const from = args.fromMs - LOOK_BACK_MS;
  const to = Math.min(args.toMs, from + MAX_FREE_BUSY_MS);
  const window = { from: new Date(from).toISOString(), to: new Date(to).toISOString() };

  const [{ data, error }, busy] = await Promise.all([
    args.supabase
      .db()
      .from('appointments')
      .select('id, scheduled_for_start, scheduled_for_end')
      .eq('operator_id', args.operator.id)
      .in('status', ['proposed', 'confirmed'])
      .lt('scheduled_for_start', window.to)
      .gt('scheduled_for_end', window.from),
    args.calendar.freeBusy({
      operatorId: args.operator.id,
      windowStart: window.from,
      windowEnd: window.to,
      timeZone: args.operator.timezone,
    }),
  ]);
  if (error) throw error;

  const own = data.map((r) => ({
    id: r.id,
    start: new Date(r.scheduled_for_start).getTime(),
    end: new Date(r.scheduled_for_end).getTime(),
  }));
  return {
    existing: own.filter((a) => a.id !== args.excludeAppointmentId),
    external: subtractIntervals(
      busy.map((b) => ({ start: new Date(b.start).getTime(), end: new Date(b.end).getTime() })),
      own,
    ),
  };
}
