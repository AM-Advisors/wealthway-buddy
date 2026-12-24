import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import { fundBooksFn } from "@/lib/fund-tabs.functions";
import { accountingSummaryFn } from "@/lib/fund-books.functions";
import { FundAccountingPanel } from "@/components/fund-accounting-panel";
import { FundPayments } from "@/components/fund-payments";
import { Link, useLocation } from "@tanstack/react-router";
import { booksSectionFromHash } from "@/lib/books-links";
import { Ledger } from "./banking-tab";
import { usd } from "./shared";
import { DEFAULT_ACCOUNTING_SECTION, accountingSectionsFor, type AccountingSection } from "@/lib/fund-banking-sections";
import { MigratedBillingPanel } from "./migrated-billing-panel";
import { ServiceLevelUpgradeCard } from "./service-level-upgrade-card";
import { GeneralLedger } from "./general-ledger";
import { BooksStatusSummary } from "./books-status";
import { FundServiceAccessCard } from "./paid-service";

export type AccountingExtraView = "summary" | "reports" | "taxes";

type Section = AccountingSection;

/** Set by "Payments" buttons before switching to Accounting; read once when the section mounts. */
let pendingPaymentsOpen = false;
const OPEN_PAYMENTS_EVENT = "fund-accounting-open-payments";
/** Opens Accounting → Harmonious fees (fund payments) and scrolls to it, whether or not Accounting is already showing. */
export function requestFundPaymentsSection() {
  pendingPaymentsOpen = true;
  if (typeof window !== "undefined") window.dispatchEvent(new Event(OPEN_PAYMENTS_EVENT));
}

/** Fund → Money → Overview & books: Summary, Bookkeeping, General ledger, Reports, Taxes, Fund bills and Harmonious fees.
 * Bank records render once in the Money tab's Bank activity view. Records only; nothing moves money. */
export function AccountingWorkspace({ fundId, staff, extra }: { fundId: string; staff: boolean; extra?: (view: AccountingExtraView, go: (section: AccountingSection) => void) => React.ReactNode }) {
  const [section, setSection] = useState<Section>(DEFAULT_ACCOUNTING_SECTION);
  const [scrollToPayments, setScrollToPayments] = useState(false);
  // Payments links (#fund-payments) and the fund page's Payments button land on the fees section.
  useEffect(() => {
    if (!staff) return;
    const open = () => { pendingPaymentsOpen = false; setSection("fees"); setScrollToPayments(true); };
    if (pendingPaymentsOpen || window.location.hash === "#fund-payments") open();
    window.addEventListener(OPEN_PAYMENTS_EVENT, open);
    return () => window.removeEventListener(OPEN_PAYMENTS_EVENT, open);
  }, [staff]);
  useEffect(() => {
    if (!scrollToPayments || section !== "fees") return;
    const t = setTimeout(() => { document.getElementById("fund-payments")?.scrollIntoView({ behavior: "smooth" }); setScrollToPayments(false); }, 150);
    return () => clearTimeout(t);
  }, [scrollToPayments, section]);
  // Links from Bank activity and Statement review land on Bookkeeping or the General ledger.
  const hash = useLocation({ select: (location) => location.hash });
  useEffect(() => { const asked = booksSectionFromHash(hash); if (asked) setSection(asked); }, [hash]);
  const load = useServerFn(fundBooksFn);
  const q = useQuery({ queryKey: ["fund-books", fundId], queryFn: () => load({ data: { fundId } }) });
  const d = q.data as any;
  const books = q.isLoading ? <p className="text-sm text-muted-foreground">Loading books…</p> : q.error || !d ? <p className="text-sm text-destructive">{(q.error as Error)?.message ?? "Couldn't load the books."}</p> : null;
  return (
    <div className="space-y-5">
      <nav aria-label="Accounting sections" className="flex flex-wrap gap-1 rounded-lg border bg-muted/40 p-1">
        {accountingSectionsFor(staff).map((s) => (
          <button key={s.id} type="button" aria-current={section === s.id ? "page" : undefined} onClick={() => setSection(s.id)}
            className={cn("rounded-md px-3 py-1.5 text-sm transition-colors", section === s.id ? "bg-background font-medium text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground")}>
            {s.label}
          </button>
        ))}
      </nav>
      <p className="text-xs text-muted-foreground">Everything here is a record only. Nothing is paid, collected or moved. You can load statements and confirm each line yourself. Books entries come from the same bank records shown under {staff
        ? <Link to="/ops/fund/$fundId" params={{ fundId }} search={{ tab: "transactions" }} resetScroll={false} className="underline hover:text-foreground">Bank activity</Link>
        : <Link to="/client/funds/$fundId" params={{ fundId }} search={{ tab: "transactions" }} resetScroll={false} className="underline hover:text-foreground">Bank activity</Link>}.</p>

      {section === "bills" && (staff ? <FundAccountingPanel offeringId={fundId} defaultTab="expenses" /> : <p className="text-sm text-muted-foreground">Harmonious enters and approves the fund's bills. Ask your Harmonious team for a copy of any bill.</p>)}
      {section === "fees" && staff && (
        <Card><CardHeader><CardTitle className="text-base">Harmonious: fees, invoices and payments received</CardTitle><CardDescription>Bill fees, issue invoices and record payments received for this fund. Nothing is charged or moved automatically.</CardDescription></CardHeader><CardContent><FundPayments fundId={fundId} backTo="admin" embedded /></CardContent></Card>
      )}
      {section === "fees" && staff && <FundServiceAccessCard fundId={fundId} />}
      {section === "fees" && staff && <ServiceLevelUpgradeCard fundId={fundId} />}
      {section === "fees" && staff && <MigratedBillingPanel fundId={fundId} />}
      {section === "summary" && <div className="space-y-5"><Summary fundId={fundId} /><BooksStatusSummary fundId={fundId} staff={staff} />{extra?.("summary", setSection)}</div>}
      {section === "bookkeeping" && (books ?? (d ? <Ledger fundId={fundId} d={d} /> : null))}
      {section === "ledger" && <GeneralLedger fundId={fundId} staff={staff} onOpenBookkeeping={() => setSection("bookkeeping")} />}
      {section === "reports" && extra?.("reports", setSection)}
      {section === "taxes" && extra?.("taxes", setSection)}
    </div>
  );
}

function Summary({ fundId }: { fundId: string }) {
  const load = useServerFn(accountingSummaryFn);
  const q = useQuery({ queryKey: ["accounting-summary", fundId], queryFn: () => load({ data: { fundId } }) });
  if (q.isLoading) return <p className="text-sm text-muted-foreground">Loading summary…</p>;
  if (q.error || !q.data) return <p className="text-sm text-destructive">{(q.error as Error)?.message ?? "Couldn't load the summary."}</p>;
  const s = q.data;
  const tiles: { l: string; v: string; n?: string }[] = [
    { l: "Cash per latest statement", v: s.statementCashCents == null ? "-" : usd(s.statementCashCents), n: s.statementAsOf ? `as of ${s.statementAsOf}` : "No applied statement yet" },
    { l: "Net of recorded bank lines", v: usd(s.bankLinesCashCents), n: `${s.bankLines} line(s)` },
    { l: "Bank lines not assigned", v: String(s.notAssignedLines ?? s.unmatchedLines) },
    { l: "Bank lines without category", v: String(s.uncategorizedLines ?? 0) },
    { l: "Statements still in review", v: String(s.draftStatements) },
    { l: "Unpaid fund bills", v: String(s.unpaidBills), n: usd(s.unpaidBillsCents) },
    ...(s.staff ? [{ l: "Open Harmonious invoices", v: String(s.openInvoices ?? 0), n: usd(s.openInvoicesCents ?? 0) }] : []),
  ];
  return (
    <div className="grid gap-3 sm:grid-cols-3">
      {tiles.map((t) => (
        <Card key={t.l}><CardContent className="p-4"><p className="text-xs text-muted-foreground">{t.l}</p><p className="text-xl font-semibold">{t.v}</p>{t.n && <p className="text-xs text-muted-foreground">{t.n}</p>}</CardContent></Card>
      ))}
    </div>
  );
}
