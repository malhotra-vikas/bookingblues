import Link from 'next/link';

import { ConversationActions } from '../../../../components/dashboard/ConversationActions';
import { ApiError, apiAsUser } from '../../../../lib/api';
import { type Conversation, conversationLabel, formatPhone } from '../../../../lib/conversations';

interface Message {
  id: string;
  role: 'caller' | 'bot' | 'system' | 'operator';
  body: string;
  created_at: string;
}

// Server component: pass the operator's timezone or this renders in UTC.
function fmt(iso: string, timeZone: string | undefined): string {
  return new Date(iso).toLocaleString('en-US', {
    ...(timeZone ? { timeZone } : {}),
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

export default async function ConversationDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<JSX.Element> {
  const { id } = await params;

  let data: { conversation: Conversation; messages: Message[] } | null = null;
  let error: string | null = null;
  const [convoR, operatorR] = await Promise.allSettled([
    apiAsUser<{ conversation: Conversation; messages: Message[] }>(`/v1/conversations/${id}/messages`),
    apiAsUser<{ timezone: string }>('/v1/operators/me'),
  ]);
  if (convoR.status === 'fulfilled') data = convoR.value;
  else error = convoR.reason instanceof ApiError ? convoR.reason.message : 'Could not load conversation';
  const tz = operatorR.status === 'fulfilled' ? operatorR.value?.timezone : undefined;

  return (
    <div className="space-y-6">
      <div>
        <Link href="/conversations" className="text-sm text-accent no-underline hover:underline">
          ← All conversations
        </Link>
      </div>

      {error || !data ? (
        <p className="text-sm text-red-600">Couldn&apos;t load this conversation: {error ?? 'not found'}</p>
      ) : (
        <>
          <header className="rounded-lg border border-slate-200 bg-white p-4">
            <h1 className="font-display text-xl font-semibold text-ink">
              Conversation with {formatPhone(data.conversation.caller_phone_e164)}
            </h1>
            <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted">
              <span>{conversationLabel(data.conversation.status)}</span>
              {data.conversation.outcome ? <span>{conversationLabel(data.conversation.outcome)}</span> : null}
              <span>Started: {fmt(data.conversation.started_at, tz)}</span>
            </div>
            {data.conversation.summary ? (
              <p className="mt-3 text-sm text-ink">{data.conversation.summary}</p>
            ) : null}
          </header>

          <ConversationActions conversation={data.conversation} />

          <section className="space-y-3">
            <h2 className="text-sm font-semibold text-ink">Messages</h2>
            {data.messages.length === 0 ? (
              <p className="text-sm text-muted">No messages in this conversation.</p>
            ) : (
              <ul className="space-y-2">
                {data.messages.map((m) => {
                  const isCaller = m.role === 'caller';
                  const isSystem = m.role === 'system';
                  const isOperator = m.role === 'operator';
                  return (
                    <li
                      key={m.id}
                      className={`flex ${isCaller ? 'justify-start' : isSystem ? 'justify-center' : 'justify-end'}`}
                    >
                      <div
                        className={`max-w-[80%] rounded-2xl px-3.5 py-2 text-sm ${
                          isSystem
                            ? 'bg-slate-100 text-muted italic text-xs'
                            : isCaller
                              ? 'bg-slate-100 text-ink'
                              : isOperator
                                ? 'bg-emerald-700 text-white'
                                : 'bg-accent text-white'
                        }`}
                      >
                        <div className="whitespace-pre-wrap break-words">{m.body}</div>
                        <div
                          className={`mt-1 text-[10px] ${isCaller || isSystem ? 'text-muted' : 'text-white/70'}`}
                        >
                          {isCaller ? 'Caller' : isSystem ? 'System' : isOperator ? 'You' : 'Assistant'} · {fmt(m.created_at, tz)}
                        </div>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        </>
      )}
    </div>
  );
}
