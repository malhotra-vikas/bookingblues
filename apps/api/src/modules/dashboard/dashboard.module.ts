import { Module } from '@nestjs/common';

import { SupabaseModule } from '../../common/supabase/supabase.module';
import { AppointmentsModule } from '../appointments/appointments.module';
import { HandoffsModule } from '../handoffs/handoffs.module';
import { UsageModule } from '../usage/usage.module';

import { DashboardController } from './dashboard.controller';
import { DashboardService } from './dashboard.service';

@Module({
  imports: [SupabaseModule, AppointmentsModule, HandoffsModule, UsageModule],
  controllers: [DashboardController],
  providers: [DashboardService],
  exports: [DashboardService],
})
export class DashboardModule {}
