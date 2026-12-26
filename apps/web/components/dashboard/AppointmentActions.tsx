'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';

import { ConfirmModal } from '../ConfirmModal';
import { operatorFetch } from './operator-api';

interface CancelResult {
  refunded: boolean;
  calendar_updated: boolean;
  caller_texted: boolean;
}

interface AppointmentActionsProps {
  readonly appointmentId: string;
  readonly callerName: string;
  readonly when: string;
  readonly status: string;
  readonly upcoming: boolean;
  /** The deposit the customer paid and hasn't been given back, if any. */
  readonly paidCents: number | null;
}

/** Cancel an upcoming appointment, or refund the deposit on one already cancelled. */
export function AppointmentActions({
  appointmentId,
  callerName,
  when,
  status,
  upcoming,
  paidCents,
}: AppointmentActionsProps): JSX.Element | null {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [refund, setRefund] = useState(true);
  const [warning, setWarning] = useState<string | null>(null);

  const canCancel = status === 'confirmed' && upcoming;
  const refundOnly = status === 'cancelled' && paidCents != null;
  if (!canCancel && !refundOnly) {
    return warning ? <Warning text={warning} /> : null;
  }

  async function submit(): Promise<void> {
    const result = await operatorFetch<CancelResult>(
      `/v1/appointments/${appointmentId}`,
      { status: 'cancelled', refund_deposit: paidCents != null && (refundOnly || refund) },
      'PATCH',
    );
    const problems = [
      result.calendar_updated ? null : 'Delete the event from your Google Calendar yourself.',
      result.caller_texted ? null : `We couldn't text ${callerName}. Please tell them.`,
    ].filter((p) => p !== null);
    setWarning(problems.length > 0 ? problems.join(' ') : null);
    setOpen(false);
    router.refresh();
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="rounded-md border border-slate-300 px-2.5 py-1 text-xs font-medium text-ink hover:bg-slate-50"
      >
        {refundOnly ? 'Refund deposit' : 'Cancel'}
      </button>
      {warning ? <Warning text={warning} /> : null}
      <ConfirmModal
        open={open}
        title={refundOnly ? 'Refund this deposit?' : 'Cancel this appointment?'}
        severity="danger"
        confirmLabel={refundOnly ? 'Refund deposit' : 'Cancel appointment'}
        cancelLabel={refundOnly ? 'Go back' : 'Keep it'}
        onConfirm={submit}
        onClose={() => setOpen(false)}
        body={
          <div className="space-y-3 whitespace-normal">
            <p>
              {callerName}, {when}.{' '}
              {refundOnly
                ? "We'll text them that the refund is on its way."
                : "We'll text them that it's cancelled and take it off your calendar."}
            </p>
            {canCancel && paidCents != null ? (
              <label className="flex items-start gap-2 text-ink">
                <input
                  type="checkbox"
                  checked={refund}
                  onChange={(e) => setRefund(e.target.checked)}
                  className="mt-0.5"
                />
                <span>Refund their deposit in full</span>
              </label>
            ) : null}
            {paidCents != null && (refundOnly || refund) ? (
              <p className="text-xs">
                The refund comes out of your Stripe balance. If that balance is too low, Stripe takes
                it from your next payouts. Stripe keeps its card processing fee.
              </p>
            ) : null}
          </div>
        }
      />
    </>
  );
}

function Warning({ text }: { text: string }): JSX.Element {
  return <p className="mt-1 max-w-[16rem] whitespace-normal text-xs text-red-600">{text}</p>;
}
