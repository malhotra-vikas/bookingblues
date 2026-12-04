import { Body, Controller, Get, Inject, Patch, Post, UseGuards } from '@nestjs/common';

import { AuthGuard } from '../../common/auth/auth.guard';
import { CurrentUser } from '../../common/auth/current-user.decorator';
import type { AuthenticatedUser } from '../../common/auth/jwt-verifier.service';
import { ZodBodyPipe } from '../../common/pipes/zod-body.pipe';
import { ENV_TOKEN } from '../../config/config.module';
import type { Env } from '../../config/env';
import { isApprovalPending } from '../billing/signup-approval';
import type { AcceptTerms, UpdateOperator } from './operators.dto';
import { AcceptTermsSchema, UpdateOperatorSchema } from './operators.dto';
import type { OnboardingStatus, OperatorRow } from './operators.service';
import { OperatorsService } from './operators.service';

@Controller('operators/me')
@UseGuards(AuthGuard)
export class OperatorsController {
  constructor(
    private readonly service: OperatorsService,
    @Inject(ENV_TOKEN) private readonly env: Env,
  ) {}

  @Get()
  async getMe(
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<OperatorRow & { google_calendar_needs_reconnect: boolean; approval_pending: boolean }> {
    const op = await this.service.getByUserIdRequired(user.userId);
    return {
      ...op,
      google_calendar_needs_reconnect: await this.service.calendarNeedsReconnect(op.id),
      // Temporary signup approval: the wizard shows "under review" instead of the number picker.
      approval_pending: isApprovalPending(this.env.SIGNUP_APPROVAL_REQUIRED, op),
    };
  }

  @Patch()
  async updateMe(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodBodyPipe(UpdateOperatorSchema)) body: UpdateOperator,
  ): Promise<OperatorRow> {
    return this.service.update(user.userId, body);
  }

  @Get('onboarding-status')
  async onboardingStatus(@CurrentUser() user: AuthenticatedUser): Promise<OnboardingStatus> {
    const op = await this.service.getByUserIdRequired(user.userId);
    return this.service.getOnboardingStatus(op);
  }

  @Post('accept-terms')
  async acceptTerms(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodBodyPipe(AcceptTermsSchema)) body: AcceptTerms,
  ): Promise<OperatorRow> {
    return this.service.recordTermsAcceptance(user.userId, body.version);
  }
}
