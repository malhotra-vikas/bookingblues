import { Inject, Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import type { Tables } from '@bookingblues/db-types';

import { ConflictError } from '../../common/errors/app-error';
import { SupabaseService } from '../../common/supabase/supabase.service';
import { TwilioService } from '../../common/twilio/twilio.service';
import { ENV_TOKEN } from '../../config/config.module';
import type { Env } from '../../config/env';
import { ConversationsService } from '../conversations/conversations.service';
import {
  handoffClosedSms,
  handoffNobodyWaitingSms,
  handoffNotSentSms,
  handoffPickCallerSms,
  handoffReturnedSms,
} from '../conversations/templates/sms-templates';

import { EscalationsService } from './escalations.service';

/** A caller nobody touched for this long is too old to receive a text by guesswork. */
const REPLY_WINDOW_MS = 48 * 3_600_000;
/** An operator who was a caller this recently is trying the assistant out. */
const SELF_TEST_WINDOW_MS = 24 * 3_600_000;

/** Carrier keywords. Twilio acts on them itself; they are never meant for the caller. */
const CARRIER_KEYWORD =
  /^(stop|stopall|unsubscribe|cancel|end|quit|revoke|optout|start|unstop|help|info)[.!]?$/i;

/** Handed over, or an emergency the operator hasn't dealt with. */
export const NEEDS_OPERATOR_FILTER =
  'status.eq.escalated,and(emergency_at.not.is.null,emergency_handled_at.is.null)';

interface WaitingConversation {
  readonly id: string;
  readonly status: string;
  readonly caller_phone_e164: string;
  readonly outcome: Tables<'conversations'>['outcome'];
}

interface ReplyOperator {
  readonly id: string;
  readonly user_id: string;
  readonly twilio_number_e164: string | null;
  readonly personal_phone_e164: string | null;
}

/** Carries the operator's words to the caller (ADR 0014). */
@Injectable()
export class OperatorRepliesService {
  constructor(
    private readonly supabase: SupabaseService,
    private readonly twilio: TwilioService,
    private readonly conversations: ConversationsService,
    private readonly escalations: EscalationsService,
    private readonly logger: PinoLogger,
    @Inject(ENV_TOKEN) private readonly env: Env,
  ) {
    this.logger.setContext(OperatorRepliesService.name);
  }

  /**
   * Text the caller from the business's number and keep it in the conversation.
   * Works on any conversation: if the assistant had it, the operator takes over
   * first, so the two never answer at the same time. Throws ConflictError, with a
   * message for the operator, when nothing was sent.
   */
  async replyToCaller(args: {
    operator: { id: string; user_id: string; twilio_number_e164: string | null };
    conversation: { id: string; status: string; caller_phone_e164: string };
    body: string;
  }): Promise<void> {
    const { operator, conversation } = args;
    if (!operator.twilio_number_e164) {
      throw new ConflictError("You don't have a Randy's Wrench number yet.");
    }
    // The caller's answer goes to their newest open conversation (getOrCreate), so
    // ours has to be that one.
    if (await this.hasNewerConversation(operator.id, conversation)) {
      throw new ConflictError(
        'This caller has a newer conversation. Open that one from your dashboard and reply there.',
      );
    }
    await this.escalations.openEscalation({
      operator,
      conversation,
      callerPhoneE164: conversation.caller_phone_e164,
      reason: 'operator_forced',
      openedBy: 'operator',
      actorUserId: operator.user_id,
    });
    await this.escalations.markEmergencyHandled(conversation.id);

    const send = await this.twilio.sendSms({
      from: operator.twilio_number_e164,
      to: conversation.caller_phone_e164,
      body: args.body,
    });
    if ('skipped' in send) {
      throw new ConflictError(
        send.skipped === 'opted_out'
          ? 'This caller has opted out of texts. Please call them.'
          : 'Texting this number is blocked outside production.',
      );
    }
    await this.conversations.appendMessage({
      conversationId: conversation.id,
      role: 'operator',
      body: args.body,
      twilioMessageSid: send.sid,
    });
  }

  /**
   * A text to the operator's Randy's Wrench number. Returns false when it isn't
   * from the operator, or the operator is trying the assistant as a caller; the
   * normal caller flow then takes it.
   */
  async handleInboundText(args: {
    operator: ReplyOperator;
    fromE164: string;
    body: string;
    hasPicture?: boolean;
  }): Promise<boolean> {
    const { operator } = args;
    const phone = operator.personal_phone_e164;
    const number = operator.twilio_number_e164;
    if (!phone || !number || args.fromE164 !== phone) return false;

    const waiting = await this.waitingConversations(operator.id);
    if (waiting.some((c) => c.caller_phone_e164 === phone)) return false;
    if (waiting.length === 0 && (await this.wasRecentlyCaller(operator.id, phone))) return false;

    const text = args.body.trim();
    if (CARRIER_KEYWORD.test(text)) return true;

    const answer = (body: string): Promise<unknown> =>
      this.twilio.sendSms({ from: number, to: phone, body });

    if (waiting.length === 0) {
      await answer(handoffNobodyWaitingSms(this.env.APP_URL.replace(/\/$/, '')));
      return true;
    }

    const target = pickCaller(waiting, text);
    if (!target) {
      await answer(handoffPickCallerSms(waiting.map((c) => c.caller_phone_e164)));
      return true;
    }

    const { conversation, message } = target;
    const caller = conversation.caller_phone_e164;
    if (args.hasPicture) {
      await answer(handoffNotSentSms(caller, "We can't pass on pictures. Please send it again as words only."));
      return true;
    }
    if (/^done[.!]?$/i.test(message)) {
      await this.escalations.closeConversation({
        conversationId: conversation.id,
        actorUserId: operator.user_id,
        outcome:
          conversation.outcome ??
          ((await this.conversations.hasConfirmedAppointment(conversation.id)) ? 'booked' : null),
      });
      await answer(handoffClosedSms(caller));
      return true;
    }
    if (/^bot[.!]?$/i.test(message)) {
      // An emergency the assistant is still answering only needs its flag cleared.
      await this.escalations.markEmergencyHandled(conversation.id);
      if (conversation.status === 'escalated') {
        await this.escalations.returnToAssistant({
          conversationId: conversation.id,
          operatorId: operator.id,
          actorUserId: operator.user_id,
        });
      }
      await answer(handoffReturnedSms(caller));
      return true;
    }

    try {
      await this.replyToCaller({ operator, conversation, body: message });
    } catch (err) {
      const why = err instanceof ConflictError ? err.message : null;
      if (!why) {
        this.logger.error(
          { operatorId: operator.id, conversationId: conversation.id, err: (err as Error).message },
          'operator reply failed',
        );
      }
      await answer(handoffNotSentSms(caller, why));
    }
    return true;
  }

  private async hasNewerConversation(
    operatorId: string,
    conversation: { id: string; caller_phone_e164: string },
  ): Promise<boolean> {
    const { data, error } = await this.supabase
      .db()
      .from('conversations')
      .select('id')
      .eq('operator_id', operatorId)
      .eq('caller_phone_e164', conversation.caller_phone_e164)
      .or(`id.eq.${conversation.id},status.not.in.(completed,abandoned)`)
      .order('started_at', { ascending: false })
      .limit(1);
    if (error) throw error;
    return data.length > 0 && data[0]?.id !== conversation.id;
  }

  /** Callers the operator was alerted about: handed over, or an emergency not dealt with yet. */
  private async waitingConversations(operatorId: string): Promise<WaitingConversation[]> {
    const { data, error } = await this.supabase
      .db()
      .from('conversations')
      .select('id, status, caller_phone_e164, outcome')
      .eq('operator_id', operatorId)
      .or(NEEDS_OPERATOR_FILTER)
      .gte('last_message_at', new Date(Date.now() - REPLY_WINDOW_MS).toISOString())
      .order('last_message_at', { ascending: false });
    if (error) throw error;
    // The same caller can have two handoffs (they called again); the latest wins.
    const seen = new Set<string>();
    return data.filter((c) => !seen.has(c.caller_phone_e164) && seen.add(c.caller_phone_e164));
  }

  private async wasRecentlyCaller(operatorId: string, phone: string): Promise<boolean> {
    const { data, error } = await this.supabase
      .db()
      .from('conversations')
      .select('id')
      .eq('operator_id', operatorId)
      .eq('caller_phone_e164', phone)
      .gte('last_message_at', new Date(Date.now() - SELF_TEST_WINDOW_MS).toISOString())
      .limit(1);
    if (error) throw error;
    return data.length > 0;
  }
}

/**
 * Who the operator's text is for: the caller whose last 4 digits start it, else the
 * only one waiting. Null when that's a guess, because a text to the wrong customer
 * can't be taken back.
 */
export function pickCaller<T extends { caller_phone_e164: string }>(
  waiting: ReadonlyArray<T>,
  text: string,
): { conversation: T; message: string } | null {
  const prefixed = /^(\d{4})[\s:,-]+([\s\S]+)$/.exec(text);
  if (prefixed) {
    const matches = waiting.filter((c) => c.caller_phone_e164.endsWith(prefixed[1]!));
    if (matches.length === 1) return { conversation: matches[0]!, message: prefixed[2]!.trim() };
  }
  const only = waiting.length === 1 ? waiting[0] : undefined;
  return only ? { conversation: only, message: text } : null;
}
