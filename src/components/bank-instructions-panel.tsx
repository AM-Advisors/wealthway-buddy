import { useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Eye, EyeOff, FileText } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { bankInstructionsViewFn, payoutInstructionDocumentUrlFn } from "@/lib/distributions.functions";

type Target = { onboardingId: string; lineId?: undefined } | { lineId: string; onboardingId?: undefined };
type View = Awaited<ReturnType<typeof bankInstructionsViewFn>>;
type Entry = View["current"][number];

const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString("en-US", { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" }) : "Not recorded");
const methodLabel = (m: string) => (m === "ach" ? "ACH" : m === "wire" ? "Wire" : m.replaceAll("_", " "));

/**
 * The full bank instructions saved for one investor, with every uploaded file, for the people
 * who confirm them. Last digits only until "Show full numbers" is pressed; that opening is logged.
 * Looking here never confirms details or records a payment.
 */
export function BankInstructionsPanel({ target, footer }: { target: Target; footer?: (onboardingId: string | null) => ReactNode }) {
  const load = useServerFn(bankInstructionsViewFn);
  const openDoc = useServerFn(payoutInstructionDocumentUrlFn);
  const [open, setOpen] = useState(false);
  const [full, setFull] = useState<View | null>(null);
  const [revealing, setRevealing] = useState(false);
  const [openingId, setOpeningId] = useState<string | null>(null);
  const key = target.lineId ?? target.onboardingId;
  const q = useQuery({
    queryKey: ["bank-instructions-view", key],
    queryFn: () => load({ data: { onboardingId: target.onboardingId ?? null, lineId: target.lineId ?? null, reveal: false } }),
    enabled: open,
    retry: 1,
  });
  const data = full ?? q.data ?? null;

  async function reveal() {
    setRevealing(true);
    try {
      setFull(await load({ data: { onboardingId: target.onboardingId ?? null, lineId: target.lineId ?? null, reveal: true } }));
    } catch (e) { toast.error((e as Error).message); } finally { setRevealing(false); }
  }
  async function viewDocument(id: string) {
    setOpeningId(id);
    try {
      const r = await openDoc({ data: { instructionId: id } });
      window.open(r.url, "_blank", "noopener,noreferrer");
    } catch (e) { toast.error((e as Error).message); } finally { setOpeningId(null); }
  }

  const row = (label: string, value: ReactNode) => (
    <div className="grid grid-cols-[9rem_minmax(0,1fr)] gap-2">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="min-w-0 break-words font-medium">{value}</dd>
    </div>
  );
  const number = (fullValue: string | null, masked: string | null) =>
    fullValue ? <span className="font-mono tracking-wide">{fullValue}</span> : masked ? <span className="font-mono">{masked}</span> : <span className="font-normal text-muted-foreground">Not given</span>;

  const card = (e: Entry) => (
    <li key={e.id} className="space-y-2 rounded-md border bg-background p-3">
      <div className="flex flex-wrap items-center gap-2">
        <Badge variant={e.statusLabel === "Confirmed" ? "default" : "secondary"}>{e.statusLabel}</Badge>
        <span className="font-medium">{methodLabel(e.method)}</span>
        {e.otherMethods.map((o) => <Badge key={o.method} variant="outline">Same account also saved for {methodLabel(o.method)}</Badge>)}
        {!e.attachedToFund && <span className="text-xs text-muted-foreground">Saved by the investor for all their funds</span>}
      </div>
      <dl className="space-y-1">
        {row("Account holder", e.beneficiaryName ?? <span className="font-normal text-muted-foreground">Not given</span>)}
        {row("Bank", e.bankName ?? <span className="font-normal text-muted-foreground">Not given</span>)}
        {row("Account number", number(e.accountNumber ?? e.custodianAccount, e.maskedAccount))}
        {row(`${methodLabel(e.method)} routing number`, number(e.routingNumber, e.swift ? null : e.maskedRouting))}
        {e.otherMethods.map((o) => <div key={`r-${o.method}`}>{row(`${methodLabel(o.method)} routing number`, o.maskedRouting ? <span className="font-mono">{o.maskedRouting}</span> : "Not given")}</div>)}
        {e.swift ? row("SWIFT", <span className="font-mono">{e.swift}</span>) : null}
        {row("Country and currency", `${e.country ?? "Not given"} · ${e.currency}`)}
        {row("Entered by", <>{e.enteredByName ?? e.enteredByEmail ?? "Not recorded"}{e.enteredByName && e.enteredByEmail ? <span className="font-normal text-muted-foreground"> ({e.enteredByEmail})</span> : null}<span className="block text-xs font-normal text-muted-foreground">{e.enteredAs} · {when(e.createdAt)}</span></>)}
        {e.confirmedAt ? row("Confirmed", when(e.confirmedAt)) : null}
        {e.waitingUntil ? row("Can be used after", when(e.waitingUntil)) : null}
        {row("Uploaded file", e.hasDocument
          ? <Button type="button" size="sm" variant="link" className="h-auto p-0" disabled={openingId === e.id} onClick={() => void viewDocument(e.id)}><FileText className="h-4 w-4" aria-hidden="true" />{openingId === e.id ? "Opening…" : (e.documentName ?? "Open file")}</Button>
          : <span className="font-normal text-muted-foreground">None uploaded</span>)}
      </dl>
    </li>
  );

  return (
    <>
      <Button type="button" size="sm" variant="outline" aria-expanded={open} onClick={() => { setOpen((v) => !v); if (open) setFull(null); }}>
        {open ? "Hide full instructions" : "View full instructions"}
      </Button>
      {open && (
        <div className="basis-full space-y-3 rounded-md border bg-muted/20 p-3 text-sm" data-private>
          {q.isLoading ? <p className="text-muted-foreground">Loading bank instructions…</p>
            : q.isError || !data ? <p role="alert">{(q.error as Error | null)?.message ?? "The bank instructions could not be loaded."} <button type="button" className="underline" onClick={() => void q.refetch()}>Try again</button></p>
            : (
              <>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="font-medium">Bank instructions on file{data.investorName ? ` for ${data.investorName}` : ""}</p>
                  {data.current.length + data.earlier.length > 0 && (
                    data.revealed
                      ? <Button type="button" size="sm" variant="ghost" onClick={() => setFull(null)}><EyeOff className="h-4 w-4" aria-hidden="true" />Hide full numbers</Button>
                      : <Button type="button" size="sm" disabled={revealing} onClick={() => void reveal()}><Eye className="h-4 w-4" aria-hidden="true" />{revealing ? "Opening…" : "Show full numbers"}</Button>
                  )}
                </div>
                <p className="text-xs text-muted-foreground">{data.revealed ? "Full numbers are showing. This opening was recorded with your name and the time." : "Only the last digits are showing. Opening the full numbers is recorded with your name and the time."}</p>
                {data.current.length === 0
                  ? <p className="text-muted-foreground">No bank instructions are in use for this investor yet.</p>
                  : <ul className="space-y-2">{data.current.map(card)}</ul>}
                {data.earlier.length > 0 && (
                  <details>
                    <summary className="cursor-pointer text-sm font-medium">Earlier versions ({data.earlier.length})</summary>
                    <ul className="mt-2 space-y-2">{data.earlier.map(card)}</ul>
                  </details>
                )}
                {footer ? footer(data.onboardingId) : null}
              </>
            )}
        </div>
      )}
    </>
  );
}
