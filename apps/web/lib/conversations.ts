export interface Conversation {
  id: string;
  caller_phone_e164: string;
  status: string;
  outcome: string | null;
  summary: string | null;
  started_at: string;
  last_message_at: string | null;
  emergency_at: string | null;
  emergency_reason: string | null;
  emergency_handled_at: string | null;
}

export function hasOpenEmergency(c: Conversation): boolean {
  return c.emergency_at !== null && c.emergency_handled_at === null;
}

/** Statuses and outcomes in the operator's words. */
const LABELS: Record<string, string> = {
  active: 'Assistant answering',
  awaiting_bot: 'Assistant answering',
  awaiting_caller: 'Waiting for the caller',
  escalated: 'With you',
  completed: 'Finished',
  abandoned: 'Caller went quiet',
  booked: 'Booked',
  out_of_scope: 'Not your kind of job',
  spam: 'Spam',
  rejected: 'No job',
  timeout: 'No answer',
  no_show_intent: 'Not interested',
};

export function conversationLabel(value: string): string {
  return LABELS[value] ?? value;
}

/** +18483458488 → (848) 345-8488 */
export function formatPhone(e164: string): string {
  const m = /^\+1(\d{3})(\d{3})(\d{4})$/.exec(e164);
  return m ? `(${m[1]}) ${m[2]}-${m[3]}` : e164;
}
