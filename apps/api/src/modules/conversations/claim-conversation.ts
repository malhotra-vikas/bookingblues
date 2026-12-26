import type { Database } from '@bookingblues/db-types';
import type { SupabaseClient } from '@supabase/supabase-js';

type ConversationUpdate = Database['public']['Tables']['conversations']['Update'];

/**
 * Apply `patch` only if `column` is empty or older than `before`, and say whether it
 * was applied. Used where two requests race and exactly one may win.
 *
 * Two updates with plain filters, not one with `.or()`: PostgREST checks an `or`
 * again on the rows it returns, after the update, so a claim that worked comes back
 * empty and looks lost.
 */
export async function claimConversation(
  db: SupabaseClient<Database>,
  conversationId: string,
  column: 'advance_locked_until' | 'emergency_at',
  before: string,
  patch: ConversationUpdate,
): Promise<boolean> {
  const empty = await db
    .from('conversations')
    .update(patch)
    .eq('id', conversationId)
    .is(column, null)
    .select('id');
  if (empty.error) throw empty.error;
  if (empty.data.length > 0) return true;

  const expired = await db
    .from('conversations')
    .update(patch)
    .eq('id', conversationId)
    .lt(column, before)
    .select('id');
  if (expired.error) throw expired.error;
  return expired.data.length > 0;
}
