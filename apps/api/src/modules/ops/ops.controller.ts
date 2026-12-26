import {
  BadRequestException,
  Controller,
  DefaultValuePipe,
  Get,
  HttpCode,
  Param,
  ParseIntPipe,
  ParseUUIDPipe,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { SkipThrottle, Throttle } from '@nestjs/throttler';
import type { Json } from '@bookingblues/db-types';
import type { Request } from 'express';

import { AuditLogService } from '../../common/audit/audit-log.service';
import { AdminGuard } from '../../common/auth/admin.guard';
import { CronGuard } from '../../common/auth/cron.guard';
import { CurrentUser } from '../../common/auth/current-user.decorator';
import type { AuthenticatedUser } from '../../common/auth/jwt-verifier.service';

import { type CheckResult, type OpsHealth, OpsService } from './ops.service';

const USAGE_PERIODS = [7, 30, 90];

@Controller('admin/ops')
@UseGuards(AdminGuard)
@Throttle({ default: { ttl: 60_000, limit: 30 } })
export class OpsAdminController {
  constructor(
    private readonly ops: OpsService,
    private readonly audit: AuditLogService,
  ) {}

  @Get('health')
  async health(): Promise<OpsHealth> {
    return this.ops.health();
  }

  @Get('usage')
  async usage(@Query('days', new DefaultValuePipe(30), ParseIntPipe) days: number): Promise<Json> {
    if (!USAGE_PERIODS.includes(days)) throw new BadRequestException('days must be 7, 30 or 90');
    return this.ops.usage(days);
  }

  @Post('issues/:id/resolve')
  @HttpCode(200)
  async resolveIssue(
    @Req() req: Request,
    @CurrentUser() actor: AuthenticatedUser,
    @Param('id', new ParseUUIDPipe()) id: string,
  ): Promise<{ ok: true }> {
    await this.ops.resolveIssue(id);
    await this.record(req, actor, 'ops_issue.resolve', 'ops_issue', id);
    return { ok: true };
  }

  @Post('alerts/:id/acknowledge')
  @HttpCode(200)
  async acknowledgeAlert(
    @Req() req: Request,
    @CurrentUser() actor: AuthenticatedUser,
    @Param('id', new ParseUUIDPipe()) id: string,
  ): Promise<{ ok: true }> {
    await this.ops.acknowledgeAlert(id);
    await this.record(req, actor, 'ops_alert.acknowledge', 'ops_alert', id);
    return { ok: true };
  }

  private record(
    req: Request,
    actor: AuthenticatedUser,
    action: string,
    resourceType: string,
    resourceId: string,
  ): Promise<void> {
    return this.audit.write({
      actorUserId: actor.userId,
      operatorId: null,
      action,
      resourceType,
      resourceId,
      ...this.audit.fromRequest(req),
    });
  }
}

/** Internal cron, every 5 minutes. Same auth as the other crons (`X-Cron-Secret`). */
@Controller('internal/ops')
@SkipThrottle()
@UseGuards(CronGuard)
export class OpsCronController {
  constructor(private readonly ops: OpsService) {}

  @Post('check')
  @HttpCode(200)
  async check(): Promise<CheckResult> {
    return this.ops.check();
  }
}
