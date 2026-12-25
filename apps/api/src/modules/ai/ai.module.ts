import { Module } from '@nestjs/common';

import { OpenAIModule } from '../../common/openai/openai.module';
import { SupabaseModule } from '../../common/supabase/supabase.module';
import { TwilioModule } from '../../common/twilio/twilio.module';
import { AppointmentsModule } from '../appointments/appointments.module';
import { CalendarModule } from '../calendar/calendar.module';
import { ConversationsModule } from '../conversations/conversations.module';
import { PaymentsModule } from '../payments/payments.module';
import { HandoffsModule } from '../handoffs/handoffs.module';
import { UsageModule } from '../usage/usage.module';

import { AdvanceSchedulerService } from './advance-scheduler.service';
import { AdvanceService } from './advance.service';

@Module({
  imports: [
    SupabaseModule,
    OpenAIModule,
    TwilioModule,
    CalendarModule,
    ConversationsModule,
    PaymentsModule,
    HandoffsModule,
    AppointmentsModule,
    UsageModule,
  ],
  providers: [AdvanceService, AdvanceSchedulerService],
  exports: [AdvanceService, AdvanceSchedulerService],
})
export class AiModule {}
