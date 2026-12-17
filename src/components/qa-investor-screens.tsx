import { useState } from "react";

import { Badge } from "@/components/ui/badge";
import { InvestorFacts, InvestorNameCell, InvestorSectionTabs, InvestorStepProgress, InvestorsPageHeader, InvestorAvatar } from "@/components/investor-ui";

const ROWS = [
  { name: "Rowan Fablewood", sub: "Individual", amount: "$50,000", status: "In progress", next: "Investor: sign the subscription agreement", done: 3, total: 6 },
  { name: "Fablewood Holdings LLC", sub: "Company · Not signed in yet", amount: "$250,000", status: "Ready", next: "No action needed", done: 6, total: 6 },
];
type Tab = "overview" | "details" | "documents";

/** Fictional check: the shared investor heading, facts, tabs and list rows that fund managers and Harmonious both see. No server calls. */
export function QaInvestorScreens() {
  const [tab, setTab] = useState<Tab>("overview");
  return (
    <section aria-label="Investor screens check" className="space-y-5">
      <p className="text-sm text-muted-foreground">Fictional check: the shared look used on the Investors page, a fund's investor list and one investor's page.</p>
      <InvestorsPageHeader title="Investors" description="Every investor in your funds. Open a name to see their details, documents and next step." />
      <ul className="divide-y overflow-hidden rounded-xl border bg-card">
        {ROWS.map((r) => (
          <li key={r.name} className="grid gap-1 p-3 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,2fr)] sm:items-center sm:gap-4">
            <InvestorNameCell name={r.name}><p className="truncate text-xs text-muted-foreground">{r.sub}</p></InvestorNameCell>
            <p className="text-base font-medium">{r.amount}</p>
            <div className="min-w-0"><Badge variant={r.status === "Ready" ? "default" : "outline"}>{r.status}</Badge><p className="mt-1 truncate text-sm text-muted-foreground">{r.next}</p><InvestorStepProgress done={r.done} total={r.total} /></div>
          </li>
        ))}
      </ul>
      <div className="space-y-4 rounded-xl border bg-card p-4 sm:p-6">
        <div className="flex min-w-0 items-start gap-4">
          <InvestorAvatar name="Rowan Fablewood" large />
          <div className="min-w-0"><h2 className="font-heading text-2xl font-semibold sm:text-3xl">Rowan Fablewood</h2><p className="mt-1 text-base text-muted-foreground">Rowan Fablewood · Signing in progress</p></div>
        </div>
        <InvestorFacts facts={[{ label: "Investment amount", value: "$50,000" }, { label: "Money received", value: "None yet" }, { label: "Investing as", value: "Individual" }, { label: "Email", value: "rowan@example.test" }, { label: "Sign-in", value: "Has an account" }]} />
      </div>
      <InvestorSectionTabs label="Investor sections" value={tab} onChange={setTab} tabs={[{ value: "overview", label: "Overview" }, { value: "details", label: "Details" }, { value: "documents", label: "Documents" }]} />
      <p role="status">Open section: {tab}</p>
    </section>
  );
}
