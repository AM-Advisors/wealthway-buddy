/**
 * Public clickable demo of the fund manager workspace. Pure and static: every
 * name, amount and document here is invented, and the demo never calls the
 * server. Its stops come from the signed-in guided tour, so both describe the
 * same screens.
 */
import { managerTourSteps, type TourPage, type TourStep } from "@/lib/manager-tour";
import { QA_FUND_NAME, QA_MANAGER_NAME } from "@/lib/qa-sandbox/fictional-data";

export type DemoPage = Exclude<TourPage, null>;
export type DemoStop = { id: string; page: DemoPage; title: string; body: string; target?: string };

export const DEMO_NOTICE = "This is a demo. Nothing was saved, sent or signed.";
export const DEMO_LABEL = "Demo, fictional data";

export const DEMO_PAGES: { page: DemoPage; label: string }[] = [
  { page: "home", label: "Home" },
  { page: "fund", label: "Overview" },
  { page: "fund-settings", label: "Settings" },
  { page: "fund-investors", label: "Investors" },
  { page: "fund-documents", label: "Documents" },
  { page: "fund-approvals", label: "Approvals" },
  { page: "fund-money", label: "Money" },
];

const INTRO: DemoStop = {
  id: "welcome",
  page: "home",
  title: "Welcome to the demo fund",
  body: "This is how a fund manager works in Harmonious. It takes about two minutes. Everything you see is fictional, and you can click around freely.",
};

const OUTRO: DemoStop = {
  id: "done",
  page: "fund",
  target: "fund-progress",
  title: "That is the whole workspace",
  body: "The next step is always shown at the top of each fund's Overview. Ready to see it with your own fund?",
};

function toStop(step: TourStep): DemoStop | null {
  if (step.page === null || step.id === "welcome") return null;
  return { id: step.id, page: step.page, title: step.title, body: step.body, ...(step.target ? { target: step.target } : {}) };
}

/** Stops of the demo, in order: the guided tour's screens between a demo welcome and close. */
export function demoStops(): DemoStop[] {
  const fromTour = managerTourSteps({ hasFund: true }).map(toStop).filter((s): s is DemoStop => s !== null);
  return [INTRO, ...fromTour, OUTRO];
}

/** First stop shown on a page, used when a visitor clicks a menu item. */
export function firstStopOn(stops: DemoStop[], page: DemoPage): number {
  const i = stops.findIndex((s) => s.page === page && s.id !== "welcome");
  return i >= 0 ? i : 0;
}

export const DEMO_FUND = {
  name: QA_FUND_NAME,
  manager: QA_MANAGER_NAME,
  stage: "Accepting investors",
  setupPercent: 85,
  committedCents: 245_000_000,
  receivedCents: 190_000_000,
  details: [
    ["Legal name", QA_FUND_NAME],
    ["Structure", "Limited partnership"],
    ["State of formation", "Delaware"],
    ["Offering type", "Regulation D, Rule 506(b)"],
    ["Minimum investment", "$100,000"],
  ] as const,
  terms: [
    ["Management fee", "2% per year"],
    ["Carried interest", "20%"],
    ["Preferred return", "8%"],
  ] as const,
  team: [
    { name: QA_MANAGER_NAME, role: "Manager and signer" },
    { name: "Priya Castellan", role: "Team member" },
    { name: "Marlowe & Finch LLP", role: "Auditor, view only" },
  ],
  investors: [
    { name: "John Smith", type: "Individual", amountCents: 50_000_000, step: "Funded", done: 4 },
    { name: "McAllister Family Holdings LLC", type: "Company", amountCents: 75_000_000, step: "Funded", done: 4 },
    { name: "Okafor Capital Partners LP", type: "Company", amountCents: 65_000_000, step: "Funded", done: 4 },
    { name: "Robin McAllister", type: "Individual", amountCents: 25_000_000, step: "Waiting for your approval", done: 3 },
    { name: "Elena Brightwater", type: "Individual", amountCents: 20_000_000, step: "Signing documents", done: 2 },
    { name: "Tobias Wren Trust", type: "Trust", amountCents: 10_000_000, step: "Verification", done: 1 },
  ],
  documents: [
    { name: "Limited Partnership Agreement", status: "Approved for investors" },
    { name: "Private Placement Memorandum", status: "Approved for investors" },
    { name: "Subscription Agreement", status: "Approved for investors" },
    { name: "Side letter, McAllister Family Holdings LLC", status: "Draft, needs your approval" },
  ],
  approvals: [
    { title: "Approve Robin McAllister to fund", detail: "Verification complete and agreement signed. $250,000." },
    { title: "Capital call 2", detail: "10% of commitments, prepared by your team. Review the investor amounts." },
    { title: "Side letter draft", detail: "McAllister Family Holdings LLC. Review the terms before it is sent." },
  ],
  bank: { name: "First Fictional Bank", account: "Account ending 6789", status: "Wire instructions released" },
  money: [
    { date: "Nov 3", label: "Wire received, John Smith", amountCents: 50_000_000 },
    { date: "Nov 10", label: "Wire received, McAllister Family Holdings LLC", amountCents: 75_000_000 },
    { date: "Nov 18", label: "Wire received, Okafor Capital Partners LP", amountCents: 65_000_000 },
  ],
  requests: [
    { title: "Add a new team member", status: "Completed" },
    { title: "Prepare capital call 2", status: "In progress with Harmonious" },
  ],
};

export function demoMoney(cents: number): string {
  return `$${Math.round(cents / 100).toLocaleString("en-US")}`;
}
