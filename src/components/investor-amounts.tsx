import { money } from "@/lib/status";
import { COMMITTED_SOURCE_LABEL, type InvestorAmounts } from "@/lib/investor-amounts";

const shown = (cents: number | null | undefined, empty: string) => cents != null ? money(cents) : <span className="text-sm font-normal text-muted-foreground">{empty}</span>;

/** Signed, committed and received for one investor row. Stacks under the name on a phone. */
export function InvestorAmountsCell({ amounts, fallbackCents }: { amounts: InvestorAmounts | null | undefined; fallbackCents?: number | null }) {
  if (!amounts) return <p className="text-base font-medium">{shown(fallbackCents, "No amount yet")}</p>;
  return <div className="min-w-0">
    <dl className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-2 text-sm">
      <dt className="text-muted-foreground">Signed for</dt><dd className="text-right font-medium">{shown(amounts.signedCents, amounts.signedMissing ? "Not recorded yet" : "Not signed")}</dd>
      <dt className="text-muted-foreground">Committed</dt><dd className="text-right font-medium">{shown(amounts.committedCents, "No amount yet")}</dd>
      <dt className="text-muted-foreground">Received</dt><dd className="text-right font-medium">{money(amounts.receivedCents)}</dd>
      {amounts.unprovenCents > 0 ? <><dt className="text-muted-foreground">Not yet proven by bank</dt><dd className="text-right font-medium">{money(amounts.unprovenCents)}</dd></> : null}
    </dl>
    {amounts.committedSource ? <p className="mt-1 text-xs text-muted-foreground">Committed: {COMMITTED_SOURCE_LABEL[amounts.committedSource]}</p> : null}
    {amounts.notes.map((note) => <p key={note} className="mt-1 break-words text-xs font-medium text-destructive">{note}</p>)}
  </div>;
}

/** The same amounts as large figures, for the investor's own record and the fund totals. */
export function InvestorAmountsFigures({ signedCents, committedCents, receivedCents, remainingCents, unprovenCents = 0, signedEmpty = "Not signed" }: { signedCents: number | null; committedCents: number | null; receivedCents: number; remainingCents: number | null; unprovenCents?: number; signedEmpty?: string }) {
  const items: [string, React.ReactNode][] = [["Signed for", shown(signedCents, signedEmpty)], ["Committed", shown(committedCents, "No amount yet")], ["Received", money(receivedCents)], ...(unprovenCents > 0 ? [["Recorded, not yet proven by bank", money(unprovenCents)] as [string, React.ReactNode]] : []), ["Still to receive", shown(remainingCents, "No amount yet")]];
  return <dl className={`grid grid-cols-2 gap-px overflow-hidden rounded-xl border bg-border ${unprovenCents > 0 ? "sm:grid-cols-5" : "sm:grid-cols-4"}`}>
    {items.map(([label, value]) => <div key={label} className="bg-card p-3"><dt className="text-xs text-muted-foreground">{label}</dt><dd className="font-heading text-xl font-semibold">{value}</dd></div>)}
  </dl>;
}
