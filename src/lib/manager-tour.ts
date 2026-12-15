/**
 * Guided tour for fund managers. Pure: the step list, which steps apply and
 * which page each step is shown on. The tour only points at screens the
 * manager can already open; it never changes a record or grants access.
 */
export type TourPage =
  | "home"
  | "fund"
  | "fund-settings"
  | "fund-investors"
  | "fund-documents"
  | "fund-approvals"
  | "fund-money"
  | null;

export type TourStep = {
  id: string;
  title: string;
  body: string;
  /** data-tour marker of the thing being pointed at; none shows the step in the middle of the screen. */
  target?: string;
  /** Page the step needs; null stays on whatever page is open. */
  page: TourPage;
};

export const MANAGER_TOUR_EVENT = "hm:manager-tour";
export const MANAGER_TOUR_SEEN_KEY = "hm:manager-tour:seen";

const INTRO: TourStep[] = [
  { id: "welcome", page: "home", title: "Welcome to your fund workspace", body: "This short tour shows where everything is. It takes about two minutes and changes nothing. You can leave at any time and start it again from your account menu." },
  { id: "home", page: "home", target: "nav:/manager", title: "Home", body: "Home lists every fund you manage and anything that is waiting on you. The Harmonious logo also brings you back here." },
  { id: "add", page: "home", target: "home-add", title: "Start something new", body: "Use these buttons to request a new fund or SPV, or to add an investor to one of your funds." },
];

const HOME_WITH_FUND: TourStep[] = [
  { id: "fund-card", page: "home", target: "home-fund-card", title: "One card per fund", body: "Each card shows investors, money committed and received, setup progress and how many actions are waiting on you. Manage Fund opens that fund." },
];

const NEEDS_YOU: TourStep[] = [
  { id: "needs-you", page: "home", target: "home-attention", title: "What needs you", body: "Approvals and open items from all of your funds are collected here, each with a button that takes you straight to it." },
];

const FUND: TourStep[] = [
  { id: "fund-progress", page: "fund", target: "fund-progress", title: "Setup progress", body: "This shows how far along the fund is, its current stage and whether it has launched. The Overview below always names your next step." },
  { id: "fund-settings", page: "fund-settings", target: "fund-section:settings", title: "Setup and settings", body: "Fund details, fees and terms, and your team live here. You own these: enter them, review them and approve them without waiting on Harmonious." },
  { id: "fund-investors", page: "fund-investors", target: "fund-section:investors", title: "Investors", body: "See every investor and exactly which step each one is on. Open an investor to review details, approve them to fund and sign back their agreement." },
  { id: "fund-add", page: "fund-investors", target: "fund-add", title: "Add investors", body: "Add opens the choices: create an investor yourself, send an invitation, or add several at once. Investors you add receive a personal invitation." },
  { id: "fund-link", page: "fund-investors", target: "fund-section:onboarding-link", title: "Onboarding link", body: "Your fund has one link you can share. Anyone who opens it and signs in starts onboarding for this fund." },
  { id: "fund-documents", page: "fund-documents", target: "fund-section:documents", title: "Documents", body: "Upload or generate fund documents, approve them for investors, and choose how investors sign the Subscription Agreement." },
  { id: "fund-approvals", page: "fund-approvals", target: "fund-section:approvals", title: "Approvals", body: "Everything waiting for your decision on this fund is listed here, including capital calls and bank details. One approval is enough." },
  { id: "fund-money", page: "fund-money", target: "fund-section:transactions", title: "Money", body: "Bank accounts and wire instructions, money received, capital calls and distributions. Nothing here sends money on its own." },
  { id: "fund-requests", page: "fund-money", target: "fund-section:requests", title: "Requests", body: "Need a change or help from Harmonious? Send a request here and follow its progress." },
];

const NO_FUND: TourStep[] = [
  { id: "no-fund", page: "home", target: "home-add", title: "Your first fund", body: "You do not manage a fund yet. Once your first fund or SPV is set up, start this tour again to see the fund pages." },
];

const OUTRO: TourStep[] = [
  { id: "help", page: null, target: "nav:/help", title: "Help", body: "Step by step guides for signing in, adding investors and signing documents are in Help." },
  { id: "account", page: null, target: "account-menu", title: "Start the tour again", body: "Open your account menu and choose Take the tour whenever you want to see this again." },
  { id: "done", page: null, title: "You are all set", body: "That is the whole workspace. Your next step is always shown at the top of each fund's Overview." },
];

/** Steps for this manager; fund pages are left out when there is no fund to show. */
export function managerTourSteps(opts: { hasFund: boolean }): TourStep[] {
  return opts.hasFund
    ? [...INTRO, ...HOME_WITH_FUND, ...NEEDS_YOU, ...FUND, ...OUTRO]
    : [...INTRO, ...NEEDS_YOU, ...NO_FUND, ...OUTRO];
}

const FUND_SLUG: Record<Exclude<TourPage, "home" | null>, string> = {
  fund: "",
  "fund-settings": "settings",
  "fund-investors": "investors",
  "fund-documents": "documents",
  "fund-approvals": "approvals",
  "fund-money": "transactions",
};

/** Address a step is shown on; null means stay where you are. */
export function tourPath(page: TourPage, fundId: string | null): string | null {
  if (page === null) return null;
  if (page === "home") return "/manager";
  if (!fundId) return null;
  const slug = FUND_SLUG[page];
  return slug ? `/manager/fund/${fundId}/${slug}` : `/manager/fund/${fundId}`;
}

/** The fund already open, so the tour stays on the fund the manager is looking at. */
export function fundIdFromPath(pathname: string): string | null {
  const m = /^\/manager\/fund\/([^/]+)/.exec(pathname);
  return m?.[1] ?? null;
}

export function samePath(a: string, b: string): boolean {
  const trim = (p: string) => (p.length > 1 ? p.replace(/\/+$/, "") : p);
  return trim(a) === trim(b);
}
