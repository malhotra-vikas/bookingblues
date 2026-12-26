/**
 * Emails sent when a caller needs a person: the bot handed them over ("I've passed
 * your message to the team — someone will reach out shortly"), the bot failed to
 * answer, or a handed-over caller texted again. The operator is
 * the one who follows up and is also texted (sms-templates.ts). Pure builders, no I/O.
 */
import parsePhoneNumber from 'libphonenumber-js';

import { brandedEmailHtml, escapeHtml } from '../../common/email/email-layout';
import { escalationHandoffSms } from '../conversations/templates/sms-templates';

export interface HandoffAudienceContent {
  /** Plain-English reason. */
  readonly why: string;
  /** Extra steps after the standard "contact the caller" / "check the operator followed up" step. */
  readonly steps: ReadonlyArray<string>;
  /** Short technical note (admins only). */
  readonly technical?: string;
}

export interface HandoffEmailContent {
  readonly operator: HandoffAudienceContent;
  readonly admin: HandoffAudienceContent;
  /** One line for the text to the operator's phone. */
  readonly sms: string;
}

export interface HandoffEmail {
  readonly subject: string;
  readonly html: string;
  readonly text: string;
}

const TURN_CAP_PREFIX = 'turn_cap';

/** Email copy for a bot handoff that isn't a failed booking (escalate_to_human, turn cap). */
export function botHandoffEmailContent(reasonText: string): HandoffEmailContent {
  const turnCap = reasonText.toLowerCase().startsWith(TURN_CAP_PREFIX);
  const why = turnCap
    ? 'The conversation reached the message limit without a booking, so the assistant stopped and handed it to a person.'
    : `The assistant handed this caller to a person. Its note: “${reasonText.trim()}”`;
  return {
    operator: { why, steps: [] },
    admin: { why, steps: [] },
    sms: turnCap ? 'The assistant could not get them booked.' : `Reason: ${reasonText.trim()}`,
  };
}

/** Email copy for a conversation the assistant couldn't answer (e.g. an OpenAI outage). */
export function assistantDownEmailContent(error: string): HandoffEmailContent {
  return {
    operator: { why: "The assistant had a technical problem and couldn't answer this caller.", steps: [] },
    admin: {
      why: 'The assistant failed to answer. It will try again if the caller texts back.',
      steps: ['If this keeps happening, check the API logs and the OpenAI account.'],
      technical: error.replace(/\s+/g, ' ').slice(0, 160),
    },
    sms: "The assistant had a technical problem and couldn't answer them.",
  };
}

/** A caller paid the deposit but isn't on the calendar. */
export function paidNotBookedEmailContent(args: {
  businessName: string;
  when: string;
  slotTaken: boolean;
  err?: unknown;
}): HandoffEmailContent {
  const why = args.slotTaken
    ? `The caller paid the deposit for ${args.when} after the hold on that time had run out, and the time is no longer free.`
    : `The caller paid the deposit for ${args.when}, but the appointment couldn't be added to the calendar.`;
  return {
    operator: {
      why,
      steps: args.slotTaken
        ? ['Agree on another time and add it to your calendar, or refund the deposit from the appointment on your dashboard.']
        : [
            `Confirm ${args.when} with the caller. We keep trying to add it to your calendar.`,
            'If Google Calendar shows as disconnected in Settings, reconnect it.',
          ],
    },
    admin: {
      why,
      steps: ['Check that the operator contacts this caller: they have paid.'],
      ...(args.err
        ? { technical: String(args.err instanceof Error ? args.err.message : args.err).replace(/\s+/g, ' ').slice(0, 160) }
        : {}),
    },
    sms: args.slotTaken
      ? `They paid the deposit for ${args.when}, but that time is taken. Offer another time or refund them.`
      : `They paid the deposit for ${args.when}, but it isn't on your calendar yet.`,
  };
}

function formatPhone(e164: string): string {
  try {
    return parsePhoneNumber(e164)?.formatNational() ?? e164;
  } catch {
    return e164;
  }
}

function render(args: {
  heading: string;
  intro: string;
  facts: ReadonlyArray<[string, string]>;
  why: string;
  steps: ReadonlyArray<string>;
  technical?: string;
  cta: { label: string; href: string };
}): { html: string; text: string } {
  const factsHtml = args.facts
    .map(([k, v]) => `<strong>${escapeHtml(k)}:</strong> ${escapeHtml(v)}`)
    .join('<br>');
  const bodyHtml = [
    `<p style="margin:0 0 14px;">${escapeHtml(args.intro)}</p>`,
    `<p style="margin:0 0 14px;">${factsHtml}</p>`,
    `<p style="margin:0 0 6px;"><strong>Why:</strong> ${escapeHtml(args.why)}</p>`,
    `<p style="margin:14px 0 6px;"><strong>What to do:</strong></p>`,
    `<ol style="margin:0;padding-left:20px;">${args.steps.map((s) => `<li style="margin-bottom:6px;">${escapeHtml(s)}</li>`).join('')}</ol>`,
  ].join('');
  const text = [
    args.heading,
    '',
    args.intro,
    '',
    ...args.facts.map(([k, v]) => `${k}: ${v}`),
    '',
    `Why: ${args.why}`,
    '',
    'What to do:',
    ...args.steps.map((s, i) => `${i + 1}. ${s}`),
    '',
    `${args.cta.label}: ${args.cta.href}`,
    ...(args.technical ? ['', `Technical: ${args.technical}`] : []),
  ].join('\n');
  return {
    html: brandedEmailHtml({
      heading: escapeHtml(args.heading),
      bodyHtml,
      cta: args.cta,
      ...(args.technical ? { footnoteHtml: `Technical: ${escapeHtml(args.technical)}` } : {}),
    }),
    text,
  };
}

export function handoffEmails(args: {
  businessName: string;
  callerPhoneE164: string;
  conversationId: string;
  operatorId: string;
  appUrl: string;
  content: HandoffEmailContent;
  /** The last text the caller got. */
  callerWasTold?: string;
}): { operator: HandoffEmail; admin: HandoffEmail } {
  const phone = formatPhone(args.callerPhoneE164);
  const last4 = args.callerPhoneE164.slice(-4);
  const intro = `Our assistant couldn't finish with this caller and told them: “${args.callerWasTold ?? escalationHandoffSms()}”`;

  const operator = render({
    heading: 'A caller needs you to follow up',
    intro,
    facts: [['Caller', phone]],
    why: args.content.operator.why,
    steps: [
      args.callerWasTold
        ? `Call or text the caller at ${phone}. Nobody else is following up with them.`
        : `Answer the caller at ${phone}: open the conversation and text them from there, reply to the text we sent your phone, or call. Nobody else is following up with them.`,
      ...args.content.operator.steps,
      ...(args.callerWasTold
        ? []
        : ['When you are done, open the conversation and close it, or let the assistant take over again.']),
    ],
    cta: { label: 'View the conversation', href: `${args.appUrl}/conversations/${args.conversationId}` },
  });

  // Admins get the last 4 only; the operator, who owns the customer, has the number.
  const admin = render({
    heading: `${args.businessName}: a caller needs a person`,
    intro,
    facts: [
      ['Operator', args.businessName],
      ['Caller', `•••${last4}`],
      ['Conversation', args.conversationId.slice(0, 8)],
    ],
    why: args.content.admin.why,
    steps: [
      `${args.businessName} was emailed the caller's number and is expected to follow up. Check with them if you think they missed it.`,
      ...args.content.admin.steps,
    ],
    ...(args.content.admin.technical ? { technical: args.content.admin.technical } : {}),
    cta: { label: 'Open the operator in admin', href: `${args.appUrl}/admin/operators/${args.operatorId}` },
  });

  return {
    operator: { subject: `A caller needs a reply: ${phone}`, ...operator },
    admin: { subject: `${args.businessName}: caller •••${last4} needs a person`, ...admin },
  };
}

/** A caller the assistant handed over has texted again; the assistant won't answer. */
export function callerReplyEmail(args: {
  callerPhoneE164: string;
  conversationId: string;
  appUrl: string;
  /** Null when the text may hold health details (insurance intake), which stay out of email. */
  messageBody: string | null;
}): HandoffEmail {
  const phone = formatPhone(args.callerPhoneE164);
  return {
    subject: `New text from ${phone}`,
    ...render({
      heading: 'A caller is waiting for you',
      intro: "The assistant handed this caller to you, so it won't answer their texts.",
      facts: [
        ['Caller', phone],
        ...(args.messageBody ? ([['They wrote', args.messageBody]] as Array<[string, string]>) : []),
      ],
      why: 'They sent a new text after the handoff.',
      steps: [
        `Open the conversation and text them back, or call ${phone}.`,
        'When you are done, open the conversation and close it, or let the assistant take over again.',
      ],
      cta: { label: 'View the conversation', href: `${args.appUrl}/conversations/${args.conversationId}` },
    }),
  };
}

/** A caller described an emergency. The assistant is still answering them. */
export function emergencyEmail(args: {
  callerPhoneE164: string;
  reason: string;
  conversationId: string;
  appUrl: string;
}): HandoffEmail {
  const phone = formatPhone(args.callerPhoneE164);
  return {
    subject: `EMERGENCY: ${phone}`,
    ...render({
      heading: 'A caller has an emergency',
      intro: 'The assistant is still answering them, but they may need you right now.',
      facts: [['Caller', phone]],
      why: args.reason,
      steps: [
        `Call them at ${phone}.`,
        'Or open the conversation and text them from there. The assistant stops as soon as you do.',
      ],
      cta: { label: 'View the conversation', href: `${args.appUrl}/conversations/${args.conversationId}` },
    }),
  };
}
