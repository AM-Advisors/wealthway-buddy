/**
 * Fund page tab layout: Requests and Activity combined; Assets, Close and Compliance on their own, each with at most one row of sub-views,
 * so every fund detail is at most two clicks away. Old tab addresses map to
 * their single new home so bookmarks and emailed links keep working.
 * Banking and Accounting are one "Money" tab: bank activity (bank_transactions) is the single cash
 * record, statement lines are a review inbox, and books entries point back to bank activity.
 */
export type FundTopTab = { value: string; label: string; group: string[] };

export const FUND_TOP_TABS: FundTopTab[] = [
  { value: "overview", label: "Overview", group: ["overview"] },
  { value: "setup", label: "Details", group: ["setup", "formation"] },
  { value: "investors", label: "Investors", group: ["investors"] },
  { value: "documents", label: "Documents", group: ["documents"] },
  { value: "approvals", label: "Approvals", group: ["approvals"] },
  { value: "money", label: "Money", group: ["accounting", "transactions", "statements", "banking", "distributions", "services", "forecasts"] },
  { value: "closes", label: "Close", group: ["closes"] },
  { value: "regulatory", label: "Compliance", group: ["regulatory"] },
  { value: "assets", label: "Assets", group: ["assets"] },
  { value: "activity", label: "Activity & requests", group: ["open", "requests", "audit", "calendar", "record"] },
];

export const FUND_SUB_LABEL: Record<string, string> = {
  setup: "Details", formation: "Formation & EIN",
  approvals: "Approvals", open: "Open items", requests: "Requests",
  banking: "Accounts & wires", statements: "Statement review", transactions: "Bank activity",
  accounting: "Overview & books", closes: "Closes", distributions: "Capital calls & distributions", assets: "Assets", services: "Services", forecasts: "Forecasts",
  audit: "History", calendar: "Calendar", regulatory: "Compliance", record: "Record",
};

/** Old or shorthand tab values → the one place that detail now lives. */
const REDIRECT: Record<string, string> = {
  details: "setup", team: "setup", todos: "overview", activity: "open", capital: "distributions", payments: "accounting",
  bank_statements: "statements", bank_transactions: "transactions", money: "accounting",
};

export function normalizeFundTab(tab: string | null | undefined, hash?: string): string {
  const t = String(tab ?? "").trim() || "overview";
  if ((t === "banking" || t === "transactions") && hash?.replace(/^#/, "") === "capital-calls") return "distributions";
  const mapped = REDIRECT[t] ?? t;
  return FUND_TOP_TABS.some((p) => p.group.includes(mapped)) ? mapped : "overview";
}

export function topTabFor(tab: string): FundTopTab {
  const t = normalizeFundTab(tab);
  return FUND_TOP_TABS.find((p) => p.group.includes(t)) ?? FUND_TOP_TABS[0]!;
}
