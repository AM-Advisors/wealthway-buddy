/**
 * Single source of truth for the public marketing website.
 *
 * - Navigation, footer, CTAs, approved metrics, disclosures and pricing live here.
 * - Editing a value here updates every marketing page; nothing is duplicated per page.
 * - Nothing in this file grants application authority. CTAs only route to public
 *   pages (contact form, signup), never into authenticated workflows.
 */

/** Future canonical marketing origin. Every marketing canonical/og:url uses it. */
export const MARKETING_ORIGIN = "https://www.harmonious.co";

/** Hosts that serve the application - never treated as marketing sites. */
export const APPLICATION_HOSTS = [
  "app.harmonious.co",
  "portal.harmonious.co",
  "onboard.harmonious.co",
  "ops.harmonious.co",
] as const;

export const ORGANIZATION = {
  name: "Harmonious",
  legalName: "Harmonious Capital Administration",
  url: MARKETING_ORIGIN,
  logo: `${MARKETING_ORIGIN}/favicon.png`,
  email: "support@harmonious.co",
  /** Only add profiles that are active and approved. */
  sameAs: [] as string[],
};

// ---------------------------------------------------------------------------
// Navigation
// ---------------------------------------------------------------------------

/**
 * `live` items render. `planned` items stay hidden until a real, reviewed page
 * exists - the menu never links to thin placeholder pages.
 */
export type NavStatus = "live" | "planned";
export interface NavItem {
  label: string;
  href: string;
  status: NavStatus;
  description?: string;
}
export interface NavGroup {
  label: string;
  /** Group landing page, when one exists. */
  href?: string;
  items: NavItem[];
}

export const MARKETING_NAV: NavGroup[] = [
  {
    label: "Platform",
    href: "/platform",
    items: [
      { label: "Platform overview", href: "/platform", status: "live" },
      { label: "Security", href: "/data-security", status: "live" },
      { label: "Investor Onboarding", href: "/investor-onboarding", status: "planned" },
      { label: "KYC, KYB & AML", href: "/kyc-aml", status: "live" },
      { label: "Fund Accounting", href: "/fund-accounting", status: "planned" },
      { label: "NAV & Valuations", href: "/nav-calculation", status: "planned" },
      { label: "Capital & Banking", href: "/capital-banking", status: "planned" },
      { label: "Investor Reporting", href: "/investor-reporting", status: "planned" },
      { label: "Documents & Deal Room", href: "/deal-room", status: "planned" },
      { label: "Tax Operations", href: "/fund-tax-services", status: "planned" },
      { label: "Regulatory Workflows", href: "/regulatory-filings", status: "planned" },
    ],
  },
  {
    label: "Fund Administration",
    href: "/fund-administration",
    items: [
      { label: "Overview", href: "/fund-administration", status: "live" },
      { label: "Venture Capital", href: "/venture-capital-fund-administration", status: "planned" },
      { label: "Private Equity", href: "/private-equity-fund-administration", status: "planned" },
      { label: "Hedge Funds", href: "/hedge-fund-administration", status: "planned" },
      { label: "Real Estate Funds", href: "/real-estate-fund-administration", status: "planned" },
      { label: "Emerging Managers", href: "/emerging-fund-managers", status: "planned" },
    ],
  },
  {
    label: "SPVs",
    href: "/spvs",
    items: [
      { label: "Harmonized SPV", href: "/spvs", status: "live" },
      { label: "Founder SPVs", href: "/founder-spvs", status: "planned" },
      { label: "Secondary SPVs", href: "/secondary-spvs", status: "planned" },
      { label: "Syndicates", href: "/syndicates", status: "planned" },
    ],
  },
  {
    label: "Cap Tables",
    href: "/cap-table-management",
    items: [
      { label: "Cap Table Management", href: "/cap-table-management", status: "live" },
      { label: "Stakeholders & Securities", href: "/stakeholders-securities", status: "planned" },
      { label: "Cap Table Migration", href: "/cap-table-migration", status: "planned" },
    ],
  },
  {
    label: "Solutions",
    items: [
      { label: "All solutions", href: "/solutions", status: "live" },
      { label: "Fund of Funds", href: "/solutions/fund-of-funds", status: "live" },
      { label: "Fund Managers", href: "/solutions/fund-managers", status: "planned" },
      { label: "Founders & Companies", href: "/solutions/founders", status: "planned" },
      { label: "Investors", href: "/solutions/investors", status: "planned" },
      { label: "Law Firms", href: "/solutions/law-firms", status: "planned" },
      { label: "Family Offices", href: "/solutions/family-offices", status: "planned" },
      { label: "Advisers / Professional Partners", href: "/solutions/partners", status: "planned" },
    ],
  },
  {
    label: "Resources",
    href: "/resources",
    items: [
      { label: "Classroom", href: "/harmoniousclassroom", status: "live" },
      { label: "Resource library", href: "/resources", status: "live" },
      { label: "EIN for an LLC", href: "/resources/ein-for-llc", status: "live" },
      { label: "Reg D 506(b) vs 506(c)", href: "/resources/reg-d-506b-vs-506c", status: "live" },
      { label: "PE software buyer's guide", href: "/resources/pe-software-buyers-guide", status: "live" },
    ],
  },
  {
    label: "Pricing",
    href: "/pricing",
    items: [],
  },
  {
    label: "Company",
    href: "/about",
    items: [
      { label: "About", href: "/about", status: "live" },
      { label: "Leadership", href: "/leadership", status: "planned" },
      { label: "Partners", href: "/partners", status: "planned" },
      { label: "Security / Trust", href: "/security", status: "planned" },
      { label: "Careers", href: "/careers", status: "planned" },
      { label: "Contact", href: "/contactus", status: "live" },
    ],
  },
];

/** Resource categories - used by the Classroom hub and article model. */
export const RESOURCE_CATEGORIES = [
  { slug: "spvs", label: "SPVs", pillar: "/spvs" },
  { slug: "fund-administration", label: "Fund Administration", pillar: "/fund-administration" },
  { slug: "fund-accounting", label: "Fund Accounting", pillar: "/fund-administration" },
  { slug: "investor-onboarding", label: "Investor Onboarding", pillar: "/platform" },
  { slug: "cap-tables", label: "Cap Tables", pillar: "/cap-table-management" },
  { slug: "compliance", label: "Compliance", pillar: "/platform" },
  { slug: "tax-reporting", label: "Tax & Reporting", pillar: "/fund-administration" },
  { slug: "private-markets", label: "Private Markets", pillar: "/" },
] as const;
export type ResourceCategory = (typeof RESOURCE_CATEGORIES)[number]["slug"];

/** Visible navigation only: planned items and empty groups are dropped. */
export function visibleNav(nav: NavGroup[] = MARKETING_NAV, hasPublishedClassroom = false): NavGroup[] {
  return nav
    .map((g) => ({ ...g, items: g.items.filter((i) => i.status === "live" && (i.href !== "/harmoniousclassroom" || hasPublishedClassroom)) }))
    .filter((g) => g.href || g.items.length > 0);
}

/**
 * Compact top-bar menu: the product groups (Fund Administration, SPVs, Cap
 * Tables) fold into one Solutions menu so the bar stays to five short items.
 * Built from visibleNav, so planned pages stay hidden here too.
 */
const HEADER_SOLUTION_GROUPS = ["Fund Administration", "SPVs", "Cap Tables", "Solutions"];
const HEADER_DESCRIPTIONS: Record<string, string> = {
  "/platform": "Onboarding, documents, banking and reporting in one place",
  "/kyc-aml": "How investors, companies and owners are verified",
  "/fund-administration": "Full administration for private funds",
  "/spvs": "Form, close and run an SPV",
  "/cap-table-management": "Equity, stakeholders and securities",
  "/solutions": "Find the right fit for your team",
  "/harmoniousclassroom": "Guides and articles",
  "/resources": "Checklists, comparisons and buyer's guides",
  "/about": "Who we are",
  "/data-security": "Security, privacy and protected access",
  "/solutions/fund-of-funds": "Look-through accounting and multi-fund reporting",
  "/contactus": "Talk to our team",
};
const HEADER_LABELS: Record<string, string> = {
  "/fund-administration": "Fund Administration",
  "/spvs": "SPVs",
  "/cap-table-management": "Cap Tables",
  "/solutions": "All solutions",
};

export function headerNav(nav: NavGroup[] = visibleNav()): NavGroup[] {
  const describe = (i: NavItem): NavItem => {
    const description = i.description ?? HEADER_DESCRIPTIONS[i.href];
    return { ...i, label: HEADER_LABELS[i.href] ?? i.label, ...(description ? { description } : {}) };
  };
  const seen = new Set<string>();
  const solutionItems: NavItem[] = [];
  for (const g of nav.filter((g) => HEADER_SOLUTION_GROUPS.includes(g.label))) {
    const items = g.items.length ? g.items : g.href ? [{ label: g.label, href: g.href, status: "live" as const }] : [];
    for (const i of items) {
      if (seen.has(i.href)) continue;
      seen.add(i.href);
      solutionItems.push(describe(i));
    }
  }
  const out: NavGroup[] = [];
  for (const g of nav) {
    if (HEADER_SOLUTION_GROUPS.includes(g.label)) {
      if (g.label === HEADER_SOLUTION_GROUPS[0] && solutionItems.length) out.push({ label: "Solutions", items: solutionItems });
      continue;
    }
    out.push({ ...g, items: g.items.map(describe) });
  }
  return out;
}

// ---------------------------------------------------------------------------
// Calls to action
// ---------------------------------------------------------------------------

export type CtaId =
  | "start_fund"
  | "schedule_demo"
  | "start_spv"
  | "request_fund_admin"
  | "switch_administrator"
  | "start_cap_table"
  | "migrate_cap_table"
  | "partner"
  | "talk_to_administrator";

/** Lead intents shown on the contact form ("What can we help with?"). */
export const LEAD_INTENTS = [
  { value: "fund_administration", label: "Fund Administration" },
  { value: "spv", label: "SPV" },
  { value: "cap_table", label: "Cap Table" },
  { value: "investor_onboarding", label: "Investor Onboarding" },
  { value: "fund_migration", label: "Existing Fund Migration" },
  { value: "partnership", label: "Partnership" },
  { value: "other", label: "Other" },
] as const;
export type LeadIntent = (typeof LEAD_INTENTS)[number]["value"];

export const CTAS: Record<CtaId, { label: string; intent: LeadIntent }> = {
  start_fund: { label: "Start your fund", intent: "fund_administration" },
  schedule_demo: { label: "Schedule a Demo", intent: "other" },
  start_spv: { label: "Start an SPV", intent: "spv" },
  request_fund_admin: { label: "Request Fund Administration", intent: "fund_administration" },
  switch_administrator: { label: "Switch Fund Administrators", intent: "fund_migration" },
  start_cap_table: { label: "Start Your Cap Table", intent: "cap_table" },
  migrate_cap_table: { label: "Migrate Your Cap Table", intent: "cap_table" },
  partner: { label: "Partner With Harmonious", intent: "partnership" },
  talk_to_administrator: { label: "Talk to an Administrator", intent: "other" },
};

/** Contact CTAs use the lead form; start_fund opens the existing self-service flow. */
export const CTA_DESTINATION = "/contactus" as const;

// ---------------------------------------------------------------------------
// Approved public metrics
// ---------------------------------------------------------------------------

export interface PublicMetric {
  label: string;
  value: string;
  /** Who approved it and when - required before a metric is published. */
  approvedBy: string;
  approvedOn: string;
}

/**
 * EMPTY on purpose: no metric has been approved for public display yet.
 * Add a metric here (with approval details) and it appears on every page
 * that renders <MetricStrip />.
 */
export const APPROVED_METRICS: PublicMetric[] = [];

// ---------------------------------------------------------------------------
// Disclosures
// ---------------------------------------------------------------------------

export interface Disclosure {
  id: string;
  text: string;
}

/**
 * Centrally managed disclosure text. These two statements are the wording the
 * public site already displays today - carried over verbatim, not new language.
 * Final regulatory wording is to be supplied/approved by Harmonious.
 */
export const DISCLOSURES: Record<"offering" | "status", Disclosure> = {
  offering: {
    id: "offering",
    text: "Nothing on this site is an offer to sell or a solicitation to buy securities. Private offerings are made only to qualified investors through the fund's own documents.",
  },
  status: {
    id: "status",
    text: "Harmonious is an administrator, not an investment adviser or broker-dealer.",
  },
};

/** Shown on educational content. Pending approval of final wording. */
export const EDUCATIONAL_DISCLOSURE: Disclosure | null = null;

// ---------------------------------------------------------------------------
// Pricing
// ---------------------------------------------------------------------------

export type PriceKind = "fixed" | "starting_at" | "custom";
export interface PricingItem {
  name: string;
  description: string;
  kind: PriceKind;
  /** Whole dollars. Required for fixed / starting_at; omitted for custom. */
  amountUsd?: number;
  unit?: string;
  approved: boolean;
}
export interface PricingSection {
  id: "spvs" | "fund_administration" | "cap_tables" | "additional";
  title: string;
  items: PricingItem[];
}

/**
 * No prices are published until Harmonious approves them. Existing Wix prices
 * are not copied here. Unapproved items render as "Contact us for pricing".
 */
export const PRICING: PricingSection[] = [
  { id: "spvs", title: "SPVs", items: [
    { name: "New fund or SPV setup", description: "One-time setup fee, paid when the request is sent. Investor Onboarding included for SPVs.", kind: "fixed", amountUsd: 2500, unit: "one-time", approved: true },
  ] },
  { id: "fund_administration", title: "Fund Administration", items: [
    { name: "Fund administration", description: "Capital accounts, statements, wire-instruction management and deadline tracking included. Priced from your statement of work.", kind: "custom", approved: true },
  ] },
  { id: "cap_tables", title: "Cap Tables", items: [
    { name: "Free", description: "Up to 5 stakeholders.", kind: "fixed", amountUsd: 0, approved: true },
    { name: "Starter", description: "Up to 25 stakeholders. Billed yearly.", kind: "fixed", amountUsd: 1200, unit: "/ year", approved: true },
    { name: "Growth", description: "Up to 50 stakeholders. Billed yearly.", kind: "fixed", amountUsd: 3000, unit: "/ year", approved: true },
    { name: "Scale", description: "Unlimited stakeholders. Priced for your cap table.", kind: "custom", approved: true },
    { name: "Enterprise", description: "Talk to our team.", kind: "custom", approved: true },
  ] },
  { id: "additional", title: "Additional Services", items: [
    { name: "Investor Onboarding", description: "KYC/KYB, AML, sanctions, beneficial owner screening, W-9/W-8, investor records and inquiries. Add-on for non-SPV funds.", kind: "custom", approved: true },
    { name: "Tax", description: "Federal and state partnership returns, K-1 and 1042-S coordination.", kind: "custom", approved: true },
    { name: "White-label portal", description: "Your branding on the investor portal.", kind: "fixed", amountUsd: 100, unit: "/ month", approved: true },
  ] },
];

export function formatPrice(item: PricingItem): string {
  if (!item.approved || item.kind === "custom" || item.amountUsd == null) return "Custom pricing";
  const amount = `$${item.amountUsd.toLocaleString("en-US")}`;
  const unit = item.unit ? ` ${item.unit}` : "";
  return item.kind === "starting_at" ? `Starting at ${amount}${unit}` : `${amount}${unit}`;
}

export function hasPublishedPricing(sections: PricingSection[] = PRICING): boolean {
  return sections.some((s) => s.items.some((i) => i.approved));
}

// ---------------------------------------------------------------------------
// Comparison pages (architecture only - none published)
// ---------------------------------------------------------------------------

export interface ComparisonPage {
  slug: string;
  competitor: string;
  published: boolean;
  factReviewedBy?: string;
}
/** Nothing is published until facts are reviewed. No routes exist yet. */
export const COMPARISON_PAGES: ComparisonPage[] = [
  { slug: "carta-alternative", competitor: "Carta", published: false },
  { slug: "pulley-alternative", competitor: "Pulley", published: false },
];

/** Raise-based SPV fee tiers shown publicly (mirrors the current rate card). */
export type CalcItem = { key: string; name: string; kind: "count" | "toggle" | "custom"; amountUsd?: number; unit?: "one-time" | "year" | "month"; note?: string };

/** Basic, fixed-price add-ons the public calculator totals; everything else is quoted. */
export const CALCULATOR_ITEMS: CalcItem[] = [
  { key: "capital_call", name: "Capital calls", kind: "count", amountUsd: 2000, unit: "one-time", note: "$2,000 per call" },
  { key: "additional_close", name: "Additional closes", kind: "count", amountUsd: 2500, unit: "one-time", note: "$2,500 per close" },
  { key: "additional_class", name: "Additional classes", kind: "count", amountUsd: 2500, unit: "one-time", note: "$2,500 per class" },
  { key: "additional_asset", name: "Additional assets", kind: "count", amountUsd: 2000, unit: "one-time", note: "$2,000 per asset" },
  { key: "de_management_llc", name: "Delaware Management LLC", kind: "toggle", amountUsd: 2000, unit: "year" },
  { key: "de_master_llc", name: "Delaware Master LLC", kind: "toggle", amountUsd: 2500, unit: "year" },
  { key: "k1_tax", name: "K-1 / 1065 tax after the first tax year", kind: "toggle", amountUsd: 2500, unit: "year" },
  { key: "white_label", name: "White-label portal", kind: "toggle", amountUsd: 100, unit: "month" },
  { key: "white_glove", name: "White Glove Fund Administration (from $36,000/yr)", kind: "custom" },
  { key: "state_tax", name: "State returns and 1042-S", kind: "custom" },
  { key: "audit_support", name: "Audit, valuation or other services", kind: "custom" },
];
