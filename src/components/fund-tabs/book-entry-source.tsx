import type { ReactNode } from "react";
import { Link, useRouter } from "@tanstack/react-router";

import { BOOKS_SECTION_HASH, RELATED_KIND_LABEL, fundWorkspaceOf, type BookEntryLink } from "@/lib/books-links";

type MoneyTab = "transactions" | "statements" | "accounting";
type MoneySearch = { bankLine?: string; statementOpen?: string };

/** The fund workspace this screen sits in. Read-only viewers and test screens have none, so they get plain text. */
function useFundSide() {
  const router = useRouter({ warn: false }) as { state?: { location?: { pathname?: string } } } | undefined;
  return fundWorkspaceOf(router?.state?.location?.pathname);
}

/** A link between the fund's money screens that stays on the same side (Operations or client). Navigation only. */
export function MoneyScreenLink({ fundId, tab, search = {}, hash, onClick, plain = false, children }: { fundId: string; tab: MoneyTab; search?: MoneySearch; hash?: string; onClick?: () => void; plain?: boolean; children: ReactNode }) {
  const side = useFundSide();
  if (plain || !side) return <span>{children}</span>;
  const shared = { params: { fundId }, resetScroll: false, className: "underline hover:text-foreground", ...(hash ? { hash } : {}), ...(onClick ? { onClick } : {}) };
  return side === "ops"
    ? <Link to="/ops/fund/$fundId" search={{ tab, ...search }} {...shared}>{children}</Link>
    : <Link to="/client/funds/$fundId" search={{ tab, ...search }} {...shared}>{children}</Link>;
}

/** Where one books entry came from: its bank line, the statement it was applied from, and what the line is related to. */
export function BookEntrySource({ fundId, bankTransactionId, link, plain = false }: { fundId: string; bankTransactionId: string | null | undefined; link?: BookEntryLink | null | undefined; plain?: boolean }) {
  if (!bankTransactionId) return <span>Entered in Bookkeeping</span>;
  return (
    <span className="inline-flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
      <MoneyScreenLink fundId={fundId} tab="transactions" search={{ bankLine: bankTransactionId }} plain={plain}>Bank activity</MoneyScreenLink>
      {link?.statementId ? <MoneyScreenLink fundId={fundId} tab="statements" search={{ statementOpen: link.statementId }} plain={plain}>Statement: {link.statementName ?? "Statement"}</MoneyScreenLink> : null}
      {link?.relatedTo && link.relatedKind ? <span className="text-muted-foreground">{RELATED_KIND_LABEL[link.relatedKind]}: {link.relatedTo}</span> : null}
    </span>
  );
}

let pendingLedgerSearch: string | null = null;
/** The entry a "General ledger" link asked for; read once when the ledger opens. */
export function takeLedgerSearch(): string {
  const value = pendingLedgerSearch ?? "";
  pendingLedgerSearch = null;
  return value;
}

/** On a bank or statement line that is in the books: says so and opens the General ledger at that entry. */
export function InBooksLink({ fundId, category, description }: { fundId: string; category: string | null | undefined; description: string | null | undefined }) {
  const side = useFundSide();
  if (!category) return null;
  return (
    <p className="text-xs text-muted-foreground">
      In the books under {category}.{" "}
      {side ? <MoneyScreenLink fundId={fundId} tab="accounting" hash={BOOKS_SECTION_HASH.ledger} onClick={() => { pendingLedgerSearch = (description ?? "").trim().slice(0, 200) || null; }}>Open in General ledger</MoneyScreenLink> : null}
    </p>
  );
}
