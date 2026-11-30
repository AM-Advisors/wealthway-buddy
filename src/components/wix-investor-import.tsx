import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { importWixInvestor, previewWixInvestorImport, readWixSignedDate } from "@/lib/wix-investor-import.functions";
import { invalidateFund } from "@/lib/fund-query-keys";

type Plan = Awaited<ReturnType<typeof previewWixInvestorImport>>;
type Outcome = { wixId: string; ok: boolean; message: string };
const fmt = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", month: "short", day: "numeric", year: "numeric" });
const usd = (c: number) => (c / 100).toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 2 });

export function WixInvestorImport({ wixFundId, offeringId }: { wixFundId: string; offeringId: string }) {
  const preview = useServerFn(previewWixInvestorImport);
  const run = useServerFn(importWixInvestor);
  const readDate = useServerFn(readWixSignedDate);
  const [dates, setDates] = useState<Record<string, string | null | "reading">>({});
  const qc = useQueryClient();
  const [plan, setPlan] = useState<Plan | null>(null);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(0);
  const [outcomes, setOutcomes] = useState<Outcome[]>([]);
  const [finished, setFinished] = useState(false);
  const load = async () => {
    setBusy(true);
    try {
      const p = await preview({ data: { wixFundId, offeringId } });
      setPlan(p); setOutcomes([]); setFinished(false); setProgress(0); setOpen(true); setDates({});
      void (async () => {
        for (const r of p.rows.filter((x) => x.signedDocs && !x.issue)) {
          setDates((d) => ({ ...d, [r.wixId]: "reading" }));
          let v: string | null = null;
          try { v = (await readDate({ data: { wixFundId, offeringId, wixId: r.wixId } })).signedDate; } catch { v = null; }
          setDates((d) => ({ ...d, [r.wixId]: v }));
        }
      })();
    }
    catch (e) { toast.error((e as Error).message); }
    finally { setBusy(false); }
  };
  const importAll = async (mode: "import" | "copies" | "receipts" = "import") => {
    if (!plan || plan.offeringId !== offeringId) return;
    const ready = mode === "copies" ? plan.rows.filter((r) => r.imported && r.signedDocs && !r.signedCopied) : mode === "receipts" ? plan.rows.filter((r) => r.imported && r.receivedCents > 0 && !r.issue) : plan.rows.filter((r) => !r.imported && !r.issue);
    setBusy(true); setProgress(0); setOutcomes([]);
    const results: Outcome[] = [];
    try {
      for (const row of ready) {
        try {
          const result = await run({ data: { wixFundId, offeringId, wixId: row.wixId, mode } });
          results.push({ wixId: row.wixId, message: `${result.alreadyImported ? "Already imported" : "Imported"}${result.receivedAmountCents === null ? "" : `. Received ${usd(result.receivedAmountCents)}${result.receivedAppliedCents ? `, added ${usd(result.receivedAppliedCents)}` : ", no additional receipt"}`}${result.docError ? `. ${result.docError}` : result.docsAttached ? (result.signedDate ? `, signed agreement attached, signed ${fmt(result.signedDate)}` : ", signed agreement attached, signed date needed") : result.docsMissing ? ", no signed agreement in source" : ""}`, ok: !result.docError } as Outcome);
        } catch (e) { results.push({ wixId: row.wixId, ok: false, message: (e as Error).message }); }
        setProgress(results.length); setOutcomes([...results]);
      }
      setFinished(true);
      await Promise.all([qc.invalidateQueries({ queryKey: ["wix-fund-staging"] }), invalidateFund(qc, offeringId)]);
    } finally { setBusy(false); }
  };
  const [names, setNames] = useState<Record<string, { first: string; last: string }>>({});
  const importNamed = async (wixId: string, contactName: { first: string; last: string }) => {
    setBusy(true);
    try {
      await run({ data: { wixFundId, offeringId, wixId, contactName } });
      toast.success(`Imported with contact ${contactName.first} ${contactName.last}`);
      setOutcomes((o) => [...o.filter((x) => x.wixId !== wixId), { wixId, ok: true, message: `Imported with contact ${contactName.first} ${contactName.last}` }]);
      setPlan((p) => p && { ...p, rows: p.rows.map((r) => r.wixId === wixId ? { ...r, imported: true, issue: null, needsContactName: false } : r) });
      await Promise.all([qc.invalidateQueries({ queryKey: ["wix-fund-staging"] }), invalidateFund(qc, offeringId)]);
    } catch (e) { toast.error((e as Error).message); }
    finally { setBusy(false); }
  };
  const count = plan?.rows.filter((r) => !r.imported && !r.issue).length ?? 0;
  const copyCount = plan?.rows.filter((r) => r.imported && r.signedDocs && !r.signedCopied).length ?? 0;
  const receiptCount = plan?.rows.filter((r) => r.imported && r.receivedCents > 0 && !r.issue).length ?? 0;
  return <div className="border-t pt-3">
    <Button size="sm" disabled={busy} onClick={() => void load()}>Import investors</Button>
    <Dialog open={open} onOpenChange={(value) => { if (!busy) setOpen(value); }}>
      <DialogContent className="max-h-[85vh] max-w-[min(96vw,80rem)] overflow-y-auto">
        <DialogHeader><DialogTitle>Import investors into {plan?.fundName}</DialogTitle></DialogHeader>
        <p className="text-sm text-muted-foreground">Names, primary and secondary emails, phone numbers, addresses and commitments will be saved. Exact existing investors are reused. Tax IDs are excluded. No invitations are sent.</p>
        <p className="text-sm text-muted-foreground">Received amounts will be recorded as historical receipts. Existing receipts count toward the source total, not on top of it. Fully paid investments show Funded; paperwork, signatures and admission requirements still apply. No money is moved.</p>
        <p className="text-sm text-muted-foreground">Signed agreements are copied to previously signed documents. Copies without a readable signature date are flagged for review.</p>
        <div className="overflow-x-auto">
          <Table>
            <TableHeader><TableRow><TableHead>Investor</TableHead><TableHead>Email</TableHead><TableHead>Phone</TableHead><TableHead>Address</TableHead><TableHead>Committed</TableHead><TableHead>Received in source</TableHead><TableHead>Signed agreement</TableHead><TableHead>Signed date</TableHead><TableHead>Status</TableHead></TableRow></TableHeader>
            <TableBody>{plan?.rows.map((r) => {
              const outcome = outcomes.find((o) => o.wixId === r.wixId);
              return <TableRow key={r.wixId}>
                <TableCell className="whitespace-nowrap font-medium"><div>{r.name}</div>
                  {r.needsContactName && !r.imported ? (() => { const n = names[r.wixId] ?? r.suggestedContact ?? { first: "", last: "" }; const set = (k: "first" | "last", v: string) => setNames((m) => ({ ...m, [r.wixId]: { ...n, [k]: v } }));
                    return <div className="mt-2 space-y-1 font-normal">
                      <div className="text-sm text-muted-foreground">Contact person for this entity</div>
                      <div className="flex gap-1"><input aria-label="Contact first name" className="h-8 w-28 rounded border px-2 text-sm" placeholder="First name" value={n.first} onChange={(e) => set("first", e.target.value)} />
                        <input aria-label="Contact last name" className="h-8 w-28 rounded border px-2 text-sm" placeholder="Last name" value={n.last} onChange={(e) => set("last", e.target.value)} /></div>
                      <Button size="sm" variant="outline" disabled={busy || !n.first.trim() || !n.last.trim()} onClick={() => void importNamed(r.wixId, { first: n.first.trim(), last: n.last.trim() })}>Confirm name and import</Button>
                    </div>; })() : null}
                </TableCell><TableCell className="whitespace-nowrap"><div>{r.email || "Not provided"}</div>{r.secondaryEmail ? <div className="text-sm text-muted-foreground">Also: {r.secondaryEmail}</div> : null}</TableCell>
                <TableCell className="whitespace-nowrap">{r.phone || "Not provided"}</TableCell><TableCell className="min-w-40">{r.address || "Not provided"}</TableCell>
                <TableCell className="whitespace-nowrap">{usd(r.committedCents)}</TableCell><TableCell className="whitespace-nowrap">{usd(r.receivedCents)}</TableCell>
                <TableCell className="min-w-48 max-w-72">
                  {r.signedFileNames.map((fileName, index) => <div key={`${index}-${fileName}`} className="break-words [overflow-wrap:anywhere] font-medium">{fileName}</div>)}
                  <div className="text-sm text-muted-foreground">{!r.signedDocs ? "No signed file in source" : r.signedCopied ? "Copied" : "Will be copied"}</div>
                </TableCell>
                <TableCell className={r.signedDocs && dates[r.wixId] === null ? "whitespace-nowrap text-amber-700" : "whitespace-nowrap"}>{!r.signedDocs ? "None" : r.copiedSignedOn ? fmt(r.copiedSignedOn) : dates[r.wixId] === "reading" || !(r.wixId in dates) ? "Reading…" : dates[r.wixId] ? fmt(dates[r.wixId] as string) : "Not found, staff will add"}</TableCell>
                <TableCell className={outcome && !outcome.ok || r.issue ? "text-destructive" : "text-muted-foreground"}>{outcome?.message || (r.imported ? (r.signedDocs && !r.signedCopied ? "Already imported, signed agreement not copied yet" : "Already imported") : r.issue || "Ready to import")}</TableCell>
              </TableRow>;
            })}</TableBody>
          </Table>
        </div>
        {finished ? <p role="status" className="text-sm">{outcomes.filter((r) => r.ok).length} imported or already present. {outcomes.filter((r) => !r.ok).length} need review. Signed agreements still missing: {plan?.rows.filter((r) => !r.signedDocs).length ?? 0}.</p> : <p role="status" className="text-sm">{busy ? `Working on ${progress}…` : `${count} investors ready to import. ${copyCount} already imported investors still need their signed agreement copied.`}</p>}
        <div className="flex flex-wrap justify-end gap-2">
          <Button variant="outline" disabled={busy} onClick={() => setOpen(false)}>{finished ? "Close" : "Cancel"}</Button>
          {!finished && receiptCount > 0 && <Button variant="outline" disabled={busy} onClick={() => void importAll("receipts")}>{busy ? "Working…" : `Sync received amounts for ${receiptCount} investors`}</Button>}
          {!finished && copyCount > 0 && <Button variant={count ? "outline" : "default"} disabled={busy} onClick={() => void importAll("copies")}>{busy ? "Copying…" : `Copy signed agreements for ${copyCount} investor${copyCount === 1 ? "" : "s"}`}</Button>}
          {!finished && <Button disabled={busy || count === 0} onClick={() => void importAll()}>{busy ? "Importing…" : `Import ${count} investors`}</Button>}
        </div>
      </DialogContent>
    </Dialog>
  </div>;
}