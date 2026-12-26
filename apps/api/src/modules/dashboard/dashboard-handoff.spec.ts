import { ConflictError, NotFoundError } from '../../common/errors/app-error';
import type { AuthenticatedUser } from '../../common/auth/jwt-verifier.service';
import type { SupabaseService } from '../../common/supabase/supabase.service';
import type { BookingsService } from '../appointments/bookings.service';
import type { CancellationsService } from '../appointments/cancellations.service';
import type { IntakeAnswersService } from '../appointments/intake-answers.service';
import type { EscalationsService } from '../handoffs/escalations.service';
import { DashboardController } from './dashboard.controller';
import type { OperatorRepliesService } from '../handoffs/operator-replies.service';
import type { DashboardService } from './dashboard.service';

const USER = { userId: 'user_a' } as AuthenticatedUser;

function make(convo: { operator_id: string; status: string; outcome: string | null }) {
  const rows: Record<string, unknown> = {
    operators: { id: 'op_a' },
    conversations: {
      id: 'conv_1',
      caller_phone_e164: '+18483458488',
      operators: { twilio_number_e164: '+15555550002' },
      ...convo,
    },
    appointments: null,
  };
  const db = {
    from: (table: string) => {
      const q: Record<string, unknown> = {};
      for (const m of ['select', 'eq', 'order', 'limit']) q[m] = () => q;
      q.maybeSingle = () => Promise.resolve({ data: rows[table], error: null });
      return q;
    },
  };
  const closeConversation = jest.fn().mockResolvedValue(undefined);
  const returnToAssistant = jest.fn().mockResolvedValue(undefined);
  const markEmergencyHandled = jest.fn().mockResolvedValue(undefined);
  const replyToCaller = jest.fn().mockResolvedValue(undefined);
  const controller = new DashboardController(
    {} as DashboardService,
    { db: () => db } as unknown as SupabaseService,
    {} as BookingsService,
    {} as IntakeAnswersService,
    { closeConversation, returnToAssistant, markEmergencyHandled } as unknown as EscalationsService,
    { replyToCaller } as unknown as OperatorRepliesService,
    {} as CancellationsService,
  );
  return { controller, closeConversation, returnToAssistant, markEmergencyHandled, replyToCaller };
}

describe('an operator acting on a conversation', () => {
  it('records how it ended', async () => {
    const t = make({ operator_id: 'op_a', status: 'escalated', outcome: null });
    await t.controller.resolveConversation(USER, 'conv_1', { outcome: 'booked' });
    expect(t.closeConversation).toHaveBeenCalledWith({
      conversationId: 'conv_1',
      actorUserId: 'user_a',
      outcome: 'booked',
    });
  });

  it('texts the caller on a conversation the assistant still has', async () => {
    const t = make({ operator_id: 'op_a', status: 'awaiting_caller', outcome: null });
    await t.controller.replyToCaller(USER, 'conv_1', { body: 'hi' });
    expect(t.replyToCaller).toHaveBeenCalledWith(
      expect.objectContaining({
        operator: { id: 'op_a', user_id: 'user_a', twilio_number_e164: '+15555550002' },
        body: 'hi',
      }),
    );
  });

  it('hands it back to the assistant', async () => {
    const t = make({ operator_id: 'op_a', status: 'escalated', outcome: null });
    await t.controller.returnToAssistant(USER, 'conv_1');
    expect(t.returnToAssistant).toHaveBeenCalledTimes(1);
  });

  it('refuses to hand back a conversation the assistant already has', async () => {
    const t = make({ operator_id: 'op_a', status: 'awaiting_caller', outcome: null });
    await expect(t.controller.returnToAssistant(USER, 'conv_1')).rejects.toBeInstanceOf(ConflictError);
  });

  it("operator A cannot touch operator B's conversation", async () => {
    const t = make({ operator_id: 'op_b', status: 'escalated', outcome: null });
    await expect(t.controller.resolveConversation(USER, 'conv_1', {})).rejects.toBeInstanceOf(NotFoundError);
    await expect(t.controller.returnToAssistant(USER, 'conv_1')).rejects.toBeInstanceOf(NotFoundError);
    await expect(t.controller.replyToCaller(USER, 'conv_1', { body: 'hi' })).rejects.toBeInstanceOf(NotFoundError);
    await expect(t.controller.emergencyHandled(USER, 'conv_1')).rejects.toBeInstanceOf(NotFoundError);
    expect(t.replyToCaller).not.toHaveBeenCalled();
    expect(t.markEmergencyHandled).not.toHaveBeenCalled();
    expect(t.closeConversation).not.toHaveBeenCalled();
    expect(t.returnToAssistant).not.toHaveBeenCalled();
  });
});
