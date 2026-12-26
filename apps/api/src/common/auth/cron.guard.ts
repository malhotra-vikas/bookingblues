import { createHash, timingSafeEqual } from 'node:crypto';

import { type CanActivate, type ExecutionContext, ForbiddenException, Inject, Injectable } from '@nestjs/common';
import type { Request } from 'express';

import { ENV_TOKEN } from '../../config/config.module';
import type { Env } from '../../config/env';

/** For `/v1/internal/*`: the scheduler proves itself with `X-Cron-Secret`. No secret set = refuse. */
@Injectable()
export class CronGuard implements CanActivate {
  constructor(@Inject(ENV_TOKEN) private readonly env: Env) {}

  canActivate(context: ExecutionContext): boolean {
    const expected = this.env.CRON_SHARED_SECRET;
    if (!expected) throw new ForbiddenException('CRON_SHARED_SECRET not configured');
    const got = context.switchToHttp().getRequest<Request>().header('x-cron-secret') ?? '';
    if (!timingSafeEqual(sha256(got), sha256(expected))) {
      throw new ForbiddenException('bad cron secret');
    }
    return true;
  }
}

/** Equal lengths, which timingSafeEqual needs. */
function sha256(value: string): Buffer {
  return createHash('sha256').update(value).digest();
}
