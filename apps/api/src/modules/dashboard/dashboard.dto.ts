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
export const ReplyToCallerSchema = z.object({
  body: z.string().trim().min(1).max(1000),
});
export type ReplyToCaller = z.infer<typeof ReplyToCallerSchema>;

export type ResolveConversation = z.infer<typeof ResolveConversationSchema>;

export const CancelAppointmentSchema = z.object({
  status: z.literal('cancelled'),
  refund_deposit: z.boolean().default(false),
});
export type CancelAppointment = z.infer<typeof CancelAppointmentSchema>;
