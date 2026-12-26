import { Injectable } from '@nestjs/common';

import { NotFoundError } from '../../common/errors/app-error';
import { SupabaseService } from '../../common/supabase/supabase.service';
import type { MeResponse } from './me.dto';

@Injectable()
export class MeService {
  constructor(private readonly supabase: SupabaseService) {}

  async get(userId: string): Promise<MeResponse> {
    const { data, error } = await this.supabase.db().auth.admin.getUserById(userId);
    if (error) throw error;
    if (!data.user) throw new NotFoundError('User not found');
    return {
      id: data.user.id,
      email: data.user.email ?? null,
      created_at: data.user.created_at,
    };
  }
}
