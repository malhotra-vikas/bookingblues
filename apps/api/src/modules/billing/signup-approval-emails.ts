/**
 * Emails for the temporary signup approval: one to the admins when a new
 * account is waiting, one to the operator once approved. Pure builders, no I/O.
 */
import { brandedEmailHtml, escapeHtml } from '../../common/email/email-layout';

export interface ApprovalEmail {
  readonly subject: string;
  readonly html: string;
  readonly text: string;
}

export function pendingApprovalAdminEmail(args: {
  businessName: string;
  operatorEmail: string | null;
  category: string | null;
  operatorId: string;
  appUrl: string;
}): ApprovalEmail {
  const href = `${args.appUrl}/admin/operators/${args.operatorId}`;
  const facts: Array<[string, string]> = [
    ['Business', args.businessName],
    ['Login email', args.operatorEmail ?? 'unknown'],
    ['Category', args.category ?? 'not picked yet'],
  ];
  const intro =
    "A new account finished checkout and is waiting for your approval. They can set everything up except their Randy's Wrench number. Their free trial starts when you approve them.";
  const factsHtml = facts.map(([k, v]) => `<strong>${escapeHtml(k)}:</strong> ${escapeHtml(v)}`).join('<br>');
  return {
    subject: `New signup waiting for approval: ${args.businessName}`,
    html: brandedEmailHtml({
      heading: 'A new signup needs your approval',
      bodyHtml: `<p style="margin:0 0 14px;">${escapeHtml(intro)}</p><p style="margin:0;">${factsHtml}</p>`,
      cta: { label: 'Review in admin', href },
    }),
    text: [
      'A new signup needs your approval',
      '',
      intro,
      '',
      ...facts.map(([k, v]) => `${k}: ${v}`),
      '',
      `Review in admin: ${href}`,
    ].join('\n'),
  };
}

export function approvedOperatorEmail(args: {
  businessName: string;
  trialEndsAt: string | null;
  appUrl: string;
}): ApprovalEmail {
  const href = `${args.appUrl}/onboarding`;
  const trialLine = args.trialEndsAt
    ? `Your free trial starts today and runs until ${formatDate(args.trialEndsAt)}.`
    : null;
  const lines = [
    `Good news: ${args.businessName} is approved.`,
    "You can now pick your Randy's Wrench number and finish setup. Once your missed calls forward to it, we start texting your callers back.",
    ...(trialLine ? [trialLine] : []),
  ];
  return {
    subject: "You’re approved: pick your Randy's Wrench number",
    html: brandedEmailHtml({
      heading: 'Your account is approved',
      bodyHtml: lines.map((l) => `<p style="margin:0 0 14px;">${escapeHtml(l)}</p>`).join(''),
      cta: { label: 'Pick your number', href },
    }),
    text: ['Your account is approved', '', ...lines, '', `Pick your number: ${href}`].join('\n'),
  };
}

function formatDate(iso: string): string {
  return new Date(iso).toLocaleDateString('en-US', {
    month: 'long',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  });
}
