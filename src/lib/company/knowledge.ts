/**
 * Infinity Web & Apps — Company knowledge base (v1.0, 13 Dec 2026), from the owner's PDF. JARVIS answers any question
 * about the company from this (company_info tool), and the WhatsApp / Client Portal replies use it for clients.
 *
 * Price status (from the document itself): ESTABLISHED / DOCUMENTED = may be quoted as "starting from";
 * PROJECT-SPECIFIC / HISTORICAL = only for that client, never offered as a general price;
 * PROPOSED = internal planning only, needs the founder's approval — never quoted to a client.
 */
export type KbSection = { id: string; title: string; text: string; tags?: string };

export const KNOWLEDGE: KbSection[] = [
  { id: "identity", tags: "about company founder ceo harshavardhan mission vision philosophy values instagram office location bengaluru who", title: "Company identity, mission, vision, philosophy", text: `Infinity Web & Apps (IWA) is a Bengaluru-based digital solutions business led by founder and CEO Harshavardhan. It develops websites, mobile applications, business software and AI-enabled solutions for businesses seeking a stronger digital presence and more efficient operations. Tagline: Websites. Mobile Apps. Digital Growth. Instagram: @infinitywebapps. The business currently operates remotely; a physical office is planned, not confirmed operational.
Mission: empower businesses with affordable, innovative and high-performing digital solutions that solve practical problems and support sustainable growth.
Vision: become a trusted technology partner for businesses by combining thoughtful design, reliable engineering and intelligent automation.
Core philosophy: client outcomes before unnecessary features; affordability without sacrificing quality; modern design with practical functionality; transparent pricing; long-term relationships; continuous improvement; responsible use of AI and client data (a synthesis of business discussions, not a formally ratified charter).
Commercial status key: Established = previously agreed or documented price. Project-specific = applies only to the relevant quotation. Proposed = indicative planning price, not approved for binding offers. All amounts are INR; taxes (if applicable) and external charges depend on the quotation (the owner's rule: no GST is added to our prices).` },
  { id: "services", tags: "services offer offering deliver build capabilities what do you do", title: "Service portfolio — what Infinity delivers", text: `Web development (digital presence): responsive business sites, landing pages, service pages, enquiries, appointment requests, maps and WhatsApp links.
Premium web experiences (brand differentiation): custom UI/UX, cinematic motion, scroll interactions, modern textures, optimized media and optional 3D experiences.
Mobile apps & PWA (mobile access): custom mobile applications, installable web apps, dashboards, notifications and business workflows where scoped.
CRM & business software (operations): lead tracking, follow-ups, client records, billing, staff management, membership and reporting.
AI & automation (efficiency): AI reception, enquiry handling, lead follow-up, scheduling, reminders and workflow integrations.
SEO & marketing (discoverability): technical and on-page SEO, local search, Google Business Profile support, Google Ads and content/UGC services where scoped.
Support & integrations (reliability): maintenance, bug fixes, hosting guidance, payment gateways, WhatsApp and third-party integrations.
Delivery scope: features are selected according to client requirements, budget, platform feasibility and approved quotation. Not every feature is included in every package. Native apps, PWA and websites are distinct deliverables.` },
  { id: "websites", tags: "website websites site landing page starter business growth premium cinematic clinic pwa", title: "Website pricing & packages", text: `Starter — ₹4,999 onward (ESTABLISHED starting price): responsive design, core pages, contact links, enquiry form, basic SEO; admin dashboard in the agreed starter scope.
Business / Advanced — ₹9,999 onward (DOCUMENTED Business starting price; "Advanced" is a descriptive alias): expanded pages and integrations subject to scope.
Growth / Premium — ₹14,999 onward (DOCUMENTED Growth starting price; "Premium" is an alias): custom design and expanded functionality subject to scope.
Cinematic / bespoke — ₹50,000–60,000 (INDICATIVE high-end positioning): advanced motion/3D and custom work require a quotation.
Standard clinic website — ₹9,000 (previously used standard price; exact scope by quotation).
Website + PWA — ₹10,000 (PROJECT-SPECIFIC historical quote; not a universal package).
Starter exclusions: custom mobile apps, online payments, memberships and automated messaging are excluded unless separately included. Content, pages, admin access and integrations must be confirmed in the project scope.
Special pricing: a ₹5,000 clinic website was agreed for a specific project — not the default public rate. Hosting and domain are separate unless expressly bundled. The earlier ₹8,999 / ₹19,999 / ₹39,999 tier proposal was NOT established as the current rate card.` },
  { id: "apps", tags: "app apps mobile android ios crm billing software pos membership gym records staff", title: "Apps, CRM and billing software", text: `Mobile app starter — ₹24,999 onward (DOCUMENTED starting price; platform, backend and features determine final cost).
Advanced mobile app — custom quote (no approved fixed tier). Premium mobile app — custom quote (native/cross-platform, integrations and scale affect cost).
CRM Basic ₹30,000 · CRM Premium ₹55,000 · CRM Advanced ₹1,20,000 (ESTABLISHED one-time package prices; the tier feature lists aren't confirmed — the price alone doesn't define included modules).
Billing software ₹6,000–15,000 (historical quotes / indicative range; modules determine price). Records / staff module ₹15,000 (historical, project-specific). Gym membership system ₹14,500–15,000 (historical, project-specific; not universal).
Application capabilities that can be scoped: authentication, role-based dashboards, customer records, billing and invoices, membership plans, consent forms, kiosk workflows, reporting, notifications, appointment requests and payment integrations. Hardware and third-party fees are separate.` },
  { id: "ai", tags: "ai automation automations whatsapp receptionist chatbot bot orbit agent agents appointment lead reactivation", title: "AI & workflow automation (incl. Orbit)", text: `Indicative pricing only — PROPOSED planning ranges, no approved general AI rate card:
AI receptionist: setup ₹5,000–10,000, ₹1,499+/month. WhatsApp automation: ₹3,999–7,999, ₹999+/month. Appointment automation: ₹4,999–9,999, ₹499+/month. Lead reactivation: ₹2,999–5,999, ₹999+/month. AI content workflow: ₹2,999+, ₹3,000–8,000/month. Custom AI agents: custom quote (usage and infrastructure dependent).
Capabilities: enquiry capture, FAQs, lead qualification, follow-up reminders, calendar integration, appointment scheduling and business workflow coordination. Voice, WhatsApp and SMS availability depend on supported providers, permissions and implementation.
Orbit: an AI multi-agent platform under development, intended to combine reception, lead follow-up, scheduling, CRM and business communications. Previously discussed annual pricing: Pro ₹22,000; Business ₹65,999 (product planning prices; availability and final terms not verified). Orbit is distinct from custom automation services.
Operational boundaries: automation needs authorized access, appropriate consent, secure handling of customer data and human escalation for sensitive or uncertain enquiries. AI output isn't guaranteed error-free. Provider usage charges and messaging fees may apply.` },
  { id: "growth", tags: "seo search google ranking marketing ads ugc social payment gateway integration", title: "SEO, marketing & integrations", text: `SEO setup ₹4,999 one-time (DOCUMENTED starting price). SEO Growth ₹2,999/month (DOCUMENTED starting price).
SEO Basic / Premium / Advanced ₹1,500 / ₹3,000 / ₹5,000 (project-specific optional quotation; billing cadence not confirmed). SEO + WhatsApp ₹6,000 one-time (historical quote; optional ₹1,000/month SEO management).
Marketing Starter ₹2,499/month, Growth ₹4,999/month, Premium Bulk ₹8,999/month (PREVIOUSLY PROPOSED packages).
Payment integration ₹2,499 setup (DOCUMENTED starting price; gateway charges separate). Google Ads / UGC: custom quote (ad spend, production and campaign scope separate).
SEO methodology: audit, keyword and local relevance research, metadata, heading structure, mobile performance, crawlability, sitemap, structured data where appropriate, Google Business Profile support, and measurement through Search Console/Analytics where agreed. No guaranteed search ranking, traffic, leads or revenue.` },
  { id: "industries", tags: "industry industries physio physiotherapy clinic gym fitness cafe restaurant retail shop local qr menu loyalty", title: "Industry solutions", text: `Physiotherapy & clinics (enquiries and operations): service and practitioner pages, appointment requests, maps, billing, patient records where scoped.
Gyms & fitness (membership operations): membership plans, renewals, kiosk onboarding, consent, payments and member dashboards.
Cafés & restaurants (discovery and repeat visits): cinematic websites, menus, QR menus, enquiries, loyalty and promotional campaigns.
Local service businesses (lead conversion): service pages, local SEO, WhatsApp enquiries, lead CRM and follow-ups.
Retail & other SMEs (sales and administration): product catalogues, billing, payment integration, staff workflows and custom dashboards.
Optional estimates (PROPOSED, not approved): QR menu ₹4,999–8,999 setup + ₹499+/month; loyalty ₹7,999–12,999 setup + ₹999+/month; membership system ₹12,000–20,000 setup + ₹500+/month.
Data protection: collect only necessary information; restrict access by role; secure authentication and appropriate backups. Clinic records need particular care. Compliance obligations and retention are set per project; no blanket compliance certification is claimed.` },
  { id: "process", tags: "process methodology steps discovery quotation preview engineering testing qa deployment handover stack technology", title: "Delivery methodology — discovery to handover", text: `1 Discovery: business goals, audience, existing processes, pain points, budget and success criteria. 2 Scope & quotation: deliverables, pages, integrations, exclusions, timeline, fees and client responsibilities; approval and advance. 3 UI/UX & preview: information architecture and responsive design; homepage or key-screen preview when agreed; feedback incorporated. 4 Engineering: reusable components, appropriate backend and integrations; AI-assisted development with human review and testing. 5 Quality assurance: mobile and desktop layouts, forms, navigation, accessibility basics, performance, security and scoped workflows. 6 Deployment & handover: domain, hosting and SSL where agreed; ownership, source code and admin access after full payment, subject to third-party licenses. 7 Maintenance: covered defects fixed, agreed support; new features quoted separately.
Engineering approach: technology chosen per project — modern web frameworks or HTML/CSS/JavaScript, suitable databases and hosting, APIs and responsive interfaces; no single mandatory stack. Motion supports usability, with reduced-motion alternatives where feasible.` },
  { id: "policies", tags: "payment advance terms revisions maintenance care hosting domain ownership source code support delivery time timeline days", title: "Commercial policies — payment, revisions, support, ownership", text: `Payment: 50% advance / 50% balance before launch or handover (the signed quotation controls). Revisions: 2 reasonable rounds; additional changes quoted separately. Quotation validity: 15 days where specified.
Website maintenance: 6 months free, then ₹300/month (recent clinic agreements; not universal). Website Care: ₹999/month (earlier documented general care plan; scope to confirm). Starter maintenance: ₹500/month optional (earlier starter quotation; project-specific).
Hosting & domain: separate (provider rates, term, renewal and taxes vary). Ownership: after full payment — source code and admin access as agreed; external licenses stay subject to provider terms.
Support boundaries: covered defects in delivered code are fixed within agreed support terms. New features, major changes, third-party outages and provider troubleshooting may be charged separately. Backups, SSL and monitoring depend on the hosting and maintenance scope.
Delivery estimates: a recent clinic project targeted 5–7 working days; an SEO implementation quote estimated 7–14 days. Project-specific estimates, not guaranteed; client approvals, content and access affect schedules.` },
  { id: "governance", tags: "precedence unconfirmed pending confirm open items sources tax gst contact", title: "Pricing precedence & open items", text: `Pricing precedence: the latest signed client quotation takes precedence for that client. Documented general starting prices are not fixed final prices. Historical discounts and special quotations are not general offers. Proposed ranges need founder approval before becoming an official rate card.
Still to be confirmed: fixed advanced and premium mobile-app prices; final AI automation tariffs; exact website tier feature lists beyond the starter scope; marketing deliverables and recurring terms; a universal maintenance policy; applicable tax treatment; official business contact details and office opening date.
Sources: prior business discussions and summaries of the company proposal, company presentation, Infinity Digital quotation and Website + PWA quotation (Nov 6 starter scope; Nov 10 CRM pricing; Nov 30 SEO/WhatsApp quotation; Dec 4 automation planning; Dec 12 clinic quotation).` },
];

/** Prices that may be quoted to clients as "starting from" (ESTABLISHED / DOCUMENTED only). */
export const CLIENT_PRICES: { name: string; amount: number; note: string }[] = [
  { name: "Starter website", amount: 4999, note: "onward" },
  { name: "Business website", amount: 9999, note: "onward" },
  { name: "Growth website", amount: 14999, note: "onward" },
  { name: "Mobile app (starter)", amount: 24999, note: "onward" },
  { name: "CRM Basic", amount: 30000, note: "one-time" },
  { name: "CRM Premium", amount: 55000, note: "one-time" },
  { name: "CRM Advanced", amount: 120000, note: "one-time" },
  { name: "SEO setup", amount: 4999, note: "one-time" },
  { name: "SEO Growth", amount: 2999, note: "per month" },
  { name: "Payment gateway integration", amount: 2499, note: "setup (gateway charges separate)" },
];

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9₹ ]+/g, " ");
/** The sections that answer a question (best first); everything when there's no question. Pure (tested). */
export function findKnowledge(query?: string | null, max = 3): KbSection[] {
  const q = norm(query ?? "").split(/\s+/).filter((w) => w.length > 2 && !/^(the|and|for|what|how|does|you|your|are|can|with|about|our|much|tell)$/.test(w));
  if (!q.length) return KNOWLEDGE;
  const scored = KNOWLEDGE.map((s) => {
    const title = norm(s.title), tags = ` ${norm(s.tags ?? "")} `, text = norm(s.text);
    return { s, n: q.reduce((acc, w) => acc + (title.includes(w) ? 3 : 0) + (tags.includes(` ${w} `) ? 3 : 0) + (text.includes(w) ? 1 : 0), 0) };
  }).filter((x) => x.n > 0).sort((a, b) => b.n - a.n);
  return (scored.length ? scored.slice(0, max).map((x) => x.s) : KNOWLEDGE);
}

/** For the WhatsApp / portal reply brief: what clients may be told. */
export function clientKnowledge(): string {
  const pick = (id: string) => KNOWLEDGE.find((s) => s.id === id)!.text;
  return `COMPANY KNOWLEDGE (answer client questions from this; never invent beyond it)
${pick("identity").split("\nCommercial status key")[0]}
SERVICES: ${pick("services")}
INDUSTRIES: ${pick("industries").split("\nOptional estimates")[0]}
HOW WE WORK: ${pick("process").split("\nEngineering approach")[0]}
PRICES YOU MAY QUOTE (always "starting from", final price by quotation): ${CLIENT_PRICES.map((p) => `${p.name} ₹${p.amount.toLocaleString("en-IN")} ${p.note}`).join("; ")}.
NEVER quote to a client: proposed, historical or project-specific prices (AI automation ranges, marketing packages, Orbit, QR menu / loyalty / membership estimates, ₹5,000 / ₹9,000 clinic, ₹10,000 website+PWA, billing ranges) — say the exact price comes in a quotation.
TERMS: 50% advance / 50% before handover; 2 revision rounds; quotations valid 15 days; hosting & domain separate; ownership, source code and admin access after full payment. No guaranteed rankings, traffic or revenue. Delivery time depends on scope and on getting content/approvals on time — never promise a date.`;
}
