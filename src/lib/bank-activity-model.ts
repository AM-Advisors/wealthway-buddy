import { bankAssignmentCount, bankAssignmentFromTag } from "./bank-line-assignment";
import { z } from "zod";
import { STATEMENT_CATEGORIES, isExpenseCategory, isIncomeCategory } from "./fund-books-model";
import type { BankReceiptAllocation } from "./bank-receipt-allocations";

/**
 * Bank activity list: sorting, search, filters, vendor naming and category
 * grouping. Pure presentation rules; nothing here counts money or changes books.
 */
export const BANK_ACTIVITY_SORTS = ["posted_on", "description", "amount", "category", "vendor", "investor", "asset", "assignment"] as const;
export type BankActivitySort = (typeof BANK_ACTIVITY_SORTS)[number];
export const BANK_ACTIVITY_SHOWS = ["all", "uncategorized", "unmatched", "investor", "asset", "no_vendor", "vendor", "conflicts", "unassigned"] as const;
export type BankActivityShow = (typeof BANK_ACTIVITY_SHOWS)[number];
export const BANK_ACTIVITY_FLOWS = ["all", "in", "out"] as const;
export type BankActivityFlow = (typeof BANK_ACTIVITY_FLOWS)[number];

export const bankActivityUrlSearchShape = {
  bankQuery: z.string().optional().catch(undefined),
  bankShow: z.string().optional().catch(undefined),
  bankFlow: z.string().optional().catch(undefined),
  bankCategory: z.string().optional().catch(undefined),
  bankSort: z.string().optional().catch(undefined),
  bankDirection: z.string().optional().catch(undefined),
  /** One bank line to open, from a link in the books. */
  bankLine: z.string().max(80).optional().catch(undefined),
};

export type BankActivityView = {
  query: string;
  show: BankActivityShow;
  flow: BankActivityFlow;
  category: string;
  sort: BankActivitySort;
  direction: "asc" | "desc";
};

const oneOf = <T extends string>(value: unknown, values: readonly T[], fallback: T): T =>
  typeof value === "string" && values.includes(value as T) ? value as T : fallback;

export function normalizeBankActivityView(input: Partial<Record<keyof BankActivityView, unknown>>): BankActivityView {
  return {
    query: typeof input.query === "string" ? input.query.trim().slice(0, 200) : "",
    show: oneOf(input.show, BANK_ACTIVITY_SHOWS, "all"),
    flow: oneOf(input.flow, BANK_ACTIVITY_FLOWS, "all"),
    category: typeof input.category === "string" && STATEMENT_CATEGORIES.includes(input.category) ? input.category : "all",
    sort: oneOf(input.sort, BANK_ACTIVITY_SORTS, "posted_on"),
    direction: oneOf(input.direction, ["asc", "desc"] as const, "desc"),
  };
}

export type BankActivityRow = {
  id: string;
  posted_on: string;
  amount_cents: number | string;
  name?: string | null;
  description?: string | null;
  direction?: string | null;
  books?: { category: string } | null;
  tag?: { onboarding_id?: string | null; asset_label?: string | null; vendor_name?: string | null; portfolio_asset_id?: string | null } | null;
  countedOnboardingId?: string | null;
  countedAllocations?: BankReceiptAllocation[];
  matched_invoice_id?: string | null;
  matched_application_id?: string | null;
};

export const rowDescription = (row: BankActivityRow) => String(row.name || row.description || "").trim();
export const rowVendor = (row: BankActivityRow) => row.tag?.vendor_name?.trim() || null;
export const rowInvestorId = (row: BankActivityRow) => row.countedOnboardingId ?? row.tag?.onboarding_id ?? null;
/** Older statement imports copied the vendor into the asset label; that copy is not an asset. */
export const rowAsset = (row: BankActivityRow) => {
  const asset = row.tag?.asset_label?.trim() || null;
  return asset && asset !== rowVendor(row) ? asset : null;
};
export const rowCents = (row: BankActivityRow) => Math.abs(Number(row.amount_cents));
export const rowSigned = (row: BankActivityRow) => (row.direction === "out" ? -1 : 1) * rowCents(row);

/** The one Related to rule shared by the list, filters and full-fund summary. */
export const rowHasAssignment = (row: BankActivityRow) => Boolean(rowVendor(row) || rowAsset(row) || rowInvestorId(row));

export function rowNeeds(row: BankActivityRow): string[] {
  const needs: string[] = [];
  if (!row.books) needs.push("Category");
  if (row.direction === "out" && !rowHasAssignment(row)) needs.push("Assignment");
  return needs;
}

export function filterBankActivity<T extends BankActivityRow>(rows: T[], view: BankActivityView, investorName: (id: string) => string | null): T[] {
  const words = view.query.toLowerCase().split(/\s+/).filter(Boolean);
  return rows.filter((row) => {
    if (view.flow !== "all" && (row.direction === "out" ? "out" : "in") !== view.flow) return false;
    if (view.category !== "all" && row.books?.category !== view.category) return false;
    const investor = rowInvestorId(row);
    if (view.show === "uncategorized" && row.books) return false;
    if (view.show === "investor" && !investor) return false;
    if (view.show === "asset" && !rowAsset(row)) return false;
    if ((view.show === "no_vendor" || view.show === "unassigned") && rowHasAssignment(row)) return false;
    if (view.show === "vendor" && !rowVendor(row)) return false;
    if (view.show === "conflicts" && bankAssignmentCount(bankAssignmentFromTag(row.tag)) < 2 && !(row.countedOnboardingId && row.countedOnboardingId !== (row.tag?.onboarding_id ?? null))) return false;
    if (view.show === "unmatched" && (rowHasAssignment(row) || row.matched_invoice_id || row.matched_application_id || row.books)) return false;
    if (!words.length) return true;
    const text = [rowDescription(row), row.description, rowVendor(row), row.books?.category, rowAsset(row), investor ? investorName(investor) : null, ...(row.countedAllocations ?? []).map((item) => investorName(item.onboardingId)), (rowCents(row) / 100).toFixed(2), row.posted_on]
      .filter(Boolean).join(" ").toLowerCase();
    return words.every((word) => text.includes(word.replace(/[$,]/g, "")) || text.includes(word));
  });
}

/** Blank values always sort last, whichever way the column is sorted. */
export function sortBankActivity<T extends BankActivityRow>(rows: T[], sort: BankActivitySort, direction: "asc" | "desc", investorName: (id: string) => string | null): T[] {
  const key = (row: T): string | number | null => {
    switch (sort) {
      case "posted_on": return row.posted_on || null;
      case "description": return rowDescription(row).toLowerCase() || null;
      case "amount": return rowSigned(row);
      case "category": return row.books?.category?.toLowerCase() ?? null;
      case "assignment": { const id = rowInvestorId(row); return (id ? investorName(id) : rowAsset(row) ?? rowVendor(row))?.toLowerCase() ?? null; }
      case "vendor": return rowVendor(row)?.toLowerCase() ?? null;
      case "investor": { const id = rowInvestorId(row); return id ? (investorName(id) ?? "").toLowerCase() || null : null; }
      case "asset": return rowAsset(row)?.toLowerCase() ?? null;
    }
  };
  const flip = direction === "asc" ? 1 : -1;
  return rows.map((row, index) => ({ row, index, value: key(row) })).sort((a, b) => {
    if (a.value == null || b.value == null) return a.value == null && b.value == null ? a.index - b.index : a.value == null ? 1 : -1;
    const order = typeof a.value === "number" && typeof b.value === "number" ? a.value - b.value : String(a.value).localeCompare(String(b.value));
    return order ? order * flip : a.index - b.index;
  }).map((item) => item.row);
}

export function bankActivitySummary(rows: BankActivityRow[]) {
  let inCents = 0, outCents = 0, needCategory = 0, needVendor = 0;
  for (const row of rows) {
    if (row.direction === "out") outCents += rowCents(row); else inCents += rowCents(row);
    if (!row.books) needCategory += 1;
    if (!rowHasAssignment(row)) needVendor += 1;
  }
  return { inCents, outCents, needCategory, needVendor };
}

/* ---------------- Vendors ---------------- */

export const VENDOR_NAME_MAX = 120;
export const cleanVendorName = (value: string) => value.replace(/\s+/g, " ").trim().slice(0, VENDOR_NAME_MAX);

export type VendorSuggestionGroup = "Banks and cards" | "Business software and services";
export type VendorSuggestion = { name: string; group: VendorSuggestionGroup };

/** Shared starting points only. Choosing one saves that label on this fund; it never connects an outside account. */
export const SUGGESTED_VENDORS: readonly VendorSuggestion[] = [
  { name: "American Express", group: "Banks and cards" },
  { name: "Bank of America", group: "Banks and cards" },
  { name: "Capital One", group: "Banks and cards" },
  { name: "Chase", group: "Banks and cards" },
  { name: "Citibank", group: "Banks and cards" },
  { name: "Customer's Bank", group: "Banks and cards" },
  { name: "Mercury", group: "Banks and cards" },
  { name: "PNC Bank", group: "Banks and cards" },
  { name: "Texas Capital Bank", group: "Banks and cards" },
  { name: "U.S. Bank", group: "Banks and cards" },
  { name: "Wells Fargo", group: "Banks and cards" },
  { name: "ADP", group: "Business software and services" },
  { name: "Adobe", group: "Business software and services" },
  { name: "Amazon Web Services", group: "Business software and services" },
  { name: "Google Workspace", group: "Business software and services" },
  { name: "Gusto", group: "Business software and services" },
  { name: "Harmonious LLC", group: "Business software and services" },
  { name: "Microsoft 365", group: "Business software and services" },
  { name: "Salesforce", group: "Business software and services" },
  { name: "Slack", group: "Business software and services" },
  { name: "Zoom", group: "Business software and services" },
];
export const VENDOR_SUGGESTION_GROUPS: readonly VendorSuggestionGroup[] = ["Banks and cards", "Business software and services"];

/** A typed name reuses the saved spelling when the fund already has that vendor, so one vendor never appears twice. */
export function resolveVendorName(input: string | null | undefined, existing: readonly string[]): string | null {
  const name = cleanVendorName(input ?? "");
  if (!name) return null;
  return existing.find((vendor) => vendor.toLowerCase() === name.toLowerCase()) ?? name;
}

export function vendorChoices(existing: readonly string[], typed: string): { vendors: string[]; suggestions: VendorSuggestion[]; create: string | null } {
  const vendors = [...new Set(existing.map(cleanVendorName).filter(Boolean))].sort((a, b) => a.localeCompare(b));
  const saved = new Set(vendors.map((vendor) => vendor.toLowerCase()));
  const suggestions = SUGGESTED_VENDORS.filter((vendor) => !saved.has(vendor.name.toLowerCase()));
  const name = cleanVendorName(typed);
  const alreadyListed = [...vendors, ...SUGGESTED_VENDORS.map((vendor) => vendor.name)]
    .some((vendor) => vendor.toLowerCase() === name.toLowerCase());
  return { vendors, suggestions, create: name && !alreadyListed ? name : null };
}

const sameBankText = (a: BankActivityRow, b: BankActivityRow) => {
  return exactBankDescription(a).length > 0 && exactBankDescription(a) === exactBankDescription(b);
};

/** The vendor already named on another line with the same bank description. A suggestion only. */
export function suggestedVendor(row: BankActivityRow, rows: BankActivityRow[]): string | null {
  const choices = bankAssignmentSuggestions(row, rows).find((item) => item.field === "vendor")?.choices;
  return choices?.length === 1 ? choices[0]!.value : null;
}

/** Other lines with the same bank description and direction that have no vendor yet. */
export function similarWithoutVendor(row: BankActivityRow, rows: BankActivityRow[]): string[] {
  return rows.filter((other) => other.id !== row.id && !rowVendor(other) && !rowInvestorId(other) && !rowAsset(other) && (other.direction === "out") === (row.direction === "out") && sameBankText(row, other)).map((other) => other.id);
}

/* ---------------- Categories ---------------- */

export type CategoryGroup = "Expenses" | "Income" | "Capital and investments";
export const categoryGroup = (category: string): CategoryGroup =>
  isExpenseCategory(category) ? "Expenses" : isIncomeCategory(category) ? "Income" : "Capital and investments";

/** Categories ordered for the line: money out lists expenses first, money in lists capital and income first. */
export function categoryChoices(direction: "in" | "out"): { value: string; label: string; group: CategoryGroup }[] {
  const order: CategoryGroup[] = direction === "out" ? ["Expenses", "Capital and investments", "Income"] : ["Capital and investments", "Income", "Expenses"];
  return STATEMENT_CATEGORIES.map((category, index) => ({ value: category, label: category, group: categoryGroup(category), index }))
    .sort((a, b) => order.indexOf(a.group) - order.indexOf(b.group) || a.index - b.index)
    .map(({ value, label, group }) => ({ value, label, group }));
}

export const SUGGESTION_FIELDS = ["vendor", "category", "investor", "asset"] as const;
export type SuggestionField = (typeof SUGGESTION_FIELDS)[number];
export type AssignmentValues = Record<SuggestionField, string | null>;
export type SuggestionSource = { id: string; description: string; date: string; amountCents: number };
export type AssignmentSuggestion = { field: SuggestionField; choices: { value: string; sources: SuggestionSource[] }[] };
export type BankSuggestionReview = { row: BankActivityRow; fingerprint: string; suggestions: AssignmentSuggestion[] };
export type SuggestionApproval = { id: string; fingerprint: string; values: Partial<Record<SuggestionField, string | undefined>> };

/** Full descriptions: do not truncate, strip reference numbers or guess approximate matches. */
export const exactBankDescription = (row: BankActivityRow) => rowDescription(row).toLowerCase().replace(/\s+/g, " ").trim();
export const assignmentValues = (row: BankActivityRow): AssignmentValues => ({ vendor: rowVendor(row), category: row.books?.category || null, investor: rowInvestorId(row), asset: rowAsset(row) });
export const suggestionFingerprint = (row: BankActivityRow) => JSON.stringify([row.id, exactBankDescription(row), row.direction, row.amount_cents, assignmentValues(row)]);

/** An explicit saved assignment offers completion, never replacement or receipt reassignment. */
export function unfinishedBankMatches(source: BankActivityRow, candidates: readonly BankActivityRow[]): BankActivityRow[] {
  if (bankAssignmentCount(bankAssignmentFromTag(source.tag)) !== 1 || !exactBankDescription(source)) return [];
  return candidates.filter((row) => row.id !== source.id && exactBankDescription(row) === exactBankDescription(source)
    && row.direction === source.direction && !row.countedOnboardingId
    && bankAssignmentCount(bankAssignmentFromTag(row.tag)) === 0);
}

/** Caller supplies same-fund authorized records. Every disagreeing value remains visible for review. */
export function bankAssignmentSuggestions(row: BankActivityRow, candidates: readonly BankActivityRow[]): AssignmentSuggestion[] {
  const key = exactBankDescription(row);
  if (!key) return [];
  const matches = candidates.filter((other) => other.id !== row.id && exactBankDescription(other) === key && other.direction === row.direction);
  const current = assignmentValues(row);
  return SUGGESTION_FIELDS.filter((field) => !current[field] && (field === "category" || (!current.vendor && !current.investor && !current.asset))).flatMap((field) => {
    const byValue = new Map<string, { value: string; sources: SuggestionSource[] }>();
    for (const other of matches) {
      const value = assignmentValues(other)[field];
      if (!value || (field === "category" && !STATEMENT_CATEGORIES.includes(value))) continue;
      const found = byValue.get(value) ?? { value, sources: [] };
      found.sources.push({ id: other.id, description: rowDescription(other), date: other.posted_on, amountCents: rowCents(other) });
      byValue.set(value, found);
    }
    const choices = [...byValue.values()].sort((a, b) => a.value.localeCompare(b.value));
    return choices.length ? [{ field, choices }] : [];
  });
}

export function validateSuggestionApproval(row: BankActivityRow, candidates: readonly BankActivityRow[], approval: SuggestionApproval): string | null {
  return validateSuggestionReview({ row, fingerprint: suggestionFingerprint(row), suggestions: bankAssignmentSuggestions(row, candidates) }, approval);
}

/** Select-all picks only what has one possible answer. Anything with several candidates waits for a deliberate choice. */
export function unambiguousSuggestionValues(review: BankSuggestionReview): SuggestionApproval["values"] {
  const values: SuggestionApproval["values"] = {};
  const category = review.suggestions.find((item) => item.field === "category");
  if (category?.choices.length === 1) values.category = category.choices[0]!.value;
  const related = review.suggestions.filter((item) => item.field !== "category");
  if (related.length === 1 && related[0]!.choices.length === 1) values[related[0]!.field] = related[0]!.choices[0]!.value;
  return values;
}

/** One rule for a single line and for several selected lines: every match type needs the same current evidence. */
export function validateSuggestionReview(review: BankSuggestionReview, approval: SuggestionApproval): string | null {
  if (review.row.id !== approval.id || review.fingerprint !== approval.fingerprint) return "This line changed. Refresh suggestions before approving.";
  const suggestions = review.suggestions;
  const fields = Object.entries(approval.values).filter((entry) => typeof entry[1] === "string") as [SuggestionField, string][];
  if (!fields.length) return "Choose at least one suggestion.";
  if (fields.filter(([field]) => field !== "category").length > 1) return "Choose one vendor, investor or asset suggestion.";
  for (const [field, value] of fields) {
    if (!suggestions.find((item) => item.field === field)?.choices.some((choice) => choice.value === value)) return "A suggested match changed. Refresh suggestions before approving.";
  }
  return null;
}
