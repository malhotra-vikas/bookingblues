import { Controller, HttpCode, Post, UseGuards } from '@nestjs/common';
import { SkipThrottle } from '@nestjs/throttler';

import { CronGuard } from '../../common/auth/cron.guard';

import { ConversationsService } from './conversations.service';

/**
 * Internal cron endpoint that auto-closes idle conversations (so the
 * post-booking `awaiting_caller` state doesn't leave stale open threads).
 * Same pattern + auth as the reminders / booking-holds crons: `CRON_SHARED_SECRET`
 * via `X-Cron-Secret`, skip-throttled, idempotent. Run hourly.
 */
@Controller('internal/conversations')
@SkipThrottle()
@UseGuards(CronGuard)
export class ConversationsMaintenanceController {
  constructor(private readonly conversations: ConversationsService) {}

  @Post('close-stale')
  @HttpCode(200)
  async closeStale(): Promise<{ closed: number }> {
    return this.conversations.closeStale();
  }
}
