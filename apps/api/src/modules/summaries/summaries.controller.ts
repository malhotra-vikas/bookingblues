import { Controller, HttpCode, Post, UseGuards } from '@nestjs/common';
import { SkipThrottle } from '@nestjs/throttler';

import { CronGuard } from '../../common/auth/cron.guard';

import { DailySummariesService } from './daily-summaries.service';

/**
 * Internal cron endpoint. Protected by a shared secret (`CRON_SHARED_SECRET`)
 * — caller sends `X-Cron-Secret: <value>`. Wired into Railway cron (or any
 * external scheduler) at e.g. 09:00 UTC daily.
 *
 * Skip-throttled because a single cron-side retry burst should be allowed
 * through (the service itself is idempotent).
 */
@Controller('internal/daily-summaries')
@SkipThrottle()
@UseGuards(CronGuard)
export class SummariesController {
  constructor(private readonly daily: DailySummariesService) {}

  @Post('run')
  @HttpCode(200)
  async run(): Promise<unknown> {
    return this.daily.runForYesterday();
  }
}
