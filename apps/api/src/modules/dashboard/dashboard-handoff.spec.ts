import { ConflictError, NotFoundError } from '../../common/errors/app-error';
import type { AuthenticatedUser } from '../../common/auth/jwt-verifier.service';
import type { SupabaseService } from '../../common/supabase/supabase.service';
import type { BookingsService } from '../appointments/bookings.service';
import type { IntakeAnswersService } from '../appointments/intake-answers.service';
import type { EscalationsService } from '../handoffs/escalations.service';
import { DashboardController } from './dashboard.controller';
import type { DashboardService } from './dashboard.service';

const USER = { userId: 'user_a' } as AuthenticatedUser;

function make(convo: { operator_id: string; status: string; outcome: string | null }): {
  controller: DashboardController;
  update: jest.Mock;
  resolveOpen: jest.Mock;
  returnToAssistant: jest.Mock;
} {
  const rows: Record<string, unknown> = {
    operators: { id: 'op_a' },
    conversations: { id: 'conv_1', ...convo },
    appointments: null,
  };
  const update = jest.fn(() => ({ eq: () => Promise.resolve({ error: null }) }));
  const db = {
    from: (table: string) => {
      const q: Record<string, unknown> = { update };
      for (const m of ['select', 'eq', 'order', 'limit']) q[m] = () => q;
      q.maybeSingle = () => Promise.resolve({ data: rows[table], error: null });
      return q;
    },
  };
  const resolveOpen = jest.fn().mockResolvedValue(undefined);
  const returnToAssistant = jest.fn().mockResolvedValue(undefined);
  const controller = new DashboardController(
    {} as DashboardService,
    { db: () => db } as unknown as SupabaseService,
    {} as BookingsService,
    {} as IntakeAnswersService,
    { resolveOpen, returnToAssistant } as unknown as EscalationsService,
  );
  return { controller, update, resolveOpen, returnToAssistant };
}

describe('closing or handing back an escalated conversation', () => {
  it('records how it ended and closes the escalation', async () => {
    const t = make({ operator_id: 'op_a', status: 'escalated', outcome: null });
    await t.controller.resolveConversation(USER, 'conv_1', { outcome: 'booked' });
    expect(t.update).toHaveBeenCalledWith(expect.objectContaining({ status: 'completed', outcome: 'booked' }));
    expect(t.resolveOpen).toHaveBeenCalledWith({
      conversationId: 'conv_1',
      actorUserId: 'user_a',
      outcome: 'booked',
    });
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
    expect(t.update).not.toHaveBeenCalled();
    expect(t.resolveOpen).not.toHaveBeenCalled();
    expect(t.returnToAssistant).not.toHaveBeenCalled();
  });
});
