import { Controller, HttpCode, Post, UseGuards } from '@nestjs/common';
import { SkipThrottle } from '@nestjs/throttler';

import { CronGuard } from '../../common/auth/cron.guard';

import { type ReplayResult, WebhookReplayService } from './webhook-replay.service';

/**
 * Internal cron: re-runs Stripe webhook events that failed or were abandoned
 * mid-processing. Same auth as the other crons (`X-Cron-Secret`). Claim-guarded
 * and idempotent — run every 10 minutes.
 */
@Controller('internal/webhooks')
@SkipThrottle()
@UseGuards(CronGuard)
export class WebhookReplayController {
  constructor(private readonly replay: WebhookReplayService) {}

  @Post('replay')
  @HttpCode(200)
  async replayFailed(): Promise<ReplayResult> {
    return this.replay.replayUnprocessed();
  }
}
