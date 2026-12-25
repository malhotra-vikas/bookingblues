import { Body, Controller, Get, HttpCode, Param, Post, Query, UseGuards } from '@nestjs/common';
import type { Tables } from '@bookingblues/db-types';

import { AuthGuard } from '../../common/auth/auth.guard';
import { CurrentUser } from '../../common/auth/current-user.decorator';
import type { AuthenticatedUser } from '../../common/auth/jwt-verifier.service';
import { ConflictError, NotFoundError } from '../../common/errors/app-error';
import { ZodBodyPipe } from '../../common/pipes/zod-body.pipe';
import { SupabaseService } from '../../common/supabase/supabase.service';
import { BookingsService } from '../appointments/bookings.service';
import { type IntakeAnswers, intakeAnswerRows } from '../appointments/intake-answers';
import { IntakeAnswersService } from '../appointments/intake-answers.service';
import { EscalationsService } from '../handoffs/escalations.service';
import { type ResolveConversation, ResolveConversationSchema } from './dashboard.dto';
import type { DashboardMetrics, StatsPeriod } from './dashboard.service';
import { DashboardService, computeStatsRange } from './dashboard.service';

const PAGE_LIMIT = 50;

type ConversationOut = Omit<Tables<'conversations'>, 'intake_answers_enc'>;
type AppointmentOut = Omit<Tables<'appointments'>, 'intake_answers_enc'> & {
  /** Decrypted intake answers (insurance category) as label/value rows, or null. */
  intake_answers: ReadonlyArray<{ label: string; value: string }> | null;
};

/** Never ship ciphertext to the browser. */
function withoutIntakeCiphertext<T extends { intake_answers_enc?: string | null }>(
  row: T,
): Omit<T, 'intake_answers_enc'> {
  const { intake_answers_enc: _enc, ...rest } = row;
  return rest;
}

@Controller()
@UseGuards(AuthGuard)
export class DashboardController {
  constructor(
    private readonly service: DashboardService,
    private readonly supabase: SupabaseService,
    private readonly bookings: BookingsService,
    private readonly intakeAnswers: IntakeAnswersService,
    private readonly escalations: EscalationsService,
  ) {}

  @Get('dashboard/metrics')
  async metrics(
    @CurrentUser() user: AuthenticatedUser,
    @Query('period') period?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
  ): Promise<DashboardMetrics> {
    const allowed: StatsPeriod[] = ['month', 'quarter', 'year', 'custom'];
    const p = allowed.includes(period as StatsPeriod) ? (period as StatsPeriod) : 'month';
    return this.service.metrics(user.userId, computeStatsRange(p, from, to));
  }

  @Get('conversations')
  async listConversations(
    @CurrentUser() user: AuthenticatedUser,
    @Query('status') status?: string,
  ): Promise<{ data: ConversationOut[] }> {
    const operatorId = await this.requireOperatorId(user.userId);
    let q = this.supabase
      .db()
      .from('conversations')
      .select('*')
      .eq('operator_id', operatorId)
      .order('last_message_at', { ascending: false, nullsFirst: false })
      .limit(PAGE_LIMIT);
    if (status) q = q.eq('status', status);
    const { data, error } = await q;
    if (error) throw error;
    return { data: (data ?? []).map(withoutIntakeCiphertext) };
  }

  @Get('conversations/:id/messages')
  async conversationMessages(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') conversationId: string,
  ): Promise<{
    conversation: ConversationOut;
    messages: Pick<Tables<'messages'>, 'id' | 'role' | 'body' | 'created_at'>[];
  }> {
    const operatorId = await this.requireOperatorId(user.userId);
    const { data: convo, error } = await this.supabase
      .db()
      .from('conversations')
      .select('*')
      .eq('id', conversationId)
      .maybeSingle();
    if (error) throw error;
    if (!convo || convo.operator_id !== operatorId) {
      throw new NotFoundError('Conversation not found');
    }
    const { data: messages, error: msgErr } = await this.supabase
      .db()
      .from('messages')
      .select('id, role, body, created_at')
      .eq('conversation_id', conversationId)
      .order('created_at', { ascending: true });
    if (msgErr) throw msgErr;
    return { conversation: withoutIntakeCiphertext(convo), messages: messages ?? [] };
  }

  @Post('conversations/:id/resolve')
  @HttpCode(200)
  async resolveConversation(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') conversationId: string,
    @Body(new ZodBodyPipe(ResolveConversationSchema)) body: ResolveConversation,
  ): Promise<{ ok: true }> {
    const operatorId = await this.requireOperatorId(user.userId);
    const { data: convo, error } = await this.supabase
      .db()
      .from('conversations')
      .select('id, operator_id, outcome')
      .eq('id', conversationId)
      .maybeSingle();
    if (error) throw error;
    if (!convo || convo.operator_id !== operatorId) {
      throw new NotFoundError('Conversation not found');
    }
    // Find the confirmed appointment (if any) — used to derive the outcome and
    // to attach an operator-entered address.
    const { data: confirmedAppt } = await this.supabase
      .db()
      .from('appointments')
      .select('id')
      .eq('conversation_id', conversationId)
      .eq('status', 'confirmed')
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();

    // If the operator gathered the property address by phone, save it + patch
    // the calendar so the tech has it (the critical missing-address case).
    const address = body.address;
    if (address && confirmedAppt) {
      await this.bookings.setServiceAddress(confirmedAppt.id, address);
    }

    // What the operator says wins; otherwise keep an existing meaningful outcome,
    // or derive it from the booking.
    const outcome = body.outcome ?? convo.outcome ?? (confirmedAppt ? 'booked' : null);
    const { error: updErr } = await this.supabase
      .db()
      .from('conversations')
      .update({ status: 'completed', completed_at: new Date().toISOString(), outcome })
      .eq('id', conversationId);
    if (updErr) throw updErr;
    await this.escalations.resolveOpen({ conversationId, actorUserId: user.userId, outcome });
    return { ok: true };
  }

  /** Hand an escalated conversation back to the assistant. */
  @Post('conversations/:id/return-to-assistant')
  @HttpCode(200)
  async returnToAssistant(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') conversationId: string,
  ): Promise<{ ok: true }> {
    const operatorId = await this.requireOperatorId(user.userId);
    const { data: convo, error } = await this.supabase
      .db()
      .from('conversations')
      .select('id, operator_id, status')
      .eq('id', conversationId)
      .maybeSingle();
    if (error) throw error;
    if (!convo || convo.operator_id !== operatorId) {
      throw new NotFoundError('Conversation not found');
    }
    if (convo.status !== 'escalated') {
      throw new ConflictError('The assistant already has this conversation');
    }
    await this.escalations.returnToAssistant({ conversationId, operatorId, actorUserId: user.userId });
    return { ok: true };
  }

  @Get('appointments')
  async listAppointments(
    @CurrentUser() user: AuthenticatedUser,
    @Query('status') status?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
  ): Promise<{ data: AppointmentOut[] }> {
    const operatorId = await this.requireOperatorId(user.userId);
    let q = this.supabase
      .db()
      .from('appointments')
      .select('*')
      .eq('operator_id', operatorId)
      .order('scheduled_for_start', { ascending: true })
      .limit(PAGE_LIMIT);
    if (status) q = q.eq('status', status);
    if (from) q = q.gte('scheduled_for_start', from);
    if (to) q = q.lte('scheduled_for_start', to);
    const { data, error } = await q;
    if (error) throw error;
    return {
      data: (data ?? []).map((row) => {
        const answers: IntakeAnswers | null = row.intake_answers_enc
          ? this.intakeAnswers.decrypt(row.intake_answers_enc, { appointmentId: row.id })
          : null;
        return {
          ...withoutIntakeCiphertext(row),
          intake_answers: answers ? intakeAnswerRows(answers) : null,
        };
      }),
    };
  }

  private async requireOperatorId(userId: string): Promise<string> {
    const { data, error } = await this.supabase
      .db()
      .from('operators')
      .select('id')
      .eq('user_id', userId)
      .maybeSingle();
    if (error) throw error;
    if (!data) throw new NotFoundError('Operator not found');
    return data.id;
  }
}
