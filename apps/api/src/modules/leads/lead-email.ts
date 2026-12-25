import { brandedEmailHtml, escapeHtml } from '../../common/email/email-layout';

export interface LeadEmail {
  readonly subject: string;
  readonly html: string;
  readonly text: string;
}

/** Email to the admins about a new signup. Pure builder, no I/O. */
export function newLeadEmail(args: {
  businessName: string;
  email: string;
  phoneE164: string;
  /** The rep who owns the lead, or null when nobody does yet. */
  ownerEmail: string | null;
  addedByRep: boolean;
  appUrl: string;
}): LeadEmail {
  const facts: ReadonlyArray<[string, string]> = [
    ['Business', args.businessName],
    ['Email', args.email],
    // The full number is one click away in admin.
    ['Phone', `•••${args.phoneE164.slice(-4)}`],
    ['Sales rep', args.ownerEmail ?? 'Nobody yet. Pick one on the leads page.'],
  ];
  const intro = args.addedByRep ? 'A sales rep added a new client.' : 'Someone just signed up.';
  const cta = { label: 'Open leads in admin', href: `${args.appUrl}/admin/leads` };
  return {
    subject: `New signup: ${args.businessName}`,
    html: brandedEmailHtml({
      heading: `New signup: ${escapeHtml(args.businessName)}`,
      bodyHtml:
        `<p style="margin:0 0 14px;">${escapeHtml(intro)}</p>` +
        `<p style="margin:0;">${facts
          .map(([k, v]) => `<strong>${escapeHtml(k)}:</strong> ${escapeHtml(v)}`)
          .join('<br>')}</p>`,
      cta,
    }),
    text: [intro, '', ...facts.map(([k, v]) => `${k}: ${v}`), '', `${cta.label}: ${cta.href}`].join('\n'),
  };
}
