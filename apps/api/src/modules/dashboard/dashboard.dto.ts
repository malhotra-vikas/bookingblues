import { z } from 'zod';

/** The body is optional. */
export const ResolveConversationSchema = z
  .object({
    /** Property address the operator collected by phone. */
    address: z.string().trim().min(1).max(500).optional(),
    /** How a handed-over conversation ended, as told by the operator. */
    outcome: z.enum(['booked', 'rejected', 'spam']).optional(),
  })
  .default({});
export type ResolveConversation = z.infer<typeof ResolveConversationSchema>;
