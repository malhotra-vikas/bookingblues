import { Controller, HttpCode, Post, UseGuards } from '@nestjs/common';
import { SkipThrottle } from '@nestjs/throttler';

import { CronGuard } from '../../common/auth/cron.guard';

import { type ReconcileResult, UsageBillingService } from './usage-billing.service';

/**
 * Internal cron: bills every closed, unbilled Crew/Fleet usage window (annual
 * plans, plus any monthly window the renewal invoice missed). Same auth as the
 * other crons (`X-Cron-Secret`). Idempotent — run daily.
 */
@Controller('internal/usage')
@SkipThrottle()
@UseGuards(CronGuard)
export class UsageController {
  constructor(private readonly billing: UsageBillingService) {}

  // `close-annual-windows` is the original name, kept so an existing cron keeps working.
  @Post(['reconcile-overage', 'close-annual-windows'])
  @HttpCode(200)
  async reconcileOverage(): Promise<ReconcileResult> {
    return this.billing.reconcileOverage();
  }
}
