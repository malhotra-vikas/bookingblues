import {
  Body,
  Controller,
  Header,
  HttpCode,
  Inject,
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
import { verifyTwilioSignature } from './twilio-helpers';

interface TwilioStatusForm {
  readonly MessageSid?: string;
  readonly MessageStatus?: string;
  readonly SmsStatus?: string;
  readonly ErrorCode?: string;
  readonly To?: string;
  readonly From?: string;
  readonly [k: string]: string | undefined;
}

/**
 * Twilio Message Status Callback — fired on every state transition for an
 * outbound SMS (queued → sent → delivered, or → failed/undelivered). We record it
 * on the message row, so carrier-confirmed delivery can be told apart from "the
 * Twilio API returned 200".
 *
 * Mounted at /webhooks/twilio/status (no per-operator path — the operator
 * is implicit in the MessageSid → messages → conversation → operator chain).
 * Idempotency: `(twilio, sid|status)` synthetic event_id in webhook_events.
 * Twilio retries the same (sid, status) on 5xx but each distinct status
 * transition is its own event.
 */
@Controller('webhooks/twilio/status')
@SkipThrottle()
export class TwilioStatusController {
  constructor(
    private readonly supabase: SupabaseService,
    private readonly twilio: TwilioService,
    private readonly idempotency: WebhookIdempotencyService,
    private readonly logger: PinoLogger,
    @Inject(ENV_TOKEN) private readonly env: Env,
  ) {
    this.logger.setContext(TwilioStatusController.name);
  }

  @Post()
  @HttpCode(200)
  @Header('content-type', 'text/xml')
  async handle(@Req() req: Request, @Body() form: TwilioStatusForm): Promise<string> {
    verifyTwilioSignature({
      twilio: this.twilio,
      apiUrl: this.env.API_URL,
      req,
      formBody: form as Record<string, string>,
    });

    const sid = form.MessageSid;
    const status = (form.MessageStatus ?? form.SmsStatus ?? '').toLowerCase();
    if (!sid || !status) return this.ack();

    // Synthetic idempotency key — same (sid, status) shouldn't double-process,
    // but distinct status transitions for the same sid are independent events.
    const recorded = await this.idempotency.record({
      source: 'twilio',
      eventId: `${sid}|${status}`,
      payload: form as unknown as Json,
      signatureVerified: true,
    });
    if (recorded.status !== 'new') return this.ack();

    try {
      await this.applyStatus({
        sid,
        status,
        ...(form.ErrorCode ? { errorCode: form.ErrorCode } : {}),
      });
      await this.idempotency.markProcessed(recorded.id);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      await this.idempotency.markFailed(recorded.id, msg);
      this.logger.error({ err: msg, sid, status }, 'twilio status callback failed');
      // Don't 5xx — Twilio would retry-storm. We've recorded the failure for
      // manual replay if needed.
    }

    return this.ack();
  }

  private async applyStatus(args: {
    sid: string;
    status: string;
    errorCode?: string;
  }): Promise<void> {
    const allowed = new Set(['queued', 'sent', 'delivered', 'failed', 'undelivered']);
    const normalized = allowed.has(args.status) ? args.status : 'unknown';

    // db-types hasn't been regenerated since the delivery_status migration.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const client = this.supabase.db() as any;
    const { data: msg, error: lookupErr } = await client
      .from('messages')
      .select('id, delivery_status')
      .eq('twilio_message_sid', args.sid)
      .maybeSingle();
    if (lookupErr) throw lookupErr;
    if (!msg) {
      this.logger.info({ sid: args.sid, status: normalized }, 'status callback for unknown sid');
      return;
    }

    // Don't go backwards: terminal states (delivered/failed/undelivered)
    // shouldn't be overwritten by a stale 'sent' that arrives out of order.
    const TERMINAL = new Set(['delivered', 'failed', 'undelivered']);
    if (TERMINAL.has(msg.delivery_status) && !TERMINAL.has(normalized)) {
      return;
    }

    const update: Record<string, unknown> = { delivery_status: normalized };
    if (normalized === 'delivered') update.delivered_at = new Date().toISOString();
    if (args.errorCode) update.delivery_error_code = args.errorCode;

    const { error: updErr } = await client
      .from('messages')
      .update(update)
      .eq('id', msg.id);
    if (updErr) throw updErr;
  }

  private ack(): string {
    return `<?xml version="1.0" encoding="UTF-8"?><Response/>`;
  }
}
