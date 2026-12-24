import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';

import { FoundingPromoBanner } from '../../../../components/FoundingPromoBanner';
import { JsonLd } from '../../../../components/JsonLd';
import { BRAND } from '../../../../lib/brand';
import { getPromo } from '../../../../lib/plans';
import {
  INDUSTRY_GROUP_LABEL,
  TRADES,
  pluralInSentence,
  tradeBySlug,
} from '../../../../lib/trades';

export function generateStaticParams(): Array<{ trade: string }> {
  return TRADES.map((t) => ({ trade: t.slug }));
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ trade: string }>;
}): Promise<Metadata> {
  const { trade } = await params;
  const t = tradeBySlug(trade);
  if (!t) return {};
  return {
    title: t.metaTitle,
    description: t.metaDescription,
    alternates: { canonical: `/for/${t.slug}` },
    openGraph: {
      title: t.metaTitle,
      description: t.metaDescription,
      url: `https://${BRAND.domain}/for/${t.slug}`,
    },
  };
}

export default async function TradePage({
  params,
}: {
  params: Promise<{ trade: string }>;
}): Promise<JSX.Element> {
  const { trade } = await params;
  const t = tradeBySlug(trade);
  if (!t) notFound();
  const promo = await getPromo();
  const audience = pluralInSentence(t);
  const isOffice = t.group === 'insurance';
  const demoFirst = t.primaryCta === 'demo';
  const cardTitles = t.cardTitles ?? {
    first: `Jobs ${BRAND.name} books for you`,
    second: 'Emergencies it catches instantly',
  };
  const howItWorks = t.howItWorks ?? [
    `A customer calls your ${t.business} and you can’t pick up.`,
    `Their call forwards to your ${BRAND.name} number, which texts them back in seconds.`,
    'The AI asks the right questions, checks your calendar, and books the job.',
    'The appointment lands on your Google Calendar with the address and details.',
  ];
  const ctaHeading =
    t.ctaHeading ?? `Stop losing ${audience.replace(/s$/, '')} jobs to voicemail`;
  const benefitBullets = t.benefits.every((b): b is string => typeof b === 'string')
    ? (t.benefits as readonly string[])
    : null;
  const benefitBlocks = t.benefits.filter(
    (b): b is { title: string; body: string } => typeof b !== 'string',
  );
  const sameGroup = TRADES.filter((o) => o.slug !== t.slug && o.group === t.group);
  const otherGroup = TRADES.filter((o) => o.group !== t.group);

  const faqJsonLd = {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: t.faq.map((f) => ({
      '@type': 'Question',
      name: f.q,
      acceptedAnswer: { '@type': 'Answer', text: f.a },
    })),
  };
  // Service schema — describes the answering service for this specific trade so
  // AI engines can answer "answering service for {trade}" with Randy's Wrench.
  const serviceJsonLd = {
    '@context': 'https://schema.org',
    '@type': 'Service',
    name: `AI answering service for ${audience}`,
    serviceType: isOffice
      ? 'AI missed-call text-back & phone-appointment booking service'
      : 'AI answering & appointment-booking service',
    provider: { '@type': 'Organization', name: BRAND.name, url: `https://${BRAND.domain}` },
    areaServed: 'US',
    description: t.metaDescription,
    audience: { '@type': 'BusinessAudience', name: t.plural },
    url: `https://${BRAND.domain}/for/${t.slug}`,
  };

  return (
    <div className="px-6 py-12 max-w-4xl mx-auto">
      <JsonLd data={faqJsonLd} />
      <JsonLd data={serviceJsonLd} />
      <FoundingPromoBanner promo={promo} className="mb-8 max-w-2xl mx-auto" />

      {/* Hero */}
      <header className="text-center max-w-2xl mx-auto">
        <p className="text-xs font-semibold tracking-[0.16em] uppercase text-accent">
          {t.eyebrow ?? `For ${t.plural}`}
        </p>
        <h1 className="mt-2 text-3xl sm:text-4xl font-semibold tracking-tight text-ink dark:text-slate-100">
          {t.h1}
        </h1>
        {t.intro.map((para, i) => (
          <p key={para} className={`${i === 0 ? 'mt-4' : 'mt-3'} text-muted`}>
            {para}
          </p>
        ))}
        <div className="mt-6 flex flex-wrap justify-center gap-3">
          {demoFirst ? (
            <>
              <DemoButton primary>Book a demo →</DemoButton>
              <TrialButton>Start free trial</TrialButton>
            </>
          ) : (
            <>
              <TrialButton primary>Start free trial →</TrialButton>
              <DemoButton>Book a demo</DemoButton>
            </>
          )}
        </div>
      </header>

      {/* What it books + second list (emergencies for trades, intake/guardrails for insurance) */}
      <section className="mt-14 grid gap-4 sm:grid-cols-2">
        <Card title={cardTitles.first}>
          {t.jobTypes.map((j) => (
            <Bullet key={j}>{j}</Bullet>
          ))}
        </Card>
        <Card title={cardTitles.second}>
          {t.emergencies.map((e) => (
            <Bullet key={e}>{e}</Bullet>
          ))}
        </Card>
      </section>

      {/* Why */}
      <section className="mt-8">
        <h2 className="text-xl font-semibold text-ink dark:text-slate-100">
          Why {audience} use {BRAND.name}
        </h2>
        {benefitBullets ? (
          <ul className="mt-4 grid gap-2 sm:grid-cols-2 text-sm text-ink dark:text-slate-100">
            {benefitBullets.map((b) => (
              <Bullet key={b}>{b}</Bullet>
            ))}
          </ul>
        ) : (
          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            {benefitBlocks.map((b) => (
              <div key={b.title} className="border-t border-slate-200 dark:border-slate-800 pt-4">
                <h3 className="font-medium text-ink dark:text-slate-100">{b.title}</h3>
                <p className="mt-1 text-sm text-muted">{b.body}</p>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* How it works */}
      <section className="mt-10 rounded-2xl bg-slate-50 dark:bg-slate-900 p-6">
        <h2 className="text-xl font-semibold text-ink dark:text-slate-100">How it works</h2>
        <ol className="mt-4 space-y-2 text-sm text-muted list-decimal pl-5">
          {howItWorks.map((step) => (
            <li key={step}>{step}</li>
          ))}
        </ol>
      </section>

      {/* FAQ */}
      <section className="mt-10">
        <h2 className="text-xl font-semibold text-ink dark:text-slate-100">Questions from {audience}</h2>
        <dl className="mt-4 space-y-4">
          {t.faq.map((f) => (
            <div key={f.q} className="border-t border-slate-200 dark:border-slate-800 pt-4">
              <dt className="font-medium text-ink dark:text-slate-100">{f.q}</dt>
              <dd className="mt-1 text-sm text-muted">{f.a}</dd>
            </div>
          ))}
        </dl>
      </section>

      {/* CTA */}
      <section className="mt-12 text-center">
        <h2 className="text-2xl font-semibold text-ink dark:text-slate-100">{ctaHeading}</h2>
        <p className="mt-2 text-muted max-w-2xl mx-auto">
          {t.ctaBody ?? '7-day free trial. No charge until day 8. Cancel in 2 clicks.'}
        </p>
        <div className="mt-5 flex flex-wrap justify-center gap-3">
          {demoFirst ? (
            <>
              <DemoButton primary>Book a demo →</DemoButton>
              <TrialButton>Start your free trial</TrialButton>
            </>
          ) : (
            <TrialButton primary>Start your free trial →</TrialButton>
          )}
        </div>
        <p className="mt-4 text-sm text-muted">
          See <Link href="/pricing" className="underline">pricing</Link>
          {sameGroup.length > 0 ? (
            <>
              {' · '}Also for <LinkList items={sameGroup} />
            </>
          ) : null}
        </p>
        {otherGroup.length > 0 ? (
          <p className="mt-1 text-sm text-muted">
            {INDUSTRY_GROUP_LABEL[isOffice ? 'home' : 'insurance']}: <LinkList items={otherGroup} />
          </p>
        ) : null}
      </section>
    </div>
  );
}

const PRIMARY_BTN =
  'inline-flex items-center justify-center rounded-xl bg-brand-sheen px-5 py-3 text-base font-semibold text-white no-underline shadow-glow transition-all duration-300 hover:-translate-y-0.5';
const SECONDARY_BTN =
  'inline-flex items-center justify-center rounded-xl border border-slate-300 dark:border-slate-700 px-5 py-3 text-base font-semibold text-ink dark:text-slate-100 no-underline transition-all duration-300 hover:border-accent/40 hover:bg-accent-soft';

function TrialButton({ primary, children }: { primary?: boolean; children: React.ReactNode }): JSX.Element {
  return (
    <Link href="/signup" className={primary ? PRIMARY_BTN : SECONDARY_BTN}>
      {children}
    </Link>
  );
}

function DemoButton({ primary, children }: { primary?: boolean; children: React.ReactNode }): JSX.Element {
  return (
    <a
      href={BRAND.demoBookingUrl}
      target="_blank"
      rel="noopener noreferrer"
      className={primary ? PRIMARY_BTN : SECONDARY_BTN}
    >
      {children}
    </a>
  );
}

function LinkList({ items }: { items: ReadonlyArray<{ slug: string; plural: string; pluralInSentence?: string }> }): JSX.Element {
  return (
    <>
      {items.map((o, i) => (
        <span key={o.slug}>
          <Link href={`/for/${o.slug}`} className="underline">
            {o.pluralInSentence ?? o.plural.toLowerCase()}
          </Link>
          {i < items.length - 1 ? ', ' : ''}
        </span>
      ))}
    </>
  );
}

function Card({ title, children }: { title: string; children: React.ReactNode }): JSX.Element {
  return (
    <div className="rounded-2xl border border-slate-200/70 dark:border-slate-800 bg-white/80 dark:bg-slate-900/80 p-5">
      <p className="text-xs font-semibold tracking-[0.14em] uppercase text-accent">{title}</p>
      <ul className="mt-3 space-y-2 text-sm text-ink dark:text-slate-100">{children}</ul>
    </div>
  );
}

function Bullet({ children }: { children: React.ReactNode }): JSX.Element {
  return (
    <li className="flex items-start gap-2">
      <svg
        width="14"
        height="14"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.4"
        strokeLinecap="round"
        strokeLinejoin="round"
        className="text-accent mt-1 shrink-0"
        aria-hidden="true"
      >
        <path d="m5 12 5 5L20 7" />
      </svg>
      <span>{children}</span>
    </li>
  );
}
