import { bankAssignmentSuggestions, type BankActivityRow } from "./bank-activity-model";
import { ruleCategory, statementWireFeeDefaults } from "./fund-books-model";

export type NamedStatementLine = {
  id: string; description: string; direction: "in" | "out"; posted_on: string; amount_cents: number;
  confirmed_category?: string | null; suggested_category?: string | null;
  matched_vendor?: string | null; matched_onboarding_id?: string | null; matched_asset_id?: string | null;
  skip?: boolean; applied_tx_id?: string | null;
};
export type StatementNameSuggestion = { kind: "category" | "vendor" | "investor" | "asset" | "manager"; value: string; label: string; evidence: string };
type Names = { bankName?: string | null | undefined; vendors: readonly string[]; managers: readonly string[]; investors: readonly { id: string; name: string }[]; assets: readonly { id: string; name: string }[] };
const words = (value: string) => value.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
const containsName = (description: string, name: string) => {
  const normalized = words(name);
  return normalized.length >= 3 && ` ${words(description)} `.includes(` ${normalized} `);
};
const bankRow = (line: NamedStatementLine): BankActivityRow => ({
  id: line.id, name: line.description, posted_on: line.posted_on, amount_cents: line.amount_cents, direction: line.direction,
  tag: { vendor_name: line.matched_vendor ?? null, onboarding_id: line.matched_onboarding_id ?? null },
  // Statement asset IDs are resolved separately, never used as Bank activity's asset labels.
  books: line.confirmed_category ? { category: line.confirmed_category } : null,
});

/** Authorized same-fund names only. Suggestions never mutate lines, infer identity or count money. */
export function statementNameSuggestions(line: NamedStatementLine, names: Names, lines: readonly NamedStatementLine[]): StatementNameSuggestion[] {
  if (line.skip || line.applied_tx_id) return [];
  const result: StatementNameSuggestion[] = [];
  const category = line.confirmed_category ?? line.suggested_category ?? null;
  const wireFee = statementWireFeeDefaults(line.description, names.bankName);
  if (wireFee) {
    if (category !== wireFee.category) result.push({ kind: "category", value: wireFee.category, label: wireFee.category, evidence: "Wire fees use this category for incoming and outgoing wires." });
    if (wireFee.vendor && (words(line.matched_vendor ?? "") !== words(wireFee.vendor) || line.matched_onboarding_id || line.matched_asset_id)) result.push({ kind: "vendor", value: wireFee.vendor, label: wireFee.vendor, evidence: "Bank recorded on this source statement. Choosing it also sets Wire transfer fee." });
    return result;
  }
  const add = (suggestion: StatementNameSuggestion) => {
    if (!result.some((item) => item.kind === suggestion.kind && item.value === suggestion.value)) result.push(suggestion);
  };
  if (!line.confirmed_category) {
    const recognized = ruleCategory(line.description, line.direction);
    if (recognized && recognized !== category) add({ kind: "category", value: recognized, label: recognized, evidence: "Recognized wording in this description." });
    for (const item of bankAssignmentSuggestions(bankRow(line), lines.filter((other) => !other.skip).map(bankRow))) {
      if (item.field !== "category") continue;
      for (const choice of item.choices) if (choice.value !== category) add({ kind: "category", value: choice.value, label: choice.value, evidence: "Saved on a line with the same full description and money direction." });
    }
  }
  if (line.matched_vendor || line.matched_onboarding_id || line.matched_asset_id) return result;
  const addName = (kind: StatementNameSuggestion["kind"], value: string, label: string) => {
    if (containsName(line.description, label)) add({ kind, value, label, evidence: `The full saved name appears in this description. ${kind === "manager" ? "Fee label only, no access changes." : "Review before associating this line."}` });
  };
  for (const vendor of names.vendors) addName("vendor", vendor, vendor);
  if (category === "Management fee" || (!line.confirmed_category && ruleCategory(line.description, line.direction) === "Management fee")) {
    for (const manager of names.managers) {
      if (containsName(line.description, manager)) {
        const vendorIndex = result.findIndex((item) => item.kind === "vendor" && item.value === manager);
        if (vendorIndex >= 0) result.splice(vendorIndex, 1);
        addName("manager", manager, manager);
      }
    }
  }
  for (const investor of names.investors) addName("investor", investor.id, investor.name);
  for (const asset of names.assets) addName("asset", asset.id, asset.name);
  // Reuse Bank activity's exact-description rule. Asset IDs stay tied to recorded same-fund assets.
  const history = lines.filter((other) => !other.skip).map((other) => ({ ...bankRow(other), tag: { ...bankRow(other).tag, asset_label: other.matched_asset_id ?? null } }));
  for (const item of bankAssignmentSuggestions(bankRow(line), history)) {
    if (item.field === "category") continue;
    for (const choice of item.choices) {
      const label = item.field === "investor" ? names.investors.find((name) => name.id === choice.value)?.name
        : item.field === "asset" ? names.assets.find((name) => name.id === choice.value)?.name : choice.value;
      if (label) add({ kind: item.field, value: choice.value, label, evidence: "Saved on a line with the same full description and money direction." });
    }
  }
  // Only explicit transaction wording plus one recognized related item can suggest these categories.
  const related = result.filter((item) => item.kind !== "category");
  if (!category && !result.some((item) => item.kind === "category") && related.length === 1) {
    const match = related[0]!;
    const recognized = match.kind === "investor" && line.direction === "in" && /\b(wire|contribution|deposit)\b/i.test(line.description) ? "Capital contribution"
      : match.kind === "asset" && line.direction === "out" && /\b(purchase|buy)\b/i.test(line.description) ? "Investment purchase" : null;
    if (recognized) add({ kind: "category", value: recognized, label: recognized, evidence: "Transaction wording and one full saved name match. Review before saving." });
  }
  return result;
}