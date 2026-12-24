/**
 * Tabs of the investor's per-investment workspace (/investment/$onboardingId).
 * Before close only Steps and Documents show; after close the four groups below.
 */
export const INVESTMENT_TABS = [
  { id: "overview", title: "Overview" },
  { id: "money", title: "Money" },
  { id: "assets", title: "Assets" },
  { id: "fundDetails", title: "Fund details" },
  { id: "reports", title: "Reports" },
  { id: "documents", title: "Documents & tax" },
] as const;

export type InvestmentTab = (typeof INVESTMENT_TABS)[number]["id"];

/** Earlier tab names still open the group that now holds them. */
const MOVED_TABS: Record<string, InvestmentTab> = {
  onboarding: "overview", capital: "money", activity: "money", performance: "reports", tax: "documents",
};

/** Tabs to show: before close the investor sees only their steps and documents. */
export function investmentTabsFor(closed: boolean): { id: InvestmentTab; title: string }[] {
  return closed ? [...INVESTMENT_TABS] : [{ id: "overview", title: "Steps" }, { id: "documents", title: "Documents" }];
}

/** Unknown tabs fall back to Overview; a requested onboarding step always opens the steps. */
export function normalizeInvestmentTab(tab: string | undefined, step?: string): InvestmentTab {
  if (step && !tab) return "overview";
  const moved = tab ? MOVED_TABS[tab] : undefined;
  if (moved) return moved;
  return (INVESTMENT_TABS.some((t) => t.id === tab) ? tab : "overview") as InvestmentTab;
}
