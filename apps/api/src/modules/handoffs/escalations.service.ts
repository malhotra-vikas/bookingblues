import { Injectable } from '@nestjs/common';
import type { Database, Tables } from '@bookingblues/db-types';

import { AuditLogService } from '../../common/audit/audit-log.service';
import { SupabaseService } from '../../common/supabase/supabase.service';

type EscalationReason = Database['public']['Enums']['escalation_reason'];
type ConversationOutcome = Database['public']['Enums']['conversation_outcome'];

export type EscalationRow = Pick<
  Tables<'escalations'>,
  'id' | 'operator_id' | 'conversation_id' | 'caller_phone_e164' | 'status' | 'reason' | 'opened_by'
>;

const ESCALATION_COLUMNS =
  'id, operator_id, conversation_id, caller_phone_e164, status, reason, opened_by';

/**
 * Tracks which conversations a person owns. While an escalation row is `open`
 * the assistant stays silent; the operator (texted and emailed by
 * HandoffNotifierService) answers by text or on the conversation page, then closes
 * it or hands it back to the assistant (CLAUDE.md §12, ADR 0014).
 */
@Injectable()
export class EscalationsService {
  constructor(
    private readonly supabase: SupabaseService,
    private readonly audit: AuditLogService,
  ) {}

  /**
   * Open or reuse an escalation and flip the conversation to `escalated` so the
   * assistant stops replying. `created` is false when one was already open (its
   * emails already went out).
   */
  async openEscalation(args: {
    operator: { id: string };
    conversation: { id: string };
    callerPhoneE164: string;
    reason: EscalationReason;
    openedBy: 'bot' | 'caller' | 'operator';
    actorUserId?: string;
  }): Promise<{ escalation: EscalationRow; created: boolean }> {
    const existing = await this.findOpenForConversation(args.conversation.id);
    if (existing) return { escalation: existing, created: false };

    await this.updateConversation(args.conversation.id, {
      status: 'escalated',
      completed_at: null,
    });

    const { data, error } = await this.supabase
      .db()
      .from('escalations')
      .insert({
        operator_id: args.operator.id,
        conversation_id: args.conversation.id,
        caller_phone_e164: args.callerPhoneE164,
        reason: args.reason,
        opened_by: args.openedBy,
      })
      .select(ESCALATION_COLUMNS)
      .single();
    if (error) {
      // The partial unique index can race; pick up the escalation that won.
      if (error.code === '23505') {
        const winner = await this.findOpenForConversation(args.conversation.id);
        if (winner) return { escalation: winner, created: false };
      }
      throw error;
    }

    await this.audit.write({
      actorUserId: args.actorUserId ?? null,
      operatorId: args.operator.id,
      action: 'conversation.escalate',
      resourceType: 'conversation',
      resourceId: args.conversation.id,
      metadata: { reason: args.reason, opened_by: args.openedBy },
    });

    return { escalation: data, created: true };
  }

  async findOpenForConversation(conversationId: string): Promise<EscalationRow | null> {
    const { data, error } = await this.supabase
      .db()
      .from('escalations')
      .select(ESCALATION_COLUMNS)
      .eq('conversation_id', conversationId)
      .eq('status', 'open')
      .maybeSingle();
    if (error) throw error;
    return data;
  }

  /**
   * Close the open escalation, if there is one, because the conversation is
   * finished. The caller updates the conversation itself. Without this, a caller
   * who texts back within the resume window would meet a silent assistant.
   */
  async resolveOpen(args: {
    conversationId: string;
    actorUserId: string | null;
    outcome: ConversationOutcome | null;
  }): Promise<void> {
    const escalation = await this.findOpenForConversation(args.conversationId);
    if (!escalation) return;
    await this.markResolved(escalation.id, args.actorUserId);
    await this.audit.write({
      actorUserId: args.actorUserId,
      operatorId: escalation.operator_id,
      action: 'escalation.resolve',
      resourceType: 'escalation',
      resourceId: escalation.id,
      metadata: { outcome: args.outcome },
    });
  }

  /** Finish a conversation and close its open escalation, if any. */
  async closeConversation(args: {
    conversationId: string;
    actorUserId: string | null;
    outcome: ConversationOutcome | null;
  }): Promise<void> {
    await this.updateConversation(args.conversationId, {
      status: 'completed',
      completed_at: new Date().toISOString(),
      outcome: args.outcome,
    });
    await this.markEmergencyHandled(args.conversationId);
    await this.resolveOpen(args);
  }

  /** The operator has dealt with the emergency: stop flagging it. */
  async markEmergencyHandled(conversationId: string): Promise<void> {
    const { error } = await this.supabase
      .db()
      .from('conversations')
      .update({ emergency_handled_at: new Date().toISOString() })
      .eq('id', conversationId)
      .not('emergency_at', 'is', null)
      .is('emergency_handled_at', null);
    if (error) throw error;
  }

  /** Hand the conversation back: the assistant answers the caller's next text. */
  async returnToAssistant(args: {
    conversationId: string;
    operatorId: string;
    actorUserId: string;
  }): Promise<void> {
    const escalation = await this.findOpenForConversation(args.conversationId);
    if (escalation) await this.markResolved(escalation.id, args.actorUserId);
    // Resetting started_at restarts the §9.3 caller-turn count, so the assistant
    // doesn't hit the cap again on the turns that led to the handoff.
    await this.updateConversation(args.conversationId, {
      status: 'awaiting_caller',
      started_at: new Date().toISOString(),
    });
    await this.audit.write({
      actorUserId: args.actorUserId,
      operatorId: args.operatorId,
      action: 'escalation.back_to_bot',
      resourceType: 'conversation',
      resourceId: args.conversationId,
      metadata: { escalation_id: escalation?.id ?? null },
    });
  }

  private async markResolved(escalationId: string, actorUserId: string | null): Promise<void> {
    const { error } = await this.supabase
      .db()
      .from('escalations')
      .update({
        status: 'resolved',
        resolved_at: new Date().toISOString(),
        resolved_by_user_id: actorUserId,
      })
      .eq('id', escalationId);
    if (error) throw error;
  }

  private async updateConversation(
    conversationId: string,
    patch: Database['public']['Tables']['conversations']['Update'],
  ): Promise<void> {
    const { error } = await this.supabase
      .db()
      .from('conversations')
      .update(patch)
      .eq('id', conversationId);
    if (error) throw error;
  }
}
