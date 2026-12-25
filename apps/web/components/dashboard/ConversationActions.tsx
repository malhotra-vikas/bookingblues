'use client';

import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';

import { type Conversation, formatPhone, hasOpenEmergency } from '../../lib/conversations';
import { AutoRefresh } from './AutoRefresh';
import { operatorFetch } from './operator-api';

const CLOSE_OPTIONS = [
  { outcome: 'booked', label: 'Close: job booked' },
  { outcome: 'rejected', label: 'Close: no job' },
  { outcome: 'spam', label: 'Close: spam' },
] as const;

const BUTTON =
  'rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-ink hover:bg-slate-50 disabled:opacity-50';

/** Text the caller on any conversation, and close it or hand it back once it's the operator's. */
export function ConversationActions({ conversation }: { conversation: Conversation }): JSX.Element {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [text, setText] = useState('');

  const { status } = conversation;
  const yours = status === 'escalated';
  const over = status === 'completed' || status === 'abandoned';
  const emergency = hasOpenEmergency(conversation);

  async function run(path: string, body: unknown): Promise<void> {
    setBusy(true);
    setError(null);
    try {
      await operatorFetch(`/v1/conversations/${conversation.id}/${path}`, body);
      if (path === 'reply') setText('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong');
    } finally {
      setBusy(false);
      router.refresh();
    }
  }

  function send(e: FormEvent): void {
    e.preventDefault();
    if (text.trim()) void run('reply', { body: text.trim() });
  }

  const heading = yours
    ? 'This caller is waiting for you'
    : over
      ? 'Text this caller'
      : 'The assistant is answering this caller';
  const note = yours
    ? 'The assistant has stopped replying.'
    : over
      ? 'This conversation is finished. If you text them, their reply comes to you.'
      : 'Send a text to take over. The assistant stops as soon as you do.';

  return (
    <section
      className={`rounded-lg border p-4 ${yours || emergency ? 'border-amber-300 bg-amber-50' : 'border-slate-200 bg-white'}`}
    >
      {emergency ? (
        <div
          role="alert"
          className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-md bg-red-600 px-3 py-2 text-sm text-white"
        >
          <span>
            <strong>Emergency:</strong> {conversation.emergency_reason}
          </span>
          <button
            type="button"
            disabled={busy}
            onClick={() => void run('emergency-handled', {})}
            className="rounded-md bg-white px-3 py-1 font-medium text-red-700 disabled:opacity-50"
          >
            I&apos;ve handled it
          </button>
        </div>
      ) : null}

      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-sm font-semibold text-ink">{heading}</h2>
        <AutoRefresh intervalMs={10_000} />
      </div>
      <p className="mt-1 text-sm text-ink">
        {note} You can also{' '}
        <a href={`tel:${conversation.caller_phone_e164}`} className="text-accent">
          call {formatPhone(conversation.caller_phone_e164)}
        </a>
        .
      </p>

      <form onSubmit={send} className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-end">
        <textarea
          aria-label="Text to the caller"
          value={text}
          onChange={(e) => setText(e.target.value)}
          maxLength={1000}
          rows={2}
          placeholder="Goes out from your Randy's Wrench number"
          className="w-full flex-1 rounded-md border border-slate-300 bg-white px-3 py-2 text-base text-ink sm:text-sm"
        />
        <button
          type="submit"
          disabled={busy || !text.trim()}
          className="rounded-md bg-accent px-4 py-2 text-sm font-medium text-white disabled:opacity-50"
        >
          {yours || over ? 'Send text' : 'Send and take over'}
        </button>
      </form>
      {error ? (
        <p role="alert" className="mt-2 text-sm text-red-600">
          {error}
        </p>
      ) : null}

      {yours ? (
        <>
          <p className="mt-4 text-sm text-ink">
            Finished? Close it. Or let the assistant take over, and it answers the next time they text.
          </p>
          <div className="mt-2 flex flex-wrap gap-2">
            {CLOSE_OPTIONS.map((o) => (
              <button
                key={o.outcome}
                type="button"
                disabled={busy}
                onClick={() => void run('resolve', { outcome: o.outcome })}
                className={BUTTON}
              >
                {o.label}
              </button>
            ))}
            <button
              type="button"
              disabled={busy}
              onClick={() => void run('return-to-assistant', {})}
              className={BUTTON}
            >
              Let the assistant take over
            </button>
          </div>
        </>
      ) : null}
    </section>
  );
}
