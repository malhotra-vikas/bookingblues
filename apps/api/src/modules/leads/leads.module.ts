import { Module } from '@nestjs/common';

import { SupabaseModule } from '../../common/supabase/supabase.module';

import { LeadNotifierService } from './lead-notifier.service';
import { LeadsController } from './leads.controller';

@Module({
  imports: [SupabaseModule],
  controllers: [LeadsController],
  providers: [LeadNotifierService],
  exports: [LeadNotifierService],
})
export class LeadsModule {}
