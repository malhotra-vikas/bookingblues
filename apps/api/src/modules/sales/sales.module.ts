import { Module } from '@nestjs/common';

import { SupabaseModule } from '../../common/supabase/supabase.module';
import { LeadsModule } from '../leads/leads.module';

import { SalesController } from './sales.controller';
import { SalesService } from './sales.service';

// AuthModule (SalesGuard) and AuditModule (AuditLogService) are @Global.
@Module({
  imports: [SupabaseModule, LeadsModule],
  controllers: [SalesController],
  providers: [SalesService],
})
export class SalesModule {}
