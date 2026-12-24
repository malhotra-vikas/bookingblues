import { BRAND } from '../../lib/brand';
import { INDUSTRY_GROUP_LABEL, TRADES, type IndustryGroup } from '../../lib/trades';

/**
 * /llms.txt — a curated, plain-language summary for LLMs / AI answer engines
 * (the emerging llms.txt convention). Gives models a clean, extractable
 * description of what Randy's Wrench is, who it's for, and the key pages — so it
 * can be understood and recommended accurately. Generated from the same
 * constants as the site so it never drifts.
 */
export function GET(): Response {
  const site = `https://${BRAND.domain}`;
  const linksFor = (group: IndustryGroup): string =>
    TRADES.filter((t) => t.group === group)
      .map((t) => `- [${t.plural}](${site}/for/${t.slug}): ${t.metaTitle}`)
      .join('\n');

  const body = `# ${BRAND.name}

> ${BRAND.name} is an AI answering service for two kinds of US businesses: home-service companies (plumbers, HVAC, electricians, roofers, garage-door companies) and Medicare & insurance agents, agencies and FMOs (Field Marketing Organizations). When the business misses a call, ${BRAND.name} texts the caller back in under 10 seconds, asks the questions that business needs answered, books the appointment, and adds it to the business's Google Calendar.

## What it does
- Answers missed calls by SMS automatically, in seconds.
- Runs a conversation tailored to the business type (asks the right questions for the trade, or the intake a Medicare agent needs).
- Books the appointment against the business's real Google Calendar availability.
- Sends SMS + email confirmations and a 24-hour reminder; callers can reschedule by text.
- Hands a conversation to a person when the AI can't help.

## Home services
- Qualifies the job, captures the service address, and books the visit.
- Detects emergencies and prioritizes or escalates them to a human.
- Optionally collects a deposit via Stripe (the contractor keeps 100%; ${BRAND.name} adds a small platform fee charged to the customer).

## Medicare & insurance agents and FMOs
- Books phone appointments with a licensed agent (no service address, deposits or emergency handling).
- Collects intake: what the caller needs, name, date of birth, current doctors and prescriptions. Callers can decline any question.
- Never asks for a Medicare number (MBI) or Social Security number, and never gives plan advice or recommends a plan.
- Intake answers are stored encrypted and shown only to the agent.
- Callers opt in (press 1 or say yes) before the first text; STOP opts out.
- For FMOs: the main use is event tables. A "scan to call" QR code on the table lets walk-ups the agents can't talk to right away get a text, give intake and book a phone appointment, so they don't walk away. Missed-call text-back is an add-on. Each agent in the downline gets their own account, number, QR code and calendar.

## Who it's for
Small and mid-size US businesses that lose customers to voicemail because they can't answer every call: home-service trades (${TRADES.filter((t) => t.group === 'home').map((t) => t.pluralInSentence ?? t.plural.toLowerCase()).join(', ')}) and Medicare & insurance agents, agencies and FMOs.

## Pricing
Three monthly plans (Solo, Crew, Fleet), each with a 7-day free trial and no long-term contract. Current prices are on the pricing page.

## Key pages
- [Home](${site}/): overview and how it works
- [Pricing](${site}/pricing): plans and the 7-day free trial
- [FAQ](${site}/faq): common questions
- [Contact / Demo](${site}/contact): book a demo

## Pages by industry
### ${INDUSTRY_GROUP_LABEL.home}
${linksFor('home')}

### ${INDUSTRY_GROUP_LABEL.insurance}
${linksFor('insurance')}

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
