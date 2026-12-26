import {
  Body,
  Controller,
  Header,
  HttpCode,
  Inject,
  Param,
  Post,
  Req,
} from '@nestjs/common';
import { SkipThrottle } from '@nestjs/throttler';
import type { Request } from 'express';
import type { Json } from '@bookingblues/db-types';
import { PinoLogger } from 'nestjs-pino';

import { SupabaseService } from '../../common/supabase/supabase.service';
import { TwilioService } from '../../common/twilio/twilio.service';
import { WebhookIdempotencyService } from '../../common/webhooks/webhook-idempotency.service';
import { ENV_TOKEN } from '../../config/config.module';
import type { Env } from '../../config/env';
import { AdvanceSchedulerService } from '../ai/advance-scheduler.service';
import { isOfficeAppointmentCategory } from '../ai/category-profile';
import { AdvanceService } from '../ai/advance.service';
import { ConversationsService } from '../conversations/conversations.service';
import { detectEmergencyKeyword } from '../conversations/emergency-detection';
import { EmergencyClassifierService } from '../conversations/emergency-classifier.service';
import { EscalationsService } from '../handoffs/escalations.service';
import { HandoffNotifierService } from '../handoffs/handoff-notifier.service';
import { OperatorRepliesService } from '../handoffs/operator-replies.service';
import { resolveOperatorForWebhook, verifyTwilioSignature } from './twilio-helpers';

interface TwilioSmsForm {
  readonly MessageSid?: string;
  readonly From?: string;
  readonly To?: string;
  readonly Body?: string;
  readonly NumMedia?: string;
  readonly [k: string]: string | undefined;
}

/**
 * The words of the text. We don't store pictures, but the sender still needs an
 * answer, so a picture shows up as a note the assistant and the operator can read.
 */
export function inboundText(form: { Body?: string; NumMedia?: string }): string {
  const words = form.Body?.trim() ? form.Body : '';
  if (!(Number(form.NumMedia) > 0)) return words;
  return [words, "[They sent a picture, which can't be shown here]"].filter(Boolean).join('\n');
}

@Controller('webhooks/twilio/sms')
@SkipThrottle()
export class TwilioSmsController {
  constructor(
    private readonly supabase: SupabaseService,
    private readonly twilio: TwilioService,
    private readonly conversations: ConversationsService,
    private readonly emergencyClassifier: EmergencyClassifierService,
    private readonly advance: AdvanceService,
    private readonly advanceScheduler: AdvanceSchedulerService,
    private readonly escalations: EscalationsService,
    private readonly handoffNotifier: HandoffNotifierService,
    private readonly operatorReplies: OperatorRepliesService,
    private readonly idempotency: WebhookIdempotencyService,
    private readonly logger: PinoLogger,
    @Inject(ENV_TOKEN) private readonly env: Env,
  ) {
    this.logger.setContext(TwilioSmsController.name);
  }

  @Post(':operatorId')
  @HttpCode(200)
  @Header('content-type', 'text/xml')
  async handle(
    @Req() req: Request,
    @Param('operatorId') operatorId: string,
    @Body() form: TwilioSmsForm,
  ): Promise<string> {
    verifyTwilioSignature({
      twilio: this.twilio,
      apiUrl: this.env.API_URL,
      req,
      formBody: form as Record<string, string>,
    });

    const operator = await resolveOperatorForWebhook({
      supabase: this.supabase,
      operatorId,
      to: form.To,
    });

    const text = inboundText(form);
    if (!form.MessageSid || !form.From || !text) {
      return this.emptyResponse();
    }

    const recorded = await this.idempotency.record({
      source: 'twilio',
      eventId: form.MessageSid,
      payload: form as unknown as Json,
      signatureVerified: true,
    });
    if (recorded.status !== 'new') return this.emptyResponse();

    let convoId: string | null = null;
    try {
      // The operator answering a handoff from their own phone, not a caller.
      const fromOperator = await this.operatorReplies.handleInboundText({
        operator,
        fromE164: form.From,
        body: form.Body ?? '',
        hasPicture: Number(form.NumMedia) > 0,
      });
      if (fromOperator) {
        await this.idempotency.markProcessed(recorded.id);
        return this.emptyResponse();
      }
      const convo = await this.conversations.getOrCreate(operator.id, form.From);
      convoId = convo.id;
      await this.conversations.appendMessage({
        conversationId: convo.id,
        role: 'caller',
        body: text,
        twilioMessageSid: form.MessageSid,
      });
      await this.idempotency.markProcessed(recorded.id);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      await this.idempotency.markFailed(recorded.id, msg);
      this.logger.error({ err: msg, operatorId: operator.id }, 'sms persist failed');
      throw err;
    }

    // Best-effort advance, or a text + email to the operator during a handoff. Failures here (missing OPENAI_API_KEY
    // in dev, OpenAI 5xx, calendar issues) are logged but do
    // not fail the Twilio webhook — Twilio would retry-loop and we'd duplicate
    // the inbound. A future pg-boss queue (CLAUDE.md §6) will own retry semantics.
    try {
      const operatorRow = (
        await this.supabase
          .db()
          .from('operators')
          .select('*')
          .eq('id', operator.id)
          .single()
      ).data;
      if (operatorRow && convoId) {
        const convoFull = (
          await this.supabase
            .db()
            .from('conversations')
            .select('*')
            .eq('id', convoId)
            .single()
        ).data;
        if (convoFull) {
          // Emergency detection — hybrid (PROGRESS.md Slice 17 item 17).
          //   1) Keyword pre-filter: zero-cost / zero-latency. Catches the
          //      obvious cases ("burst pipe", "gas smell").
          //   2) AI fallback (gpt-4.1-mini): catches non-obvious phrasings
          //      that keyword lists miss ("water everywhere in the
          //      basement"). ~1s, ~$0.0005 per call. Skipped when the
          //      keyword path already triggered (no point paying twice).
          // Both paths fire-and-forget — the AI advance loop continues in
          // parallel, so neither path delays the caller's reply. The notifier
          // dedupes repeats and never throws. Office-appointment categories
          // (Insurance Agencies) have no emergency concept.
          if (!isOfficeAppointmentCategory(operatorRow.category)) {
            const alert = (reason: string): Promise<void> =>
              this.handoffNotifier.notifyEmergency({
                operator: operatorRow,
                conversationId: convoFull.id,
                callerPhoneE164: convoFull.caller_phone_e164,
                reason,
              });

            const keywordHit = detectEmergencyKeyword(text);
            if (keywordHit) {
              void alert(`they wrote "${keywordHit}"`);
            } else {
              // Pass the operator's trade so the emergency definition is trade-aware.
              void this.emergencyClassifier
                .classify(text, operatorRow.category)
                .then((cls) => (cls?.is_emergency && cls.reason ? alert(cls.reason) : undefined))
                .catch((err: Error) => {
                  this.logger.error(
                    { err: err.message, operatorId: operatorRow.id, conversationId: convoFull.id },
                    'emergency check failed',
                  );
                });
            }
          }

          // Suppress the AI advance loop only when a human currently owns
          // the conversation — i.e. there's an OPEN escalation row. Keying
          // off `conversation.status === 'escalated'` alone left rows stuck
          // when the escalation was resolved but the conversation status
          // wasn't flipped (race or older code path) — see QA 2026-05-12.
          const openEsc = await this.escalations.findOpenForConversation(convoFull.id);
          if (openEsc) {
            // The assistant stays silent, so the operator has to hear about it.
            await this.handoffNotifier.notifyCallerReply({
              operator: operatorRow,
              conversationId: convoFull.id,
              callerPhoneE164: form.From,
              messageBody: text,
            });
          } else {
            // Debounce 2s — rapid-fire caller SMS bursts (common: "I need
            // someone" / "kitchen flood" / "08820") collapse into one advance
            // run that reads all turns at once. Prevents concurrent OpenAI
            // calls, contradictory replies, and §9.3 rate-limit drops on
            // the bot's second/third reply.
            const callerPhone = form.From;
            this.advanceScheduler.schedule(convoFull.id, () =>
              this.advance.advance({
                operator: operatorRow,
                conversation: convoFull,
                callerPhoneE164: callerPhone,
              }),
            );
          }
        }
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      this.logger.error({ err: msg, operatorId: operator.id }, 'advance failed; manual replay will be needed');
    }

    return this.emptyResponse();
  }

  /**
   * Empty TwiML — Twilio doesn't need a response body for SMS, but returning
   * empty `<Response/>` is the canonical way to ack without sending anything.
   * Outbound bot replies go via the Messaging API on the worker, not via TwiML.
   */
  private emptyResponse(): string {
    return `<?xml version="1.0" encoding="UTF-8"?><Response/>`;
  }
}
