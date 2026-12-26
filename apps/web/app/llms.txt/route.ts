import { BRAND } from '../../lib/brand';
import { TRADES, pluralInSentence } from '../../lib/trades';

/**
 * /llms.txt — a curated, plain-language summary for LLMs / AI answer engines
 * (the emerging llms.txt convention). Gives models a clean, extractable
 * description of what Randy's Wrench is, who it's for, and the key pages — so it
 * can be understood and recommended accurately. Generated from the same
 * constants as the site so it never drifts.
 */
export function GET(): Response {
  const site = `https://${BRAND.domain}`;
  const tradeLinks = TRADES.map(
    (t) => `- [${t.plural}](${site}/for/${t.slug}): ${t.metaTitle}`,
  ).join('\n');

  const body = `# ${BRAND.name}

> ${BRAND.name} is an AI answering service for US home-service companies (plumbers, HVAC, electricians, roofers, garage-door companies). When the business misses a call, ${BRAND.name} texts the caller back within seconds, asks the questions that business needs answered, books the appointment, and adds it to the business's Google Calendar.

## What it does
- Answers missed calls by SMS automatically, in seconds.
- Runs a conversation tailored to the trade, so it asks the right questions about the job.
- Books the appointment against the business's real Google Calendar availability.
- Sends SMS + email confirmations and a 24-hour reminder; callers can reschedule by text.
- Hands a conversation to a person when the AI can't help.

## Home services
- Qualifies the job, captures the service address, and books the visit.
- Detects emergencies and prioritizes or escalates them to the contractor.
- Optionally collects a deposit via Stripe (the contractor's deposit is not reduced by ${BRAND.name}, only by Stripe's card processing fee; ${BRAND.name} adds a 15% platform fee charged to the customer).

## Who it's for
Small and mid-size US businesses that lose customers to voicemail because they can't answer every call: home-service trades (${TRADES.map(pluralInSentence).join(', ')}).

## Pricing
One plan, Solo, billed monthly or annually, with a 7-day free trial and no long-term contract. The current price is on the pricing page.

## Key pages
- [Home](${site}/): overview and how it works
- [Pricing](${site}/pricing): the Solo plan and the 7-day free trial
- [FAQ](${site}/faq): common questions
- [Contact / Demo](${site}/contact): book a demo

## Pages by trade
${tradeLinks}

## Company
${BRAND.name} is operated by ${BRAND.legalEntity}. Support: ${BRAND.supportEmail}. Sales: ${BRAND.salesEmail}.
`;

  return new Response(body, {
    headers: {
      'content-type': 'text/plain; charset=utf-8',
      'cache-control': 'public, max-age=3600',
    },
  });
}
