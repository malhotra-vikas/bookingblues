'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useState } from 'react';

import { type Conversation, formatPhone, hasOpenEmergency } from '../../lib/conversations';
import { operatorFetch } from './operator-api';

const POLL_MS = 20_000;

/** On every signed-in page: emergencies, and callers the assistant handed to the operator. */
export function WaitingCallersBanner(): JSX.Element | null {
  const pathname = usePathname();
  const [waiting, setWaiting] = useState<ReadonlyArray<Conversation>>([]);

  useEffect(() => {
    let stopped = false;
    const load = async (): Promise<void> => {
      if (document.visibilityState !== 'visible') return;
      try {
        const res = await operatorFetch<{ data: Conversation[] }>('/v1/conversations?needs_you=true');
        if (!stopped) setWaiting(res.data);
      } catch {
        // No operator profile yet, or offline: keep what's shown and try again.
      }
    };
    const onVisible = (): void => void load();
    void load();
    const timer = setInterval(onVisible, POLL_MS);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      stopped = true;
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [pathname]);

  const others = waiting.filter((c) => pathname !== `/conversations/${c.id}`);
  if (others.length === 0) return null;
  const emergencies = others.filter(hasOpenEmergency);
  const shown = (emergencies.length > 0 ? emergencies : others).slice(0, 3);
  const more = others.length - shown.length;

  return (
    <div
      role="status"
      className={`border-b ${
        emergencies.length > 0 ? 'border-red-700 bg-red-600 text-white' : 'border-amber-300 bg-amber-100 text-ink'
      }`}
    >
      <div className="mx-auto flex max-w-5xl flex-wrap items-center gap-x-4 gap-y-1 px-6 py-2.5 text-sm">
        <strong>
          {emergencies.length > 0
            ? 'Emergency:'
            : others.length === 1
              ? 'A caller needs you:'
              : `${others.length} callers need you:`}
        </strong>
        {shown.map((c) => (
          <Link key={c.id} href={`/conversations/${c.id}`} className="font-medium text-inherit underline">
            {formatPhone(c.caller_phone_e164)}
          </Link>
        ))}
        {more > 0 ? (
          <Link href="/conversations?show=needs_you" className="text-inherit underline">
            {more} more waiting
          </Link>
        ) : null}
      </div>
    </div>
  );
}
