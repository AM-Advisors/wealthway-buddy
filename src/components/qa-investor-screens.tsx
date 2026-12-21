import { AcceptCloseCard } from "@/components/accept-close-card";
import { useState } from "react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { TestInvestorBadge } from "@/components/test-investor-control";
import { InvestorFacts, InvestorNameCell, InvestorSectionTabs, InvestorStepProgress, InvestorsPageHeader, InvestorAvatar } from "@/components/investor-ui";
import { InvestmentChecklist } from "@/components/investment-readiness";
import { rosterProgress } from "@/lib/investor-record-model";
import { onboardingSigningLabel } from "@/lib/investment-lifecycle";
import { visibleInNormalInvestorView } from "@/lib/test-investor";

const ROWS = [
  { name: "Rowan Fablewood", sub: "Individual", amount: "$50,000", status: "In progress", next: "Investor: sign the subscription agreement", done: 3, total: 6 },
  { name: "Fablewood Holdings LLC", sub: "Company · Not signed in yet", amount: "$250,000", status: "Ready", next: "No action needed", done: 6, total: 6 },
];
const TEST_ROW = { name: "Fictional Test Investor", sub: "Individual · Test walkthrough", amount: "$10,000", status: "In progress", next: "Investor: review the subscription agreement", done: 2, total: 6 };
type Tab = "overview" | "details" | "documents";

/** Fictional check: the shared investor heading, facts, tabs and list rows that fund managers and Harmonious both see. No server calls. */
export function QaInvestorScreens() {
  const [tab, setTab] = useState<Tab>("overview");
  const [showTests, setShowTests] = useState(false);
  const [staffReviews, setStaffReviews] = useState(false);
  const [fundingScenario, setFundingScenario] = useState<"unfunded" | "funded" | "ready" | "closed">("unfunded");
  const rows = showTests ? [TEST_ROW] : ROWS;
  const progressReadiness = { completeCount: 18, requiredCount: 18, percentComplete: 100, terminal: "closed", closeReady: false, nextAction: null, closeBlockers: [], stages: [], ruleVersion: "fictional", items: [...Array.from({ length: 19 }, (_, n) => ({ key: `complete-${n}`, label: `Tracked item ${n + 1}`, status: "complete", required: n < 18 })), ...Array.from({ length: 3 }, (_, n) => ({ key: `unused-${n}`, label: `Not applicable ${n + 1}`, status: "not_applicable", required: false }))] };
  const progress = rosterProgress({ onboardingId: "fictional-progress", closeReady: false, readiness: progressReadiness });
  return (
    <section aria-label="Investor screens check" className="space-y-5">
      <p className="text-sm text-muted-foreground">Fictional check: the shared look used on the Investors page, a fund's investor list and one investor's page.</p>
      <section aria-label="Additional wire check"><h2 className="text-xl font-semibold">Additional wire check</h2><p>Fictional receipts only. No records or money are changed.</p><AcceptCloseCard onboardingId="qa-additional-wire" /></section>
      <InvestorsPageHeader title={showTests ? "Test investors" : "Investors"} description={showTests ? "Fictional test investments stay separate from active totals." : "Active investors in your funds. Open a name to see their details, documents and next step."} />
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-card p-3">
        <p className="text-sm text-muted-foreground">{showTests ? "1 test investment, never included in active totals." : "2 active investors. Test investments are hidden."}</p>
        <Button variant={showTests ? "default" : "outline"} aria-pressed={showTests} onClick={() => setShowTests((value) => !value)}>{showTests ? "Back to active investors" : "Test investors (1)"}</Button>
      </div>
      <ul className="divide-y overflow-hidden rounded-xl border bg-card">
        {rows.map((r) => (
          <li key={r.name} className="grid gap-1 p-3 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,2fr)] sm:items-center sm:gap-4">
            <InvestorNameCell name={r.name} badges={showTests ? <TestInvestorBadge className="ml-2 border-accent text-foreground" /> : null}><p className="truncate text-xs text-muted-foreground">{r.sub}</p></InvestorNameCell>
            <p className="text-base font-medium">{r.amount}</p>
            <div className="min-w-0"><Badge variant={r.status === "Ready" ? "default" : "outline"}>{r.status}</Badge><p className="mt-1 truncate text-sm text-muted-foreground">{r.next}</p><InvestorStepProgress done={r.done} total={r.total} />{showTests && <Button className="mt-2" size="sm" variant="outline">Test walkthrough</Button>}</div>
          </li>
        ))}
      </ul>
      <section aria-label="Normal investor reviews check" className="space-y-3 rounded-xl border p-4">
        <h2 className="text-xl font-semibold">Normal investor reviews</h2>
        <Button variant="outline" onClick={() => setStaffReviews((value) => !value)}>{staffReviews ? "Show manager reviews" : "Show staff reviews"}</Button>
        <p>{staffReviews ? "Staff reviews include test investments." : "Manager reviews exclude test investments."}</p>
        <ul>{[{ name: "Fictional real investment", test: false }, { name: "Fictional test review", test: true }]
          .filter((row) => visibleInNormalInvestorView(row.test, staffReviews))
          .map((row) => <li key={row.name}>{row.name}</li>)}</ul>
      </section>
      <div className="space-y-4 rounded-xl border bg-card p-4 sm:p-6">
        <div className="flex min-w-0 items-start gap-4">
          <InvestorAvatar name="Rowan Fablewood" large />
          <div className="min-w-0"><h2 className="font-heading text-2xl font-semibold sm:text-3xl">Rowan Fablewood</h2><p className="mt-1 text-base text-muted-foreground">Rowan Fablewood · Signing in progress</p></div>
        </div>
        <InvestorFacts facts={[{ label: "Investment amount", value: "$50,000" }, { label: "Money received", value: "None yet" }, { label: "Investing as", value: "Individual" }, { label: "Email", value: "rowan@example.test" }, { label: "Sign-in", value: "Has an account" }]} />
      </div>
      <InvestorSectionTabs label="Investor sections" value={tab} onChange={setTab} tabs={[{ value: "overview", label: "Overview" }, { value: "details", label: "Details" }, { value: "documents", label: "Documents" }]} />
      <p role="status">Open section: {tab}</p>
      <section aria-label="Signed copy status check" className="space-y-3">
        <h2 className="text-xl font-semibold">Signed copy and next action</h2>
        <p>{onboardingSigningLabel("harmonious_review", false, { outsideSigned: true, nextAction: "Fund manager: approve subscription" })}</p>
        <p>Agreement status: signed copy on file. This does not confirm both parties signed.</p>
        <p>{onboardingSigningLabel("signature", true, { countersignPending: true })}</p>
      </section>
      <section aria-label="Matching progress counts check" className="space-y-3">
        <h2 className="text-xl font-semibold">Matching progress counts</h2>
        <p>Fictional closed investment: both views use the same required-item totals.</p>
        {progress && <InvestorStepProgress done={progress.done} total={progress.total} />}
        <InvestmentChecklist onboardingId="fictional-progress" providedData={{ viewer: "staff", fundName: "Fictional fund", profileLabel: "Fictional closed investor", readiness: progressReadiness }} />
      </section>
      <section aria-label="Funding approval visibility check" className="space-y-3">
        <h2 className="text-xl font-semibold">Funding approval visibility</h2>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={() => setFundingScenario("unfunded")}>Unfunded example</Button>
          <Button variant="outline" onClick={() => setFundingScenario("funded")}>Funded example</Button>
          <Button variant="outline" onClick={() => setFundingScenario("ready")}>Ready to Close example</Button>
          <Button variant="outline" onClick={() => setFundingScenario("closed")}>Closed example</Button>
        </div>
        <InvestmentChecklist onboardingId="fictional-funding-visibility" providedData={{ viewer: "staff", fundName: "Fictional fund", profileLabel: "Fictional investor", readiness: {
          closeReady: fundingScenario === "ready", terminal: fundingScenario === "closed" ? "closed" : null, items: [
            { key: "funding", label: "Capital received and reconciled", status: fundingScenario === "unfunded" ? "not_started" : "complete", required: true },
            { key: "approved_to_fund", label: "Subscription approval", status: fundingScenario === "ready" || fundingScenario === "closed" ? "complete" : "needs_fund_manager", owner: "fund_manager", required: true },
          ], stages: [], percentComplete: fundingScenario === "ready" || fundingScenario === "closed" ? 100 : 50, completeCount: fundingScenario === "ready" || fundingScenario === "closed" ? 2 : 1, requiredCount: 2, nextAction: null, closeBlockers: [], ruleVersion: "fictional",
        } }} fundingApprovalNotice={<h3>Approve investor to send funds</h3>} fundingApprovalAction={<Button>Approve to send funds</Button>} />
      </section>
    </section>
  );
}
