import { BRAND } from './brand';

/**
 * Per-trade landing-page content (SEO Tier 2). Each entry is deliberately
 * differentiated — real trade-specific jobs, emergencies, and terminology — so
 * the pages target distinct search intent and are NOT thin/duplicate doorway
 * pages. URL: /for/{slug}. Add a trade → it's picked up by the route,
 * generateStaticParams, and the sitemap automatically.
 */
export type IndustryGroup = 'home' | 'insurance';

/** Display labels for the two audiences, used by the footer, llms.txt and cross-links. */
export const INDUSTRY_GROUP_LABEL: Record<IndustryGroup, string> = {
  home: 'Home services',
  insurance: 'Medicare & insurance',
};

export interface Trade {
  /** URL slug, e.g. "plumbers". */
  slug: string;
  /**
   * Which audience the page belongs to. `insurance` pages describe the office
   * (phone-appointment) flow: no service address, deposits or emergencies.
   */
  group: IndustryGroup;
  /** Hero eyebrow; defaults to "For {plural}". */
  eyebrow?: string;
  /** Titles of the two top cards; default to "Jobs … books" / "Emergencies it catches". */
  cardTitles?: { first: string; second: string };
  /** Overrides the default trade "How it works" steps. */
  howItWorks?: string[];
  /** Closing CTA heading; defaults to "Stop losing {trade} jobs to voicemail". */
  ctaHeading?: string;
  /** Main button: self-serve trial (default) or a sales demo (channel buyers like FMOs). */
  primaryCta?: 'trial' | 'demo';
  /** Plural noun for headings, e.g. "Plumbers". */
  plural: string;
  /** Plural for mid-sentence use when lowercasing `plural` is wrong ("HVAC contractors", "FMOs"). */
  pluralInSentence?: string;
  /** Singular, e.g. "plumbing company". */
  business: string;
  metaTitle: string;
  metaDescription: string;
  h1: string;
  /** Two intro paragraphs (trade-specific). */
  intro: [string, string];
  /** Common job types this trade books. */
  jobTypes: string[];
  /** Emergency scenarios the AI recognizes for this trade. */
  emergencies: string[];
  /** The value-prop bullets, tailored. */
  benefits: string[];
  /** 2–3 trade-specific FAQ entries. */
  faq: Array<{ q: string; a: string }>;
}

export const TRADES: readonly Trade[] = [
  {
    slug: 'plumbers',
    group: 'home',
    plural: 'Plumbers',
    business: 'plumbing company',
    metaTitle: 'AI Answering Service for Plumbers — Never Miss a Call',
    metaDescription:
      'KeeprSteady texts back plumbing customers the second you miss a call, books the job, and adds it to your calendar. Burst pipes, water heaters, drains — booked while you’re under a sink. Free 7-day trial.',
    h1: 'The AI dispatcher that books plumbing jobs while you’re on the tools',
    intro: [
      'When you’re elbow-deep under a sink, you can’t answer the phone — and a homeowner with a burst pipe calls the next plumber on Google in under a minute. That missed call is a missed job, often an emergency job worth hundreds.',
      `${BRAND.name} answers for you. The moment a call goes unanswered, it texts the caller back in seconds, asks the right plumbing questions, checks your calendar, and books the visit — so you keep the job without stopping work.`,
    ],
    jobTypes: [
      'Burst and leaking pipes',
      'Water heater repair & replacement',
      'Clogged & backed-up drains',
      'Faucet, toilet & fixture installs',
      'Sump pump & sewer line issues',
      'Repiping & remodels',
    ],
    emergencies: [
      'Burst pipe flooding a basement',
      'No hot water / leaking water heater',
      'Sewage backing up into the home',
      'Main line break',
    ],
    benefits: [
      'Captures emergency calls after hours and on jobs — when plumbing emergencies actually happen',
      'Asks plumbing-specific questions (leak location, water shut off, fixture type) before booking',
      'Collects a deposit on the booking so no-shows cost you nothing',
      'Every confirmed job lands on your Google Calendar with the address and job details',
    ],
    faq: [
      {
        q: 'Can it handle after-hours plumbing emergencies?',
        a: 'Yes. Most plumbing emergencies — burst pipes, no hot water, sewage backups — happen nights and weekends. KeeprSteady responds instantly, flags the emergency to you, and books the soonest available slot (or a life-safety situation is handed straight to a human).',
      },
      {
        q: 'Will it know the difference between a leaky faucet and a flooded basement?',
        a: 'It asks. The AI is scoped to plumbing and asks about the issue, whether water is shut off, and urgency — so a true emergency is prioritized and a routine fixture swap is scheduled normally.',
      },
    ],
  },
  {
    slug: 'hvac',
    group: 'home',
    plural: 'HVAC Contractors',
    pluralInSentence: 'HVAC contractors',
    business: 'HVAC company',
    metaTitle: 'AI Answering Service for HVAC Contractors — Book More Calls',
    metaDescription:
      'KeeprSteady answers missed HVAC calls by text in seconds — no heat, no AC, system installs — books the job and adds it to your calendar. Capture peak-season demand you’re too busy to answer. Free 7-day trial.',
    h1: 'Book every no-heat and no-AC call — even at peak season',
    intro: [
      'On the first 95° day of summer or the first hard freeze, your phone rings off the hook and your techs are slammed. The calls you can’t pick up go straight to the competitor who answered — right when demand (and ticket size) is highest.',
      `${BRAND.name} catches those calls. It texts the homeowner back instantly, asks whether it’s heating or cooling, how old the system is, and books the diagnostic — so peak-season demand turns into booked revenue instead of voicemail.`,
    ],
    jobTypes: [
      'No-heat & no-cool service calls',
      'AC & furnace repair',
      'System replacement & installs',
      'Seasonal tune-ups & maintenance',
      'Thermostat & ductwork issues',
      'Heat pump service',
    ],
    emergencies: [
      'No heat in freezing weather',
      'No AC during a heat wave (with elderly or infants at home)',
      'Furnace short-cycling or smell of burning',
      'Frozen or leaking system',
    ],
    benefits: [
      'Absorbs peak-season call spikes your office can’t answer fast enough',
      'Qualifies the call (heating vs cooling, system age, symptoms) before it hits your schedule',
      'Prioritizes true comfort emergencies — no heat in a freeze, no AC with an infant at home',
      'Deposits reduce no-shows on diagnostics; every job syncs to your calendar',
    ],
    faq: [
      {
        q: 'Can it keep up when every call comes in on the same hot day?',
        a: 'That’s exactly when it earns its keep. KeeprSteady answers every missed call in parallel by text, so a heat-wave rush that would overflow your office instead becomes a full schedule.',
      },
      {
        q: 'Does it understand HVAC-specific questions?',
        a: 'Yes — it’s configured for your trade and asks whether the issue is heating or cooling, the system’s age, and the symptoms, so your tech rolls up already knowing the job.',
      },
    ],
  },
  {
    slug: 'electricians',
    group: 'home',
    plural: 'Electricians',
    business: 'electrical company',
    metaTitle: 'AI Answering Service for Electricians — Never Miss a Job',
    metaDescription:
      'KeeprSteady texts back electrical customers the moment you miss a call, screens for safety issues, and books the job to your calendar. Panels, outages, EV chargers — captured while you’re on a ladder. Free 7-day trial.',
    h1: 'Book electrical jobs without stopping to answer the phone',
    intro: [
      'You can’t take a call with your hands in a panel — and a homeowner with a dead circuit or a burning smell isn’t going to leave a voicemail. They call the next licensed electrician who picks up.',
      `${BRAND.name} answers for you. It texts the caller back in seconds, screens for safety (sparks, burning smell, exposed wiring), and books the visit — while handing genuine hazards straight to a human so nothing dangerous waits on a bot.`,
    ],
    jobTypes: [
      'Panel upgrades & replacements',
      'Dead outlets & circuits',
      'Lighting & fixture installs',
      'EV charger installation',
      'Rewiring & code corrections',
      'Generator & surge protection',
    ],
    emergencies: [
      'Burning smell or sparks from an outlet or panel',
      'Exposed or arcing wiring',
      'Partial power loss / repeated breaker trips',
      'Storm or water damage to electrical',
    ],
    benefits: [
      'Screens every call for electrical safety hazards before scheduling',
      'Hands true dangers (sparks, burning smell, exposed wire) to a human immediately',
      'Books routine work — panels, outlets, EV chargers — straight to your calendar',
      'Deposits on booking cut no-shows on quotes and installs',
    ],
    faq: [
      {
        q: 'What happens if a caller reports something dangerous?',
        a: 'The AI is built to recognize electrical hazards — sparks, a burning smell, exposed or arcing wiring — give the caller a safety instruction, and escalate straight to a person. It never tries to “book away” a life-safety issue.',
      },
      {
        q: 'Can it book EV charger and panel-upgrade quotes?',
        a: 'Yes. It captures the job details, checks your availability, and books the site visit or quote, syncing it to your Google Calendar with the address.',
      },
    ],
  },
  {
    slug: 'roofers',
    group: 'home',
    plural: 'Roofers',
    business: 'roofing company',
    metaTitle: 'AI Answering Service for Roofers — Capture Storm Calls',
    metaDescription:
      'KeeprSteady texts back roofing leads instantly — leaks, storm damage, replacements — books the inspection and adds it to your calendar. Never lose a post-storm call to a competitor again. Free 7-day trial.',
    h1: 'Turn every storm call into a booked roof inspection',
    intro: [
      'After a storm, the phones light up — and whoever books the inspection first usually wins the job. If your crew is on a roof and the office is swamped, those high-intent leads go to the competitor who answered.',
      `${BRAND.name} answers every one. It texts the homeowner back in seconds, asks whether it’s a leak, storm damage, or a full replacement, and books the inspection — so a storm surge becomes a booked pipeline instead of missed calls.`,
    ],
    jobTypes: [
      'Storm & hail damage inspections',
      'Roof leak repairs',
      'Full roof replacement',
      'Emergency tarping',
      'Gutter & flashing repair',
      'Insurance claim inspections',
    ],
    emergencies: [
      'Active roof leak during a storm',
      'Storm-torn or missing roof sections',
      'Tree or debris through the roof',
      'Water coming through the ceiling',
    ],
    benefits: [
      'Captures the post-storm call rush when demand spikes and timing wins the job',
      'Qualifies the lead (leak vs storm damage vs replacement) before booking',
      'Books inspections straight to your calendar with the property address',
      'Deposits filter tire-kickers and cut no-shows on inspections',
    ],
    faq: [
      {
        q: 'Can it handle a flood of calls after a hailstorm?',
        a: 'Yes — that’s the point. Every missed call gets an instant text back and a booked inspection, so a storm that overwhelms your office becomes a full inspection schedule instead of lost leads.',
      },
      {
        q: 'Does it work for insurance-claim inspections?',
        a: 'It books the inspection and captures the details; your team handles the claim itself. Every booking lands on your calendar with the address so nothing slips.',
      },
    ],
  },
  {
    slug: 'garage-door',
    group: 'home',
    plural: 'Garage Door Companies',
    business: 'garage door company',
    ctaHeading: 'Stop losing garage-door jobs to voicemail',
    metaTitle: 'AI Answering Service for Garage Door Companies',
    metaDescription:
      'KeeprSteady texts back garage-door customers instantly — broken springs, stuck doors, openers — books the repair and adds it to your calendar. Capture the same-day urgency you can’t answer on a job. Free 7-day trial.',
    h1: 'Book garage-door repairs while your techs are on calls',
    intro: [
      'A stuck garage door is a same-day problem — the customer can’t get their car out, or the house isn’t secure — so they call down the list until someone picks up. Miss that call and the job is gone in minutes.',
      `${BRAND.name} answers instantly. It texts the customer back, asks what’s wrong (broken spring, stuck door, opener issue), and books the repair — capturing the same-day urgency your techs are too busy to answer.`,
    ],
    jobTypes: [
      'Broken spring replacement',
      'Door off-track / stuck doors',
      'Opener repair & installation',
      'Cable & roller replacement',
      'New door installation',
      'Safety sensor issues',
    ],
    emergencies: [
      'Door stuck open — home not secure',
      'Car trapped inside the garage',
      'Door fell or came off its track',
      'Broken spring blocking access',
    ],
    benefits: [
      'Captures same-day urgency — stuck doors and security concerns can’t wait for a callback',
      'Asks the right questions (spring, opener, off-track) so the tech brings the right parts',
      'Books the repair straight to your calendar with the address',
      'Deposits cut no-shows on service calls',
    ],
    faq: [
      {
        q: 'Can it book same-day garage-door repairs?',
        a: 'Yes. It recognizes the urgency of a stuck or insecure door, checks your soonest availability, and books the repair — often before the customer would have reached a competitor’s voicemail.',
      },
      {
        q: 'Will the tech know what parts to bring?',
        a: 'The AI asks whether it’s a spring, opener, cable, or off-track issue and includes it in the booking, so your tech arrives prepared.',
      },
    ],
  },
  // ── Medicare & insurance (office / phone-appointment flow, category `insurance`) ──
  // Claims here must match what the insurance flow actually does (FAQ, CLAUDE.md §9.3/§16):
  // no MBI/SSN, no plan advice, encrypted intake, press-1 consent, call-window texts.
  {
    slug: 'medicare-agents',
    group: 'insurance',
    plural: 'Medicare Agents',
    pluralInSentence: 'Medicare agents',
    business: 'agency',
    eyebrow: 'For Medicare & insurance agents',
    metaTitle: 'AI Answering Service for Medicare Agents — Book Every Missed Call',
    metaDescription:
      'KeeprSteady texts back Medicare callers the moment you miss a call, collects the intake your agent needs, and books a phone appointment on your Google Calendar. Never asks for a Medicare or Social Security number. Free 7-day trial.',
    h1: 'Turn every missed Medicare call into a booked appointment',
    intro: [
      'During Annual Enrollment and turning-65 season you’re on back-to-back appointments, and a caller who reaches voicemail calls the next agent on their list. Every missed call is a client someone else enrolls.',
      `${BRAND.name} answers for you. It texts the caller back in seconds, finds out whether they’re new to Medicare, reviewing a plan or have a question, collects the details your agent needs, and books a phone appointment on your calendar. Plan advice stays with your licensed agent.`,
    ],
    cardTitles: { first: 'Appointments it books', second: 'What your agent has before the call' },
    jobTypes: [
      'New to Medicare / turning 65',
      'Annual Enrollment (AEP) plan reviews',
      'Medicare Advantage & Part D questions',
      'Medicare Supplement (Medigap) quotes',
      'Special Enrollment Period changes',
      'Health, life and final-expense calls',
    ],
    emergencies: [
      'Caller’s name and date of birth',
      'Current doctors and prescriptions',
      'What they need: a new plan, a review, or a question',
      'Who it’s for, when someone calls for a parent or spouse',
    ],
    benefits: [
      'Never asks for a Medicare number or Social Security number by text',
      'Never recommends a plan or gives advice: that stays with your licensed agent',
      'Intake answers are stored encrypted and shown only to you',
      'Confirmations and the 24-hour reminder give the call window and what to have handy (Medicare card, plan letters, medication list)',
      'Clients can reschedule by text, and returning callers are recognized by their upcoming appointment',
      'Callers press 1 or say yes to get a text, and every first text includes “Reply STOP to opt out”',
    ],
    howItWorks: [
      'A client calls your agency and you can’t pick up.',
      `The call forwards to your ${BRAND.name} number. The caller presses 1 to get a text, and it arrives in seconds.`,
      'The AI asks what they need, then the intake your agent uses, saying why each question is asked.',
      'A phone appointment lands on your Google Calendar with the intake answers, and the client gets a confirmation with the call window.',
    ],
    ctaHeading: 'Stop losing Medicare clients to voicemail',
    faq: [
      {
        q: 'What does it ask callers, and what won’t it ask?',
        a: 'It asks what the caller needs, then their name, date of birth, current doctors and prescriptions, saying why each is asked and accepting “I’d rather not say”. It never asks for a Medicare number (MBI) or Social Security number, and never gives insurance or medical advice. Intake answers are stored encrypted and shown only to you.',
      },
      {
        q: 'Does it replace my Scope of Appointment?',
        a: 'No. KeeprSteady books the appointment and collects intake. It doesn’t take a Scope of Appointment or discuss plans, so keep your existing SOA process for the call itself.',
      },
      {
        q: 'Can it keep up during AEP?',
        a: 'Yes. Every missed call gets a text back in parallel, so a packed October-to-December week fills your calendar instead of your voicemail. When the AI can’t help a caller, it hands the conversation to a person and emails you.',
      },
    ],
  },
  {
    slug: 'fmos',
    group: 'insurance',
    plural: 'FMOs',
    pluralInSentence: 'FMOs',
    business: 'FMO',
    eyebrow: 'For Field Marketing Organizations',
    primaryCta: 'demo',
    metaTitle: 'AI Missed-Call Booking for FMOs and Their Medicare Agents',
    metaDescription:
      'Give your downline an AI assistant that texts back missed Medicare calls in seconds, collects intake, and books phone appointments on each agent’s own calendar. No Medicare or Social Security numbers by text. Book a demo.',
    h1: 'Help every agent in your downline book the calls they miss',
    intro: [
      'Your agents pay for leads, TV and mailers, then miss the call because they’re in an appointment. A Medicare caller who reaches voicemail rarely leaves a message. They call the next number, and that production never reaches your FMO.',
      `${BRAND.name} gives each agent their own AI booking assistant: a dedicated number, an instant text-back, the same intake on every call, and phone appointments on the agent’s own Google Calendar. We’ll help you roll it out to your agents.`,
    ],
    cardTitles: { first: 'What each agent gets', second: 'Guardrails built in' },
    jobTypes: [
      `A dedicated ${BRAND.name} number for missed-call forwarding`,
      'A text back in under 10 seconds, 24/7',
      'Medicare intake: name, date of birth, doctors, prescriptions',
      'Phone appointments on the agent’s Google Calendar',
      'Text confirmations and 24-hour reminders',
      'Rescheduling by text',
    ],
    emergencies: [
      'Never asks for a Medicare number or SSN',
      'Never recommends a plan or gives advice',
      'Callers opt in before the first text, and STOP is honored',
      'Intake is encrypted and visible only to the agent',
    ],
    benefits: [
      'More appointments from the leads and marketing your agents already pay for',
      'The same intake on every call, so agents start each appointment prepared',
      'Each agent keeps their own number, calendar and clients',
      'No long-term contract, and every agent starts with a 7-day free trial',
      'Setup takes minutes: forward missed calls and connect Google Calendar',
    ],
    howItWorks: [
      'Book a demo and we’ll walk your team through it.',
      `Each agent signs up, gets a ${BRAND.name} number and connects Google Calendar.`,
      'Agents forward missed calls to that number. We show the steps for their phone carrier.',
      'Every missed call gets a text back, intake and a booked phone appointment.',
    ],
    ctaHeading: 'Stop losing your agents’ calls to voicemail',
    faq: [
      {
        q: 'Is there one dashboard across all my agents?',
        a: 'Not today. Each agent has their own account, dashboard and calendar, and their clients’ intake answers are visible only to that agent. Book a demo to talk about rolling it out across your downline.',
      },
      {
        q: 'Does it handle Scope of Appointment or plan discussions?',
        a: 'No. It books the appointment and collects intake only. Plan discussions, recommendations and your SOA process stay with the licensed agent.',
      },
      {
        q: 'What does it cost?',
        a: 'Each agent picks a plan on the pricing page and starts with a 7-day free trial. There’s no long-term contract.',
      },
    ],
  },
] as const;

export function tradeBySlug(slug: string): Trade | undefined {
  return TRADES.find((t) => t.slug === slug);
}

/** Lowercase-ish plural for mid-sentence use ("Questions from Medicare agents"). */
export function pluralInSentence(t: Trade): string {
  return t.pluralInSentence ?? t.plural.toLowerCase();
}
