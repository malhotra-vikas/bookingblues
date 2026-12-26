import { Controller, HttpCode, Post, UseGuards } from '@nestjs/common';
import { SkipThrottle } from '@nestjs/throttler';

import { CronGuard } from '../../common/auth/cron.guard';

import { AppointmentRemindersService } from './appointment-reminders.service';

/**
 * Internal cron endpoint for 1-hour-before appointment reminders. Same pattern
 * as the daily-summaries cron: protected by `CRON_SHARED_SECRET` via the
 * `X-Cron-Secret` header. Wire into Railway cron (or any scheduler) to run
 * every ~15 min — the service is idempotent (`reminder_sent_at`) so a tighter
 * cadence or a retry burst won't double-send.
 *
 * Skip-throttled because cron retries should pass through.
 */
@Controller('internal/appointment-reminders')
@SkipThrottle()
@UseGuards(CronGuard)
export class AppointmentRemindersController {
  constructor(private readonly reminders: AppointmentRemindersService) {}

  @Post('run')
  @HttpCode(200)
  async run(): Promise<unknown> {
    return this.reminders.runDue();
  }
}
