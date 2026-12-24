import { isWireTransferFee } from "./fund-books-model";
import type { NamedStatementLine, StatementNameSuggestion } from "./statement-name-suggestions";

/** Pure rules for saving reviewed Statement review suggestions, one line or several selected lines. */
export type StatementPick = { category?: StatementNameSuggestion | undefined; related?: StatementNameSuggestion | undefined };
export type StatementLineSave = {
  lineId: string; category: string | null; onboardingId: string | null; assetId: string | null; vendor: string | null; skip: boolean;
  assignmentChanged?: boolean; expectedAssignment?: { investor: string | null; asset: string | null; vendor: string | null };
};
export const STATEMENT_BATCH_LIMIT = 20;
export const suggestionKey = (item: StatementNameSuggestion) => `${item.kind}:${item.value}`;

/** Select-all takes a group only when it has one possible answer; competing names wait for a deliberate choice. */
export function unambiguousStatementPick(suggestions: readonly StatementNameSuggestion[]): StatementPick {
  const categories = suggestions.filter((item) => item.kind === "category");
  const related = suggestions.filter((item) => item.kind !== "category");
  return { ...(categories.length === 1 ? { category: categories[0] } : {}), ...(related.length === 1 ? { related: related[0] } : {}) };
}

/** The exact save the single-line button makes. A line keeps its saved Related to unless a related match was chosen. */
export function statementSuggestionSave(line: NamedStatementLine, pick: StatementPick): StatementLineSave | null {
  if (!pick.category && !pick.related) return null;
  if (pick.category && pick.category.kind !== "category") return null;
  if (pick.related?.kind === "category") return null;
  const current = { investor: line.matched_onboarding_id ?? null, asset: line.matched_asset_id ?? null, vendor: line.matched_vendor ?? null };
  const category = isWireTransferFee(line.description) ? "Wire transfer fee" : pick.category ? pick.category.value
    : pick.related?.kind === "manager" ? "Management fee" : (line.confirmed_category ?? line.suggested_category ?? "") || null;
  const related = pick.related;
  if (!related) return { lineId: line.id, category, onboardingId: current.investor, assetId: current.asset, vendor: current.vendor, skip: Boolean(line.skip) };
  return {
    lineId: line.id, category, skip: Boolean(line.skip), assignmentChanged: true, expectedAssignment: current,
    onboardingId: related.kind === "investor" ? related.value : null, assetId: related.kind === "asset" ? related.value : null,
    vendor: related.kind === "vendor" || related.kind === "manager" ? related.value : null,
  };
}
