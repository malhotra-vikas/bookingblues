import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';

import { AuditLogService } from '../../common/audit/audit-log.service';
import { ConflictError, NotFoundError } from '../../common/errors/app-error';
import { SupabaseService } from '../../common/supabase/supabase.service';
import { TwilioService } from '../../common/twilio/twilio.service';
import { CalendarService } from '../calendar/calendar.service';
import { ConversationsService } from '../conversations/conversations.service';
import { appointmentCancelledSms } from '../conversations/templates/sms-templates';
import { PaymentsService } from '../payments/payments.service';

export interface CancelResult {
  readonly refunded: boolean;
  /** False when Google refused: the operator has to delete the event. */
  readonly calendar_updated: boolean;
  /** False when the text didn't go out: the operator has to tell the caller. */
  readonly caller_texted: boolean;
}

/** The operator cancels an appointment, or refunds its deposit, from the dashboard. */
@Injectable()
export class CancellationsService {
  constructor(
    private readonly supabase: SupabaseService,
    private readonly calendar: CalendarService,
    private readonly payments: PaymentsService,
    private readonly twilio: TwilioService,
    private readonly conversations: ConversationsService,
    private readonly audit: AuditLogService,
    private readonly logger: PinoLogger,
  ) {
    this.logger.setContext(CancellationsService.name);
  }

  async cancel(args: {
    operatorId: string;
    actorUserId: string;
    appointmentId: string;
    refundDeposit: boolean;
  }): Promise<CancelResult> {
    const { data: appt, error } = await this.supabase
      .db()
      .from('appointments')
      .select(
        'id, operator_id, conversation_id, caller_phone_e164, status, fee_status, scheduled_for_start, google_event_id, operators(business_name, timezone, twilio_number_e164)',
      )
      .eq('id', args.appointmentId)
      .maybeSingle();
    if (error) throw error;
    if (!appt || appt.operator_id !== args.operatorId || !appt.operators) {
      throw new NotFoundError('Appointment not found');
    }

    // Cancelled already, but the deposit is still ours to give back.
    const refundOnly = appt.status === 'cancelled' && appt.fee_status === 'paid' && args.refundDeposit;
    if (!refundOnly) {
      if (appt.status !== 'confirmed') {
        throw new ConflictError('Only a confirmed appointment can be cancelled.');
      }
      if (new Date(appt.scheduled_for_start).getTime() <= Date.now()) {
        throw new ConflictError('This appointment has already started, so it can no longer be cancelled.');
      }
    }

    // Refund first: if Stripe refuses, nothing has changed and the operator can retry.
    const refunded = args.refundDeposit && appt.fee_status === 'paid';
    if (refunded) await this.payments.refundForAppointment(appt.id, 'cancelled_by_operator');

    let calendarUpdated = true;
    if (!refundOnly) {
      const { error: updErr } = await this.supabase
        .db()
        .from('appointments')
        .update({ status: 'cancelled' })
        .eq('id', appt.id);
      if (updErr) throw updErr;
      if (appt.google_event_id) {
        try {
          await this.calendar.deleteEvent({ operatorId: appt.operator_id, eventId: appt.google_event_id });
        } catch (err) {
          calendarUpdated = false;
          this.logger.error(
            { appointmentId: appt.id, err: (err as Error).message },
            'cancel: calendar event not removed',
          );
        }
      }
    }

    await this.audit.write({
      actorUserId: args.actorUserId,
      operatorId: appt.operator_id,
      action: refundOnly ? 'appointment.deposit_refunded' : 'appointment.cancelled',
      resourceType: 'appointment',
      resourceId: appt.id,
      metadata: { refunded, calendar_updated: calendarUpdated },
    });

    const texted = await this.textCaller({
      from: appt.operators.twilio_number_e164,
      to: appt.caller_phone_e164,
      conversationId: appt.conversation_id,
      body: appointmentCancelledSms({
        businessName: appt.operators.business_name,
        friendlyTime: new Date(appt.scheduled_for_start).toLocaleString('en-US', {
          timeZone: appt.operators.timezone,
          weekday: 'short',
          month: 'short',
          day: 'numeric',
          hour: 'numeric',
          minute: '2-digit',
        }),
        refunded,
      }),
    });
    return { refunded, calendar_updated: calendarUpdated, caller_texted: texted };
  }

  private async textCaller(args: {
    from: string | null;
    to: string;
    conversationId: string | null;
    body: string;
  }): Promise<boolean> {
    if (!args.from) return false;
    try {
      const send = await this.twilio.sendSms({ from: args.from, to: args.to, body: args.body });
      if (args.conversationId) {
        await this.conversations.appendMessage({
          conversationId: args.conversationId,
          role: 'system',
          body: 'sid' in send ? args.body : `[skipped: ${send.skipped}] ${args.body}`,
          ...('sid' in send ? { twilioMessageSid: send.sid } : {}),
        });
      }
      return 'sid' in send;
    } catch (err) {
      this.logger.error({ err: (err as Error).message }, 'cancel: caller text failed');
      return false;
    }
  }
}
