import { Controller, HttpCode, Post, UseGuards } from '@nestjs/common';
import { SkipThrottle } from '@nestjs/throttler';

import { CronGuard } from '../../common/auth/cron.guard';

import { BookingsService } from './bookings.service';

/**
 * Internal cron endpoint that releases reserved-but-unpaid booking holds past
 * their TTL (Reserve→Pay→Confirm). Same pattern + auth as the reminders cron:
 * protected by `CRON_SHARED_SECRET` via the `X-Cron-Secret` header, skip-
 * throttled so retries pass. Idempotent (only acts on still-`proposed` rows),
 * so a tight cadence is safe — run every ~5 min.
 */
@Controller('internal/booking-holds')
@SkipThrottle()
@UseGuards(CronGuard)
export class BookingHoldsController {
  constructor(private readonly bookings: BookingsService) {}

  @Post('release')
  @HttpCode(200)
  async release(): Promise<{ released: number }> {
    return this.bookings.releaseExpiredHolds();
  }
}
