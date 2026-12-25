import { Module } from '@nestjs/common';

import { SupabaseModule } from '../../common/supabase/supabase.module';
import { TwilioModule } from '../../common/twilio/twilio.module';
import { ConversationsModule } from '../conversations/conversations.module';

import { EscalationsService } from './escalations.service';
import { HandoffNotifierService } from './handoff-notifier.service';
import { OperatorRepliesService } from './operator-replies.service';

@Module({
  imports: [SupabaseModule, TwilioModule, ConversationsModule],
  providers: [EscalationsService, HandoffNotifierService, OperatorRepliesService],
  exports: [EscalationsService, HandoffNotifierService, OperatorRepliesService],
})
export class HandoffsModule {}
