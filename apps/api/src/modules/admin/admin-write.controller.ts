import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { Request } from 'express';

import { AuditLogService } from '../../common/audit/audit-log.service';
import { AdminGuard } from '../../common/auth/admin.guard';
import { CurrentUser } from '../../common/auth/current-user.decorator';
import type { AuthenticatedUser } from '../../common/auth/jwt-verifier.service';
import { ZodBodyPipe } from '../../common/pipes/zod-body.pipe';
import {
  AssignLeadSchema,
  CancelSubscriptionSchema,
  ClearSpecialPricingSchema,
  DeactivateOperatorSchema,
  ForceEndConversationSchema,
  ImpersonateSchema,
  MarkEmailVerifiedSchema,
  PromoteAdminSchema,
  PromoteSalesSchema,
  RefundPaymentSchema,
  ReleaseSalesLeadsSchema,
  SetSpecialPricingSchema,
  SetTrialEndSchema,
  type AssignLead,
  type CancelSubscription,
  type ClearSpecialPricing,
  type DeactivateOperator,
  type ForceEndConversation,
  type Impersonate,
  type MarkEmailVerified,
  type PromoteAdmin,
  type PromoteSales,
  type RefundPayment,
  type ReleaseSalesLeads,
  type SetSpecialPricing,
  type SetTrialEnd,
} from './admin.dto';
import { SignupApprovalService } from '../billing/signup-approval.service';
import { AdminWriteService, type SubscriptionCharge } from './admin-write.service';

/**
 * Admin write actions. Throttled at 10 req/min to discourage automation; an
 * admin who's intentionally batching should call the underlying Stripe/Twilio
 * APIs directly.
 */
@Controller('admin')
@UseGuards(AdminGuard)
@Throttle({ default: { ttl: 60_000, limit: 10 } })
export class AdminWriteController {
  constructor(
    private readonly write: AdminWriteService,
    private readonly audit: AuditLogService,
    private readonly signupApproval: SignupApprovalService,
  ) {}

  // ── admin user management ─────────────────────────────────────────────

  @Post('admins')
  async promoteAdmin(
    @Req() req: Request,
    @CurrentUser() actor: AuthenticatedUser,
    @Body(new ZodBodyPipe(PromoteAdminSchema)) body: PromoteAdmin,
  ): Promise<{ user_id: string }> {
    const ctx = this.audit.fromRequest(req);
    return this.write.promoteAdmin({
      email: body.user_email,
      actor: { actorUserId: actor.userId, ...ctx },
    });
  }

  @Delete('admins/:userId')
  async demoteAdmin(
    @Req() req: Request,
    @CurrentUser() actor: AuthenticatedUser,
    @Param('userId', new ParseUUIDPipe()) userId: string,
  ): Promise<{ ok: true }> {
    const ctx = this.audit.fromRequest(req);
    await this.write.demoteAdmin({
      userId,
      actor: { actorUserId: actor.userId, ...ctx },
    });
    return { ok: true };
  }

  // ── sales rep management (#4) ─────────────────────────────────────────────

  @Post('sales')
  async promoteSales(
    @Req() req: Request,
    @CurrentUser() actor: AuthenticatedUser,
    @Body(new ZodBodyPipe(PromoteSalesSchema)) body: PromoteSales,
  ): Promise<{ user_id: string }> {
    const ctx = this.audit.fromRequest(req);
    return this.write.promoteSales({
      email: body.user_email,
      actor: { actorUserId: actor.userId, ...ctx },
    });
  }

  @Delete('sales/:userId')
  async demoteSales(
    @Req() req: Request,
    @CurrentUser() actor: AuthenticatedUser,
    @Param('userId', new ParseUUIDPipe()) userId: string,
  ): Promise<{ ok: true }> {
    const ctx = this.audit.fromRequest(req);
    await this.write.demoteSales({
      userId,
      actor: { actorUserId: actor.userId, ...ctx },
    });
    return { ok: true };
  }

  @Post('sales/:userId/release-leads')
  async releaseSalesLeads(
    @Req() req: Request,
    @CurrentUser() actor: AuthenticatedUser,
    @Param('userId', new ParseUUIDPipe()) userId: string,
    @Body(new ZodBodyPipe(ReleaseSalesLeadsSchema)) body: ReleaseSalesLeads,
  ): Promise<{ ok: true; released_leads: number }> {
    const ctx = this.audit.fromRequest(req);
    const { released_leads } = await this.write.releaseSalesLeads({
      userId,
      leadUserIds: body.lead_user_ids,
      actor: { actorUserId: actor.userId, ...ctx },
    });
    return { ok: true, released_leads };
  }

  // ── lead actions ───────────────────────────────────────────────────────

  @Post('leads/:userId/assign')
  async assignLead(
    @Req() req: Request,
    @CurrentUser() actor: AuthenticatedUser,
    @Param('userId', new ParseUUIDPipe()) userId: string,
    @Body(new ZodBodyPipe(AssignLeadSchema)) body: AssignLead,
  ): Promise<{ ok: true }> {
    const ctx = this.audit.fromRequest(req);
    await this.write.assignLead({
      leadUserId: userId,
      salesUserId: body.sales_user_id,
      actor: { actorUserId: actor.userId, ...ctx },
    });
    return { ok: true };
  }

  @Post('leads/:userId/verify-email')
  async markEmailVerified(
    @Req() req: Request,
    @CurrentUser() actor: AuthenticatedUser,
    @Param('userId', new ParseUUIDPipe()) userId: string,
    @Body(new ZodBodyPipe(MarkEmailVerifiedSchema)) body: MarkEmailVerified,
  ): Promise<{ ok: true; user_id: string; email: string | null }> {
    const ctx = this.audit.fromRequest(req);
    const r = await this.write.markEmailVerified({
      userId,
      reason: body.reason,
      actor: { actorUserId: actor.userId, ...ctx },
    });
    return { ok: true, ...r };
  }

  // ── operator lifecycle ─────────────────────────────────────────────────

  @Post('operators/:id/deactivate')
  async deactivate(
    @Req() req: Request,
    @CurrentUser() actor: AuthenticatedUser,
    @Param('id', new ParseUUIDPipe()) operatorId: string,
    @Body(new ZodBodyPipe(DeactivateOperatorSchema)) body: DeactivateOperator,
  ): Promise<{ ok: true }> {
    const ctx = this.audit.fromRequest(req);
    await this.write.deactivateOperator({
      operatorId,
      reason: body.reason,
      immediate: body.immediate,
      actor: { actorUserId: actor.userId, ...ctx },
    });
    return { ok: true };
  }

  @Post('operators/:id/cancel-subscription')
  async cancelSubscription(
    @Req() req: Request,
    @CurrentUser() actor: AuthenticatedUser,
    @Param('id', new ParseUUIDPipe()) operatorId: string,
    @Body(new ZodBodyPipe(CancelSubscriptionSchema)) body: CancelSubscription,
  ): Promise<{ ok: true }> {
    const ctx = this.audit.fromRequest(req);
    await this.write.cancelSubscription({
      operatorId,
      reason: body.reason,
      immediate: body.immediate,
      actor: { actorUserId: actor.userId, ...ctx },
    });
    return { ok: true };
  }

  @Post('operators/:id/special-pricing')
  async setSpecialPricing(
    @Req() req: Request,
    @CurrentUser() actor: AuthenticatedUser,
    @Param('id', new ParseUUIDPipe()) operatorId: string,
    @Body(new ZodBodyPipe(SetSpecialPricingSchema)) body: SetSpecialPricing,
  ): Promise<{ ok: true; coupon_id: string; applied_to_subscription: boolean }> {
    const ctx = this.audit.fromRequest(req);
    const result = await this.write.setSpecialPricing({
      operatorId,
      plan: body.plan,
      cadence: body.cadence,
      priceCents: body.price_cents,
      periods: body.periods,
      reason: body.reason,
      actor: { actorUserId: actor.userId, ...ctx },
    });
    return { ok: true, ...result };
  }

  @Post('operators/:id/trial-end')
  async setTrialEnd(
    @Req() req: Request,
    @CurrentUser() actor: AuthenticatedUser,
    @Param('id', new ParseUUIDPipe()) operatorId: string,
    @Body(new ZodBodyPipe(SetTrialEndSchema)) body: SetTrialEnd,
  ): Promise<{ ok: true; trial_ends_at: string; applied_to: 'stripe' | 'comped' }> {
    const ctx = this.audit.fromRequest(req);
    const result = await this.write.setTrialEnd({
      operatorId,
      trialEndsAt: body.trial_ends_at,
      reason: body.reason,
      actor: { actorUserId: actor.userId, ...ctx },
    });
    return { ok: true, ...result };
  }

  /** Temporary signup approval: unlocks the number step and starts the trial now. */
  @Post('operators/:id/approve')
  async approveSignup(
    @Req() req: Request,
    @CurrentUser() actor: AuthenticatedUser,
    @Param('id', new ParseUUIDPipe()) operatorId: string,
  ): Promise<{ ok: true; approved_at: string; trial_ends_at: string | null; trial_restarted: boolean }> {
    const ctx = this.audit.fromRequest(req);
    const result = await this.signupApproval.approve({
      operatorId,
      actor: { actorUserId: actor.userId, ...ctx },
    });
    return { ok: true, ...result };
  }

  @Post('operators/:id/special-pricing/clear')
  async clearSpecialPricing(
    @Req() req: Request,
    @CurrentUser() actor: AuthenticatedUser,
    @Param('id', new ParseUUIDPipe()) operatorId: string,
    @Body(new ZodBodyPipe(ClearSpecialPricingSchema)) body: ClearSpecialPricing,
  ): Promise<{ ok: true }> {
    const ctx = this.audit.fromRequest(req);
    await this.write.clearSpecialPricing({
      operatorId,
      reason: body.reason,
      actor: { actorUserId: actor.userId, ...ctx },
    });
    return { ok: true };
  }

  @Post('operators/:id/release-twilio-number')
  async releaseTwilio(
    @Req() req: Request,
    @CurrentUser() actor: AuthenticatedUser,
    @Param('id', new ParseUUIDPipe()) operatorId: string,
  ): Promise<{ ok: true }> {
    const ctx = this.audit.fromRequest(req);
    await this.write.releaseTwilioNumber({
      operatorId,
      actor: { actorUserId: actor.userId, ...ctx },
    });
    return { ok: true };
  }

  @Post('operators/:id/refund-payment/:paymentId')
  async refundPayment(
    @Req() req: Request,
    @CurrentUser() actor: AuthenticatedUser,
    @Param('id', new ParseUUIDPipe()) operatorId: string,
    @Param('paymentId', new ParseUUIDPipe()) paymentId: string,
    @Body(new ZodBodyPipe(RefundPaymentSchema)) body: RefundPayment,
  ): Promise<{ ok: true }> {
    const ctx = this.audit.fromRequest(req);
    await this.write.refundPayment({
      operatorId,
      paymentId,
      reason: body.reason,
      actor: { actorUserId: actor.userId, ...ctx },
    });
    return { ok: true };
  }

  @Get('operators/:id/subscription-charges')
  async subscriptionCharges(
    @Param('id', new ParseUUIDPipe()) operatorId: string,
  ): Promise<{ items: SubscriptionCharge[] }> {
    return { items: await this.write.listSubscriptionCharges(operatorId) };
  }

  @Post('operators/:id/refund-subscription-charge/:chargeId')
  async refundSubscriptionCharge(
    @Req() req: Request,
    @CurrentUser() actor: AuthenticatedUser,
    @Param('id', new ParseUUIDPipe()) operatorId: string,
    @Param('chargeId') chargeId: string,
    @Body(new ZodBodyPipe(RefundPaymentSchema)) body: RefundPayment,
  ): Promise<{ ok: true }> {
    const ctx = this.audit.fromRequest(req);
    await this.write.refundSubscriptionCharge({
      operatorId,
      chargeId,
      reason: body.reason,
      actor: { actorUserId: actor.userId, ...ctx },
    });
    return { ok: true };
  }

  @Post('operators/:id/impersonate')
  async impersonate(
    @Req() req: Request,
    @CurrentUser() actor: AuthenticatedUser,
    @Param('id', new ParseUUIDPipe()) operatorId: string,
    @Body(new ZodBodyPipe(ImpersonateSchema)) body: Impersonate,
  ): Promise<{ action_link: string }> {
    const ctx = this.audit.fromRequest(req);
    return this.write.impersonateOperator({
      operatorId,
      reason: body.reason,
      actor: { actorUserId: actor.userId, ...ctx },
    });
  }

  // ── conversations ─────────────────────────────────────────────────────

  @Post('conversations/:id/force-end')
  async forceEnd(
    @Req() req: Request,
    @CurrentUser() actor: AuthenticatedUser,
    @Param('id', new ParseUUIDPipe()) conversationId: string,
    @Body(new ZodBodyPipe(ForceEndConversationSchema)) body: ForceEndConversation,
  ): Promise<{ ok: true }> {
    const ctx = this.audit.fromRequest(req);
    await this.write.forceEndConversation({
      conversationId,
      outcome: body.outcome,
      reason: body.reason,
      actor: { actorUserId: actor.userId, ...ctx },
    });
    return { ok: true };
  }
}
