import { Module } from '@nestjs/common';

import { SupabaseModule } from '../../common/supabase/supabase.module';

import { EscalationsService } from './escalations.service';
import { HandoffNotifierService } from './handoff-notifier.service';

@Module({
  imports: [SupabaseModule],
  providers: [EscalationsService, HandoffNotifierService],
  exports: [EscalationsService, HandoffNotifierService],
})
export class HandoffsModule {}
