/**
 * Show a picked value on its line before the save returns, and put the line back if the save is refused.
 * Display only: the server save stays the authority, and the following reload replaces these rows.
 */
type Row = { id: string };

export function patchRows<T extends Row>(rows: readonly T[], ids: readonly string[], patch: (row: T) => T): { next: T[]; previous: T[] } {
  const wanted = new Set(ids);
  const previous: T[] = [];
  const next = rows.map((row) => {
    if (!wanted.has(row.id)) return row;
    previous.push(row);
    return patch(row);
  });
  return { next, previous };
}

/** Put back only the given lines, so other lines saved meanwhile keep their values. */
export function restoreRows<T extends Row>(rows: readonly T[], previous: readonly T[]): T[] {
  const byId = new Map(previous.map((row) => [row.id, row]));
  return rows.map((row) => byId.get(row.id) ?? row);
}

type BankRow = Row & { books?: Record<string, unknown> | null; tag?: Record<string, unknown> | null };

export function withBankCategory<T extends BankRow>(row: T, category: string | null): T {
  if (!category) return row.books ? { ...row, books: { ...row.books, category: null } } : row;
  return { ...row, books: { ...(row.books ?? {}), category } };
}

export type RelatedPick = { investor?: string | null; asset?: string | null; vendor?: string | null };

/** One Related to choice replaces the others, matching the saved rule. */
export function withBankRelated<T extends BankRow>(row: T, choice: RelatedPick): T {
  return { ...row, tag: { ...(row.tag ?? {}), onboarding_id: choice.investor ?? null, asset_label: choice.asset ?? null, portfolio_asset_id: null, vendor_name: choice.vendor ?? null } };
}

/** Bulk vendor saves leave investor and asset lines unchanged, so the preview does too. */
export function withBankVendor<T extends BankRow>(row: T, vendor: string | null): T {
  const tag = row.tag ?? {};
  const asset = typeof tag["asset_label"] === "string" && tag["asset_label"] !== tag["vendor_name"] ? tag["asset_label"] : null;
  if (tag["onboarding_id"] || tag["portfolio_asset_id"] || asset) return row;
  return { ...row, tag: { ...tag, vendor_name: vendor } };
}

export type StatementLineSave = { category?: string | null; skip?: boolean; assignmentChanged?: boolean; onboardingId?: string | null; assetId?: string | null; vendor?: string | null };

export function withStatementLine<T extends Row>(line: T, save: StatementLineSave): T {
  const next: Record<string, unknown> = { ...line };
  if (save.category !== undefined) next["confirmed_category"] = save.category;
  if (save.skip !== undefined) next["skip"] = save.skip;
  if (save.assignmentChanged) {
    next["matched_onboarding_id"] = save.onboardingId ?? null;
    next["matched_asset_id"] = save.assetId ?? null;
    next["matched_vendor"] = save.vendor ?? null;
  }
  return next as T;
}
