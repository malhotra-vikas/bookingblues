import type { NextFunction, Request, Response } from 'express';

import { opsRecorder } from './ops-recorder';

const LATENCY_STEPS_MS = [100, 250, 500, 1000, 2500, 5000, 10_000, 30_000];
const SLOWER_THAN_ALL_STEPS_MS = 60_000;

/** Counts every request by route pattern (never the real path, which holds ids) and outcome. */
export function httpMetrics(req: Request, res: Response, next: NextFunction): void {
  const startedAt = process.hrtime.bigint();
  res.on('finish', () => {
    const route = (req.route as { path?: string } | undefined)?.path ?? 'unmatched';
    if (route === '/v1/health') return;
    opsRecorder.count('http', `${Math.floor(res.statusCode / 100)}xx ${req.method} ${route}`);
    // Scheduled jobs run for as long as they need; they would hide what people experience.
    if (route.startsWith('/v1/internal/')) return;
    const ms = Number(process.hrtime.bigint() - startedAt) / 1e6;
    const step = LATENCY_STEPS_MS.find((s) => ms <= s) ?? SLOWER_THAN_ALL_STEPS_MS;
    opsRecorder.count('http.ms_le', String(step));
  });
  next();
}
