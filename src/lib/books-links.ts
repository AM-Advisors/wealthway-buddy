// Pure rules connecting a books entry to the bank line and statement it came from. No I/O.
// Display and navigation only: nothing here counts money, changes books or grants access.
import { bankAssignmentCount, bankAssignmentFromTag } from "./bank-line-assignment";

export type BookRelatedKind = "investor" | "asset" | "vendor";

/** Where one books entry came from, and what its bank line is related to now. */
export type BookEntryLink = {
  bankTransactionId: string;
  /** The statement this bank line was applied from, when there is one. */
  statementId: string | null;
  statementName: string | null;
  relatedTo: string | null;
  relatedKind: BookRelatedKind | null;
};

export type BookLinkTag = { onboarding_id?: string | null; portfolio_asset_id?: string | null; asset_label?: string | null; vendor_name?: string | null };

const text = (value: unknown) => (typeof value === "string" ? value.trim() : "") || null;

/** The one Related to choice on a bank line. Older lines holding several choices show none here, so nothing is guessed. */
export function relatedFromTag(tag: BookLinkTag | null | undefined, investorName: (id: string) => string | null | undefined): { relatedTo: string | null; relatedKind: BookRelatedKind | null } {
  const none = { relatedTo: null, relatedKind: null };
  if (!tag) return none;
  const assignment = bankAssignmentFromTag(tag);
  if (bankAssignmentCount(assignment) !== 1) return none;
  if (assignment.investor) return { relatedTo: text(investorName(String(assignment.investor))) ?? "Investor", relatedKind: "investor" };
  const vendor = text(assignment.vendor);
  if (vendor) return { relatedTo: vendor, relatedKind: "vendor" };
  const asset = text(assignment.label);
  return asset ? { relatedTo: asset, relatedKind: "asset" } : assignment.asset ? { relatedTo: "Asset", relatedKind: "asset" } : none;
}

export function bookEntryLink(bankTransactionId: string, tag: BookLinkTag | null | undefined, statement: { id: string; fileName: string | null } | null | undefined, investorName: (id: string) => string | null | undefined): BookEntryLink {
  return { bankTransactionId, statementId: statement?.id ?? null, statementName: statement ? text(statement.fileName) ?? "Statement" : null, ...relatedFromTag(tag, investorName) };
}

export const RELATED_KIND_LABEL: Record<BookRelatedKind, string> = { investor: "Investor", asset: "Asset", vendor: "Vendor" };

/** Plain words for where an entry came from. */
export function bookSourceLabel(bankTransactionId: string | null | undefined, link: BookEntryLink | null | undefined): string {
  if (!bankTransactionId) return "Entered in Bookkeeping";
  return link?.statementId ? `Statement review: ${link.statementName ?? "Statement"}` : "Bank activity";
}

/** Bank lines that have not reached the books yet: no category saved. */
export function linesWaitingForBooks(transactions: readonly { books?: { category?: string | null } | null }[]): number {
  return transactions.filter((line) => !line.books?.category).length;
}

export type BooksSectionHash = "ledger" | "bookkeeping";
export const BOOKS_SECTION_HASH: Record<BooksSectionHash, string> = { ledger: "general-ledger", bookkeeping: "bookkeeping" };

/** The Overview & books section a link asked for, from the page address. */
export function booksSectionFromHash(hash: string | null | undefined): BooksSectionHash | null {
  const value = String(hash ?? "").replace(/^#/, "");
  return value === BOOKS_SECTION_HASH.ledger ? "ledger" : value === BOOKS_SECTION_HASH.bookkeeping ? "bookkeeping" : null;
}

/** Which fund workspace a page address belongs to, so links stay on the same side. Anything else gets plain text. */
export function fundWorkspaceOf(pathname: string | null | undefined): "ops" | "client" | null {
  const path = String(pathname ?? "");
  return /^\/ops\/fund\/[^/]+\/?$/.test(path) ? "ops" : /^\/client\/funds\/[^/]+\/?$/.test(path) ? "client" : null;
}
