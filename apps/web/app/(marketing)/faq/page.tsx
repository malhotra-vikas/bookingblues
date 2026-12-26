import type { Metadata } from 'next';

import { JsonLd } from '../../../components/JsonLd';
import { BRAND } from '../../../lib/brand';
import { getPlanPrices, usd } from '../../../lib/plans';

export const metadata: Metadata = {
  title: 'FAQ',
  description:
    'How does AI call recovery work? What about emergencies? Pricing, deposits, trade support, and your data — your questions answered.',
  alternates: { canonical: '/faq' },
};

export default async function FaqPage(): Promise<JSX.Element> {
  const prices = await getPlanPrices();
  const items: Array<{ q: string; a: string }> = [
    {
      q: "Does Randy's Wrench work for HVAC, roofing, and electrical — not just plumbing?",
      a: 'Yes. During onboarding you set your trade type, service area, job types, and the questions the AI should ask. An HVAC bot asks about system age and whether the issue is heating or cooling. A roofing bot asks about storm damage vs standard replacement. An electrical bot asks about sparks, burning smell, and whether the breaker tripped.',
    },
    {
      q: "What if the AI gives my customer wrong information?",
      a: `The AI can make mistakes, so you can read the full transcript of every conversation in your dashboard. It only books times that are free on your calendar, and when it gets stuck it stops, then texts and emails you so you can take over. You can also step into any conversation yourself from the dashboard. If something went wrong, contact us at ${BRAND.salesEmail} and we will make it right.`,
    },
    {
      q: "What if the AI tries to book a job I can't take?",
      a: "It books inside the business hours and service area you set, and it checks your Google Calendar first, so times you've blocked off aren't offered. Appointments are 60 minutes unless you change the length in settings, and it leaves 30 minutes for the drive between jobs. If one still doesn't work for you, cancel it from the dashboard and the caller gets a text.",
    },
    {
      q: 'What if a caller asks for a service I do not offer?',
      a: "During onboarding you tell the AI exactly what trade type and job types you handle (residential vs commercial, install vs repair, etc.). If a caller asks about work outside your scope, the bot declines politely and ends the conversation — it will not book a job you would have to refuse later. Out-of-scope handoff messages are logged so you can see what you turned away.",
    },
    {
      q: 'How long does setup take?',
      a: 'Plan on about half an hour. You pick your trade, hours and service area, choose a number, connect Google Calendar, and dial a short code from your phone to turn on call forwarding. We give you the exact code for your carrier.',
    },
    {
      q: 'How does the missed-call forwarding work?',
      a: `Your cell carrier supports conditional forwarding (a short code you dial). When you do not answer or your line is busy, the call goes to your ${BRAND.name} number, which texts the caller within seconds. We show you the exact code for Verizon, AT&T, T-Mobile, and US Cellular in the onboarding wizard. It takes a minute or two.`,
    },
    {
      q: 'What about real emergencies — burst pipes, gas smells?',
      a: "If a caller texts emergency keywords (burst pipe, no water, sewage backup, gas smell, carbon monoxide, no heat, no AC at extreme temperatures, sparks, exposed wires, flooding) the bot texts your phone and emails you right away with the caller's number, and flags the conversation in your dashboard. Call them, or answer by text from your phone or the dashboard. The bot keeps the conversation going until you step in.",
    },
    {
      q: 'Does it work with Jobber or Housecall Pro?',
      a: `Google Calendar is live today. Jobber and Housecall Pro integrations are in active development — appointments will sync automatically to your dispatch software. ServiceTitan is on the roadmap after that. If you are on one of these already, you can still use ${BRAND.name} today via the Google Calendar sync.`,
    },
    {
      q: 'How does pricing work?',
      a: `There's one plan, Solo, at ${usd(prices.solo.monthlyUsd)}/mo or ${usd(prices.solo.annualUsd)}/yr (2 months free). It includes 80 AI conversations a month. A conversation is one person the AI talks with in a month, however many texts that takes. Deposit collection is off by default and you can turn it on anytime (Randy's Wrench adds 15% on top, charged to the customer).`,
    },
    {
      q: 'What happens if I reach 80 conversations?',
      a: `We don't bill you for extra usage. New callers past the limit get a "we'll call you back" text until your month resets, and people already talking to the AI can keep texting it. The same person texting again that month counts once. You get an email at 80% and 100% of your limit. If you regularly need more, email ${BRAND.salesEmail}.`,
    },
    {
      q: 'Is the booking deposit required?',
      a: "No. It's off by default, and you can turn it on anytime in settings. You set the deposit amount and we take nothing out of it. Stripe's card processing fee (about 3%) does come out. Randy's Wrench adds a 15% platform fee on top, charged to the customer in the same Stripe transaction. We never touch your funds.",
    },
    {
      q: 'What does the AI do if it cannot book?',
      a: 'If your calendar is full, the caller is outside your service area, or the job type is out of scope, the AI politely declines and ends the conversation. Declined conversations are logged in your dashboard so you can see what volume you are turning away.',
    },
    {
      q: 'What happens when my free trial ends?',
      a: 'Your card is charged on day 8 at your plan rate — or right away if you choose to end the trial early from your dashboard (for example, once you reach the 30-person trial limit). You will get an email reminder a few days before. Cancel before day 8 and you will not be charged. Your number is released after a 7-day grace period post-cancellation.',
    },
    {
      q: 'Is the free trial limited?',
      a: 'The trial covers up to 30 people, and there is one free trial per business. If you reach 30 before day 8, end the trial from your dashboard to start your plan right away with its full monthly limit.',
    },
    {
      q: 'Where does my customer data live?',
      a: `Postgres on Supabase, with row-level security so other subscribers on the platform can never see your data. Twilio holds the phone numbers, Google holds the calendar, Stripe holds the cards. ${BRAND.name} holds the conversation transcripts and appointment metadata only. The text transcript is visible to you, and to our staff when they need it for support.`,
    },
    {
      q: 'Can callers reschedule by text?',
      a: `Yes. A customer who texts to change the day or time of an upcoming appointment is offered open times within your business hours, and the AI moves the existing appointment — your calendar updates, the old time is released, any deposit and address stay with it, and the customer gets a text with the new time. It never books a second appointment just to change the time. Cancellations are handed to you, and customers can always call you directly.`,
    },
    {
      q: 'Can I cancel?',
      a: 'Yes — in 2 clicks from Settings → Billing. No email, no phone call, no minimum term. Your number is released after a 7-day grace period in case you change your mind.',
    },
  ];
  const faqJsonLd = {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: items.map((item) => ({
      '@type': 'Question',
      name: item.q,
      acceptedAnswer: { '@type': 'Answer', text: item.a },
    })),
  };
  return (
    <div className="px-6 py-12 max-w-2xl mx-auto">
      <JsonLd data={faqJsonLd} />
      <h1 className="text-3xl font-semibold">FAQ</h1>
      <p className="mt-2 text-muted text-sm">
        Still have questions? <a href={`mailto:${BRAND.salesEmail}`} className="underline">{BRAND.salesEmail}</a> or{' '}
        <a href={BRAND.demoBookingUrl} target="_blank" rel="noopener noreferrer" className="underline">
          book a demo
        </a>
        .
      </p>
      <dl className="mt-8 space-y-6">
        {items.map((item) => (
          <div key={item.q} className="border-t pt-4">
            <dt className="font-medium">{item.q}</dt>
            <dd className="mt-2 text-sm text-muted">{item.a}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}
