import { BusinessHoursSchema, MAX_INTERVALS_PER_DAY } from './operators.dto';

describe('BusinessHoursSchema', () => {
  const interval = { start: '09:00', end: '17:00' };

  it('accepts a normal week', () => {
    const r = BusinessHoursSchema.safeParse({ mon: [interval], sat: [] });
    expect(r.success).toBe(true);
  });

  it('accepts the maximum intervals per day', () => {
    const r = BusinessHoursSchema.safeParse({
      mon: Array.from({ length: MAX_INTERVALS_PER_DAY }, () => interval),
    });
    expect(r.success).toBe(true);
  });

  it('rejects an oversized array up front instead of validating every element', () => {
    const r = BusinessHoursSchema.safeParse({
      mon: Array.from({ length: 50_000 }, () => ({ start: 'x', end: 'y' })),
    });
    expect(r.success).toBe(false);
    // One "too big" issue, not 100k per-element regex issues.
    expect(r.error!.issues.length).toBeLessThan(10);
  });
});
