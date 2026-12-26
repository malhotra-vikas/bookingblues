import { Module } from '@nestjs/common';

import { AuthModule } from '../../common/auth/auth.module';
import { SupabaseModule } from '../../common/supabase/supabase.module';
import { TwilioModule } from '../../common/twilio/twilio.module';

import { OncallNotifierService } from './oncall-notifier.service';
import { OpsAdminController, OpsCronController } from './ops.controller';
import { OpsService } from './ops.service';

@Module({
  imports: [AuthModule, SupabaseModule, TwilioModule],
  controllers: [OpsAdminController, OpsCronController],
  providers: [OpsService, OncallNotifierService],
})
export class OpsModule {}
