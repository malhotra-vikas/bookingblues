import Link from 'next/link';
import { redirect } from 'next/navigation';
import type { ReactNode } from 'react';

import { LegalFooter } from '../../components/LegalFooter';
import { SignOutButton } from '../../components/SignOutButton';
import { getSupabaseServerClient } from '../../lib/supabase/server';

/**
 * Admin shell — distinct from the operator dashboard layout in two ways:
 *   1. A persistent red banner so staff never confuse a customer's view with
 *      their own privileged surface.
 *   2. A second auth gate. Middleware already redirects non-admins away, but
 *      the layout double-checks because middleware can be bypassed by
 *      misconfigured matchers and we'd rather fail closed.
 */
export default async function AdminLayout({ children }: { children: ReactNode }): Promise<JSX.Element> {
  const supabase = await getSupabaseServerClient();
  const { data } = await supabase.auth.getUser();
  if (!data.user) redirect('/login');
  const role = (data.user.app_metadata as { role?: unknown } | undefined)?.role;
  if (role !== 'admin') redirect('/dashboard');

  return (
    <div className="min-h-screen flex flex-col">
      <div className="bg-red-700 dark:bg-red-900 px-6 py-1.5 text-center text-xs font-semibold uppercase tracking-wide text-white">
        Randy&apos;s Wrench Admin · Internal use only · Every action is logged
      </div>
      <header className="border-b border-red-100 dark:border-red-900/50 bg-paper dark:bg-slate-900 px-6 py-3 flex flex-wrap items-center gap-x-6 gap-y-2">
        <Link href="/admin" className="font-semibold text-red-700 dark:text-red-400 no-underline">
          BB · Admin
        </Link>
        <nav className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
          <Link href="/admin" className="no-underline">
            Overview
          </Link>
          <Link href="/admin/health" className="no-underline">
            Health
          </Link>
          <Link href="/admin/usage" className="no-underline">
            Usage
          </Link>
          <Link href="/admin/leads" className="no-underline">
            Leads
          </Link>
          <Link href="/admin/operators" className="no-underline">
            Operators
          </Link>
          <Link href="/admin/sales" className="no-underline">
            Sales reps
          </Link>
          <Link href="/admin/sales-calculator" className="no-underline">
            Sales Calculator
          </Link>
        </nav>
        <div className="ml-auto flex items-center gap-3 text-sm text-muted">
          <Link href="/dashboard" className="no-underline text-ink dark:text-slate-200">
            ← Exit admin
          </Link>
          <span className="hidden sm:inline dark:text-slate-400">{data.user.email}</span>
          <SignOutButton />
        </div>
      </header>
      <main className="flex-1 px-6 py-6 max-w-6xl w-full mx-auto">{children}</main>
      <footer className="border-t border-slate-200 dark:border-slate-800 mt-12">
        <div className="max-w-6xl mx-auto px-6 py-8">
          <LegalFooter variant="marketing" />
        </div>
      </footer>
    </div>
  );
}
