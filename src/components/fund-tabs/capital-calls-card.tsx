import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import {
  cancelCapitalCallFn,
  capitalCallBoardFn,
  capitalCallDetailForStaffFn,
  capitalCallLetterForStaffFn,
  capitalCallLettersFn,
  prepareCapitalCallFn,
  previewCapitalCallFn,
  publishCapitalCallFn,
  requestCapitalCallFn,
  reviewCapitalCallFn,
  sendCapitalCallNoticesFn,
  editPublishedCallDetailsFn,
} from "@/lib/capital-calls.functions";
import { downloadCapitalCallLettersZip, openCapitalCallLetter } from "@/components/capital-call-letter-document";
import { fmtDate, toCents, toPct, usdc as usd } from "./shared";

type Basis = "percentage_of_commitment" | "fund_total" | "fixed_amount_per_investor" | "exact_per_investor";
type FeeMethod = "fixed" | "percentage" | "pro_rata" | "custom";
type FeeDraft = { id: number; label: string; method: FeeMethod; value: string; custom: Record<string, string> };

const STATUS_LABEL: Record<string, string> = {
  draft: "Draft",
  requested: "Waiting for fund manager approval",
  in_review: "Reviewed, ready to publish",
  published: "Sent to investors",
  superseded: "Replaced by a correction",
  cancelled: "Cancelled",
};

const errText = (e: unknown) => (e instanceof Error ? e.message.replace(/^Forbidden: /, "") : "Something went wrong.");

/** Capital calls for one fund: prepare, preview, send for review, publish and track payments. Authority stays server-side. */
export function CapitalCallsCard({ fundId, staff = false }: { fundId: string; staff?: boolean }) {
  const qc = useQueryClient();
  const board = useServerFn(capitalCallBoardFn);
  const callsQ = useQuery({ queryKey: ["capital-calls", fundId], queryFn: () => board({ data: { offeringId: fundId } }) });
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<any | null>(null);
  const cancelCall = useServerFn(cancelCapitalCallFn);
  const remove = useMutation({
    mutationFn: (callId: string) => cancelCall({ data: { callId, reason: "Removed before approval" } }),
    onSuccess: () => { toast.success("Capital call removed. It stays in the fund's history."); refresh(); },
    onError: (e) => toast.error(errText(e)),
  });

  const refresh = () => qc.invalidateQueries({ queryKey: ["capital-calls", fundId] });
  const request = useServerFn(requestCapitalCallFn);
  const review = useServerFn(reviewCapitalCallFn);
  const publish = useServerFn(publishCapitalCallFn);
  const act = useMutation({
    mutationFn: async ({ kind, callId }: { kind: "request" | "review" | "publish"; callId: string }) => {
      const fn = kind === "request" ? request : kind === "review" ? review : publish;
      return fn({ data: { callId } });
    },
    onSuccess: (data, v) => {
      if (v.kind === "request" && "notification" in data) {
        if (data.notification.sent) toast.success("Review requested. The fund manager has been emailed.");
        else toast.warning("Review request saved, but no email was sent. Check the manager's email or retry the review email.");
      } else toast.success(v.kind === "review" ? "Approved. It's ready to open to investors." : "Opened to investors. They can now see it.");
      refresh();
      qc.invalidateQueries({ queryKey: ["capital-call-detail", v.callId] });
    },
    onError: (e) => toast.error(errText(e)),
  });

  const allCalls = (callsQ.data ?? []) as any[];
  const [showRemoved, setShowRemoved] = useState(false);
  const removedCount = allCalls.filter((c) => c.status === "cancelled").length;
  // Removed calls stay on record but are hidden from the list unless asked for.
  const calls = showRemoved ? allCalls : allCalls.filter((c) => c.status !== "cancelled");

  return (
    <Card id="capital-calls">
      <CardHeader className="grid grid-cols-[minmax(0,1fr)_auto] gap-3 space-y-0">
        <div className="min-w-0">
          <CardTitle className="text-base">Capital calls</CardTitle>
          <CardDescription>
            Ask investors for money against their commitments. Harmonious or the fund manager can prepare, approve and open a call to investors. One approval is required, and an authorized preparer may approve their own work. No money moves on its own.
          </CardDescription>
        </div>
        {!open && !editing && <Button size="sm" className="shrink-0" onClick={() => setOpen(true)}>New capital call</Button>}
      </CardHeader>
      <CardContent className="space-y-4">
        {open && <NewCallForm fundId={fundId} onDone={() => { setOpen(false); refresh(); }} onCancel={() => setOpen(false)} />}
        {editing && <NewCallForm key={editing.id} fundId={fundId} initial={editing} onDone={() => { setEditing(null); refresh(); }} onCancel={() => setEditing(null)} />}
        {callsQ.isLoading ? (
          <p className="text-sm text-muted-foreground">Loading capital calls…</p>
        ) : callsQ.isError ? (
          <p className="text-sm text-destructive">{errText(callsQ.error)}</p>
        ) : calls.length === 0 ? (
          <p className="text-sm text-muted-foreground">No capital calls yet.</p>
        ) : null}
        {removedCount > 0 && !callsQ.isLoading && (
          <button type="button" className="text-sm text-muted-foreground underline" onClick={() => setShowRemoved((v) => !v)}>
            {showRemoved ? "Hide removed calls" : `Show ${removedCount} removed call${removedCount === 1 ? "" : "s"}`}
          </button>
        )}
        {callsQ.isLoading || callsQ.isError || calls.length === 0 ? null : (
          <div className="divide-y rounded-md border">
            {calls.map((c) => {
              const busy = (act.isPending && act.variables?.callId === c.id) || (remove.isPending && remove.variables === c.id);
              const removable = c.status === "draft" || c.status === "requested";
              return (
                <div key={c.id} className="grid grid-cols-[minmax(0,1fr)_auto] gap-3 p-3 text-sm sm:flex sm:items-center sm:justify-between">
                  <div className="min-w-0">
                    <p className="truncate font-medium">{c.title || `Capital call ${c.callNumber}`}{c.version > 1 ? ` (version ${c.version})` : ""}</p>
                    <p className="text-xs text-muted-foreground">
                      {c.investors} investor{c.investors === 1 ? "" : "s"}{c.notTakingPart ? ` (${c.notTakingPart} not taking part)` : ""} · {usd(c.calledCents)} called{c.feeCents ? ` + ${usd(c.feeCents)} fees` : ""} · {usd(c.receivedCents)} received · due {fmtDate(c.dueDate)}
                    </p>
                    {c.purpose && <p className="text-xs text-muted-foreground">{c.purpose}</p>}
                  </div>
                  <div className="flex shrink-0 flex-wrap items-center justify-end gap-2">
                    <Badge variant="outline">{STATUS_LABEL[c.status] ?? c.status}</Badge>
                    <OpenCallDialog
                      call={c}
                      staff={staff}
                      publishing={act.isPending && act.variables?.kind === "publish" && act.variables.callId === c.id}
                      onPublish={() => act.mutate({ kind: "publish", callId: c.id })}
                    />
                    {removable && (
                      <Button size="sm" variant="outline" disabled={busy || !!editing} onClick={() => { setOpen(false); setEditing(c); }}>Edit</Button>
                    )}
                    {removable && (
                      <Button size="sm" variant="outline" disabled={busy} onClick={() => { if (confirm("Remove this capital call? It hasn't been approved or sent, so investors never saw it. It stays in the fund's history.")) remove.mutate(c.id); }}>Remove</Button>
                    )}
                    {c.status === "draft" && (
                      <Button size="sm" disabled={busy} onClick={() => act.mutate({ kind: "request", callId: c.id })}>Send for review</Button>
                    )}
                    {c.status === "requested" && (staff || c.canApprove) && (
                      <Button size="sm" variant="outline" disabled={busy} onClick={() => act.mutate({ kind: "request", callId: c.id })}>Retry review email</Button>
                    )}
                    {c.canApprove && c.status === "requested" && (
                      <Button size="sm" disabled={busy} onClick={() => act.mutate({ kind: "review", callId: c.id })}>Approve</Button>
                    )}
                    {c.status === "published" && (staff || c.canApprove) && <EditOpenCallButton call={c} />}
                    {staff && (c.status === "published" || c.status === "closed") && (
                      <StaffLettersButton callId={c.id} callNumber={c.callNumber} />
                    )}
                    {c.canApprove && c.status === "in_review" && (
                      <Button size="sm" disabled={busy} onClick={() => { if (confirm("Publish this capital call? Investors will see their amount, due date and the fund's wire instructions.")) act.mutate({ kind: "publish", callId: c.id }); }}>Publish to investors</Button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

function initialAmount(c: any): string {
  if (!c) return "";
  if (c.basis === "percentage_of_commitment" && c.percentageMicro != null) return String(Number(c.percentageMicro) / 1_000_000);
  if (c.basis === "fund_total" && c.requestedTotalCents != null) return (Number(c.requestedTotalCents) / 100).toFixed(2);
  if (c.basis === "fixed_amount_per_investor" && c.fixedAmountCents != null) return (Number(c.fixedAmountCents) / 100).toFixed(2);
  return "";
}

function NewCallForm({ fundId, onDone, onCancel, initial }: { fundId: string; onDone: () => void; onCancel: () => void; initial?: any }) {
  const [basis, setBasis] = useState<Basis>((initial?.basis as Basis) ?? "percentage_of_commitment");
  const [amount, setAmount] = useState(initialAmount(initial));
  const [allocation, setAllocation] = useState<"commitment_pro_rata" | "remaining_commitment_pro_rata">(initial?.allocationBasis ?? "commitment_pro_rata");
  const [excluded, setExcluded] = useState<string[]>([]);
  const [exact, setExact] = useState<Record<string, string>>({});
  const [fees, setFees] = useState<FeeDraft[]>([]);
  const [title, setTitle] = useState(initial?.title ?? "");
  const [purpose, setPurpose] = useState(initial?.purpose ?? "");
  const [noticeDate, setNoticeDate] = useState(initial?.noticeDate ?? new Date().toISOString().slice(0, 10));
  const [dueDate, setDueDate] = useState(initial?.dueDate ?? "");

  const preview = useServerFn(previewCapitalCallFn);
  const prepare = useServerFn(prepareCapitalCallFn);

  const pct = basis === "percentage_of_commitment" ? toPct(amount) : null;
  const cents = basis !== "percentage_of_commitment" ? toCents(amount) : null;
  const exactAmounts =
    basis === "exact_per_investor"
      ? Object.fromEntries(Object.entries(exact).map(([k, v]) => [k, toCents(v) ?? 0]).filter(([k]) => !excluded.includes(k as string)))
      : null;
  const feePayload = fees.map((f) => ({
    label: f.label.trim() || "Fee",
    method: f.method,
    fixedCents: f.method === "fixed" ? toCents(f.value) : null,
    percentageBps: f.method === "percentage" ? (toPct(f.value) != null ? Math.round(toPct(f.value)! * 100) : null) : null,
    totalCents: f.method === "pro_rata" ? toCents(f.value) : null,
    customCents: f.method === "custom" ? Object.fromEntries(Object.entries(f.custom).map(([k, v]) => [k, toCents(v) ?? 0])) : null,
  }));
  const payload = {
    offeringId: fundId,
    callType: "whole_fund" as const,
    basis,
    percentageBps: pct != null ? Math.round(pct * 100) : null,
    percentageMicro: pct != null ? Math.round(pct * 1_000_000) : null,
    totalAmountCents: basis === "fund_total" ? cents : null,
    allocationBasis: basis === "fund_total" ? allocation : null,
    fixedAmountCents: basis === "fixed_amount_per_investor" ? cents : null,
    exactAmounts,
    excluded: excluded.length ? excluded : null,
    fees: feePayload.length ? feePayload : null,
    noticeDate: noticeDate || null,
    dueDate: dueDate || null,
    title: title.trim() || null,
    purpose: purpose.trim() || null,
  };

  const previewQ = useQuery({
    queryKey: ["capital-call-preview", payload],
    queryFn: () => preview({ data: payload }),
  });
  const p = previewQ.data;

  const save = useMutation({
    mutationFn: () =>
      prepare({
        data: { ...payload, replacesCallId: initial?.id ?? null, confirmedAggregateCents: basis === "fixed_amount_per_investor" ? p?.totalCalledCents ?? null : null },
      }),
    onSuccess: () => {
      toast.success(initial ? "Changes saved as a new draft. Send it for review when it looks right." : "Capital call saved as a draft. Send it for review when it looks right.");
      onDone();
    },
    onError: (e) => toast.error(errText(e)),
  });

  const hasAmount = basis === "exact_per_investor" ? Object.values(exact).some((v) => v.trim()) : !!amount.trim();
  const amountLabel = basis === "percentage_of_commitment" ? "Percent of each commitment" : basis === "fund_total" ? "Total amount for the fund ($)" : "Amount per investor ($)";
  const canSave = !!p && p.problems.length === 0 && p.lines.length > 0 && !!dueDate && !save.isPending;
  const lineByKey = new Map((p?.lines ?? []).map((l) => [l.key, l]));
  const customFees = fees.filter((f) => f.method === "custom");
  const updateFee = (id: number, patch: Partial<FeeDraft>) => setFees((list) => list.map((f) => (f.id === id ? { ...f, ...patch } : f)));

  return (
    <div className="space-y-4 rounded-md border bg-muted/30 p-4">
      {initial && (
        <p className="text-sm">
          Editing {initial.title || `Capital call ${initial.callNumber}`}. Saving makes a new draft and removes the old one. Please check fees and any investors left out, then send it for review again.
        </p>
      )}
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="cc-title">Name (optional)</Label>
          <Input id="cc-title" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Capital call 1" />
        </div>
        <div className="space-y-1.5">
          <Label>How to split the amount</Label>
          <Select value={basis} onValueChange={(v) => { setBasis(v as Basis); setAmount(""); }}>
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="percentage_of_commitment">A percent of each investor's commitment</SelectItem>
              <SelectItem value="fund_total">A fund total, split by commitment</SelectItem>
              <SelectItem value="fixed_amount_per_investor">The same amount from each investor</SelectItem>
              <SelectItem value="exact_per_investor">An exact amount for each investor</SelectItem>
            </SelectContent>
          </Select>
        </div>
        {basis !== "exact_per_investor" && (
          <div className="space-y-1.5">
            <Label htmlFor="cc-amount">{amountLabel}</Label>
            <Input id="cc-amount" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />
          </div>
        )}
        {basis === "fund_total" && (
          <div className="space-y-1.5">
            <Label>Split by</Label>
            <Select value={allocation} onValueChange={(v) => setAllocation(v as typeof allocation)}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="commitment_pro_rata">Each investor's full commitment</SelectItem>
                <SelectItem value="remaining_commitment_pro_rata">What each investor still owes</SelectItem>
              </SelectContent>
            </Select>
          </div>
        )}
        <div className="space-y-1.5">
          <Label htmlFor="cc-notice">Notice date</Label>
          <Input id="cc-notice" type="date" value={noticeDate} onChange={(e) => setNoticeDate(e.target.value)} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="cc-due">Due date</Label>
          <Input id="cc-due" type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} />
        </div>
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="cc-purpose">Reason for the call</Label>
        <Textarea id="cc-purpose" value={purpose} onChange={(e) => setPurpose(e.target.value)} placeholder="For example: follow-on investment in the portfolio company" />
      </div>

      <div className="space-y-2">
        <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2">
          <p className="min-w-0 text-sm font-medium">Fees (optional)</p>
          <Button type="button" size="sm" variant="outline" className="shrink-0"
            onClick={() => setFees((l) => [...l, { id: Date.now(), label: "", method: "fixed", value: "", custom: {} }])}>
            Add a fee
          </Button>
        </div>
        <p className="text-xs text-muted-foreground">Fees are added on top of each investor's capital amount.</p>
        {fees.map((f) => (
          <div key={f.id} className="grid gap-2 rounded-md border bg-background p-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_10rem_auto] sm:items-end">
            <div className="space-y-1">
              <Label htmlFor={`fee-name-${f.id}`}>Fee name</Label>
              <Input id={`fee-name-${f.id}`} value={f.label} placeholder="Management fee" onChange={(e) => updateFee(f.id, { label: e.target.value })} />
            </div>
            <div className="space-y-1">
              <Label>How it's worked out</Label>
              <Select value={f.method} onValueChange={(v) => updateFee(f.id, { method: v as FeeMethod, value: "" })}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="fixed">Fixed: same amount per investor</SelectItem>
                  <SelectItem value="percentage">Percentage of each investor's capital</SelectItem>
                  <SelectItem value="pro_rata">Pro rata: one total split by commitment</SelectItem>
                  <SelectItem value="custom">Custom: type each investor's fee</SelectItem>
                </SelectContent>
              </Select>
            </div>
            {f.method !== "custom" ? (
              <div className="space-y-1">
                <Label htmlFor={`fee-val-${f.id}`}>{f.method === "percentage" ? "Percent" : f.method === "pro_rata" ? "Total fee ($)" : "Per investor ($)"}</Label>
                <Input id={`fee-val-${f.id}`} inputMode="decimal" value={f.value} onChange={(e) => updateFee(f.id, { value: e.target.value })} />
              </div>
            ) : (
              <p className="text-xs text-muted-foreground sm:pb-2">Enter amounts in the table below.</p>
            )}
            <Button type="button" size="sm" variant="ghost" onClick={() => setFees((l) => l.filter((x) => x.id !== f.id))}>Remove</Button>
          </div>
        ))}
      </div>

      <div className="space-y-2">
        <p className="text-sm font-medium">Each investor's amount</p>
        <p className="text-xs text-muted-foreground">Untick "Taking part" for anyone who isn't joining this call. They owe nothing on it, and the call records that they were left out.</p>
        {previewQ.isLoading ? (
          <p className="text-sm text-muted-foreground">Working out amounts…</p>
        ) : previewQ.isError ? (
          <p className="text-sm text-destructive">{errText(previewQ.error)}</p>
        ) : p && p.investors.length === 0 ? (
          <p className="text-sm text-muted-foreground">This fund has no accepted investors with a commitment yet.</p>
        ) : p ? (
          <div className="overflow-x-auto rounded-md border bg-background">
            <table className="w-full text-sm">
              <thead className="text-left text-xs text-muted-foreground">
                <tr className="border-b">
                  <th className="px-3 py-2">Taking part</th>
                  <th className="px-3 py-2">Investor</th>
                  <th className="px-3 py-2 text-right">Capital</th>
                  {customFees.map((f) => <th key={f.id} className="px-3 py-2 text-right">{f.label || "Fee"}</th>)}
                  <th className="px-3 py-2 text-right">Fees</th>
                  <th className="px-3 py-2 text-right">Total due</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {p.investors.map((i) => {
                  const out = excluded.includes(i.key);
                  const line = lineByKey.get(i.key);
                  return (
                    <tr key={i.key} className={out ? "text-muted-foreground" : ""}>
                      <td className="px-3 py-2">
                        <Checkbox aria-label={`${i.name} taking part`} checked={!out}
                          onCheckedChange={(v) => setExcluded((c) => (v ? c.filter((k) => k !== i.key) : [...c, i.key]))} />
                      </td>
                      <td className="px-3 py-2">
                        <span className="block max-w-56 truncate">{i.name}</span>
                        <span className="text-xs text-muted-foreground">Still owes {usd(i.unfundedCents)}</span>
                      </td>
                      <td className="px-3 py-2 text-right">
                        {basis === "exact_per_investor" && !out ? (
                          <Input aria-label={`${i.name} amount`} inputMode="decimal" className="ml-auto w-32 text-right" placeholder="0.00"
                            value={exact[i.key] ?? ""} onChange={(e) => setExact((m) => ({ ...m, [i.key]: e.target.value }))} />
                        ) : out ? "Not taking part" : hasAmount ? usd(line?.calledCents ?? 0) : "-"}
                      </td>
                      {customFees.map((f) => (
                        <td key={f.id} className="px-3 py-2 text-right">
                          {out ? "-" : (
                            <Input aria-label={`${i.name} ${f.label || "fee"}`} inputMode="decimal" className="ml-auto w-28 text-right" placeholder="0.00"
                              value={f.custom[i.key] ?? ""} onChange={(e) => updateFee(f.id, { custom: { ...f.custom, [i.key]: e.target.value } })} />
                          )}
                        </td>
                      ))}
                      <td className="px-3 py-2 text-right">{out || !line ? "-" : usd(line.feeCents)}</td>
                      <td className="px-3 py-2 text-right font-medium">{out || !line ? "-" : usd(line.totalDueCents)}</td>
                    </tr>
                  );
                })}
                <tr className="font-semibold">
                  <td className="px-3 py-2" />
                  <td className="px-3 py-2">Total</td>
                  <td className="px-3 py-2 text-right">{usd(p.totalCalledCents)}</td>
                  {customFees.map((f) => <td key={f.id} />)}
                  <td className="px-3 py-2 text-right">{usd(p.totalFeesCents)}</td>
                  <td className="px-3 py-2 text-right">{usd(p.totalDueCents)}</td>
                </tr>
              </tbody>
            </table>
          </div>
        ) : null}
        {p && p.problems.length > 0 && hasAmount && <p className="text-sm text-amber-700">{p.problems[0]}</p>}
      </div>

      <div className="flex flex-wrap justify-end gap-2">
        <Button variant="outline" onClick={onCancel}>Cancel</Button>
        <Button disabled={!canSave} onClick={() => save.mutate()}>{save.isPending ? "Saving…" : initial ? "Save changes" : "Save draft"}</Button>
      </div>
      {!dueDate && <p className="text-right text-xs text-muted-foreground">Add a due date to save.</p>}
      <p className="text-right text-xs text-muted-foreground">After saving, use Send for review to send it for approval.</p>
    </div>
  );
}

/** Harmonious staff: downloads a ZIP of every included investor's letter; the server returns only letters with released wire instructions. */
function StaffLettersButton({ callId, callNumber }: { callId: string; callNumber: number }) {
  const lettersFn = useServerFn(capitalCallLettersFn);
  const dl = useMutation({
    mutationFn: async () => {
      const r = await lettersFn({ data: { callId } });
      const fund = String(r.letters[0]?.fund?.name ?? "Fund");
      const count = r.letters.length ? await downloadCapitalCallLettersZip(r.letters, callNumber, fund) : 0;
      return { count, skipped: r.skipped as string[] };
    },
    onSuccess: ({ count, skipped }) => {
      if (count) toast.success(`Downloaded ${count} letter${count === 1 ? "" : "s"}.`);
      if (skipped.length) toast.warning(`${skipped.length} investor${skipped.length === 1 ? "" : "s"} skipped: wire instructions aren't released for them or nothing is owed.`);
    },
    onError: (e) => toast.error(errText(e)),
  });
  return (
    <Button size="sm" variant="outline" disabled={dl.isPending} onClick={() => dl.mutate()}>
      {dl.isPending ? "Preparing letters…" : "Download letters"}
    </Button>
  );
}

/** Opens one capital call: its details, staff PDF letters and the confirmed investor-publication action. */
function EditOpenCallButton({ call }: { call: any }) {
  const [open, setOpen] = useState(false);
  const [dueDate, setDueDate] = useState(String(call.dueDate ?? "").slice(0, 10));
  const [noticeDate, setNoticeDate] = useState(String(call.noticeDate ?? "").slice(0, 10));
  const [title, setTitle] = useState(call.title ?? "");
  const [purpose, setPurpose] = useState(call.purpose ?? "");
  const qc = useQueryClient();
  const editFn = useServerFn(editPublishedCallDetailsFn);
  const m = useMutation({
    mutationFn: () => editFn({ data: { callId: call.id, dueDate, noticeDate: noticeDate || null, title: title.trim() || null, purpose: purpose.trim() || null } }),
    onSuccess: () => { toast.success("Capital call updated."); setOpen(false); qc.invalidateQueries(); },
    onError: (e) => toast.error(errText(e)),
  });
  return (
    <>
      <Button size="sm" variant="outline" onClick={() => setOpen(true)}>Edit</Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Edit capital call</DialogTitle>
            <DialogDescription>Change the dates, title or purpose. Amounts and investors stay as sent. The change is saved in the call's history.</DialogDescription>
          </DialogHeader>
          <div className="grid gap-3">
            <div className="grid gap-1"><Label htmlFor="ec-title">Title</Label><Input id="ec-title" value={title} onChange={(e) => setTitle(e.target.value)} /></div>
            <div className="grid grid-cols-2 gap-3">
              <div className="grid gap-1"><Label htmlFor="ec-notice">Notice date</Label><Input id="ec-notice" type="date" value={noticeDate} onChange={(e) => setNoticeDate(e.target.value)} /></div>
              <div className="grid gap-1"><Label htmlFor="ec-due">Due date</Label><Input id="ec-due" type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} /></div>
            </div>
            <div className="grid gap-1"><Label htmlFor="ec-purpose">Purpose</Label><Textarea id="ec-purpose" value={purpose} onChange={(e) => setPurpose(e.target.value)} /></div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
            <Button disabled={!dueDate || m.isPending} onClick={() => m.mutate()}>{m.isPending ? "Saving…" : "Save changes"}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

function SendNoticeButton({ callId }: { callId: string }) {
  const sendFn = useServerFn(sendCapitalCallNoticesFn);
  const m = useMutation({
    mutationFn: () => sendFn({ data: { callId } }),
    onSuccess: (r: any) => {
      const attention = Number(r?.failed ?? 0) + Number(r?.skipped ?? 0) + Number(r?.suppressed ?? 0);
      const managerAttention = Number(r?.managersFailed ?? 0) + Number(r?.managersSuppressed ?? 0);
      const message = `Notice emails accepted for ${r?.sent ?? 0} investor${r?.sent === 1 ? "" : "s"}. Fund manager notices accepted: ${r?.managersSent ?? 0}.${attention ? ` ${attention} investor notice${attention === 1 ? " needs" : "s need"} attention.` : ""}${managerAttention ? ` ${managerAttention} manager notice${managerAttention === 1 ? " needs" : "s need"} attention.` : ""}`;
      if (attention || managerAttention || !r?.sent || !r?.managersSent) toast.warning(message);
      else toast.success(message);
    },
    onError: (e) => toast.error(errText(e)),
  });
  return (
    <Button variant="outline" disabled={m.isPending} onClick={() => { if (confirm("Email each investor in this call their notice with the PDF attached? Fund managers are copied.")) m.mutate(); }}>
      {m.isPending ? "Sending…" : "Send notice email"}
    </Button>
  );
}

function OpenCallDialog({ call, staff, publishing, onPublish }: { call: any; staff: boolean; publishing: boolean; onPublish: () => void }) {
  const [open, setOpen] = useState(false);
  const detailFn = useServerFn(capitalCallDetailForStaffFn);
  const q = useQuery({
    queryKey: ["capital-call-detail", call.id],
    queryFn: () => detailFn({ data: { callId: call.id } }),
    enabled: open,
    retry: false,
  });
  const currentStatus = String(q.data?.status ?? call.status);
  const showLetters = staff && ["published", "closed"].includes(currentStatus);

  return (
    <>
      <Button size="sm" variant="outline" onClick={() => setOpen(true)}>Open</Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[90vh] max-w-4xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>
              {call.title || `Capital call ${call.callNumber}`}{call.version > 1 ? ` (version ${call.version})` : ""}
            </DialogTitle>
            <DialogDescription>
              {STATUS_LABEL[currentStatus] ?? currentStatus} · {call.investors} investor{call.investors === 1 ? "" : "s"} taking part · {usd(call.calledCents)} called
            </DialogDescription>
          </DialogHeader>
          {q.isLoading ? (
            <p className="text-sm text-muted-foreground">Loading this capital call…</p>
          ) : q.isError ? (
            <p className="text-sm text-destructive">{errText(q.error)}</p>
          ) : q.data ? (
            <CallDetail detail={q.data} showLetters={showLetters} />
          ) : null}
          {currentStatus === "requested" && call.canApprove ? (
            <p className="text-sm text-muted-foreground">Approve the call first. Then you can open it to investors here.</p>
          ) : null}
          <DialogFooter className="gap-2 sm:justify-between">
            <div>
              {showLetters ? <StaffLettersButton callId={call.id} callNumber={call.callNumber} /> : null}
            </div>
            {["published", "closed"].includes(currentStatus) && (staff || call.canApprove) ? <SendNoticeButton callId={call.id} /> : null}
            <div className="flex flex-wrap justify-end gap-2">
              {currentStatus === "in_review" && call.canApprove ? (
                <Button
                  disabled={publishing}
                  onClick={() => {
                    if (confirm("Open this capital call to investors? They will see their amount, due date and the fund's released wire instructions. This does not move money.")) onPublish();
                  }}
                >
                  {publishing ? "Opening…" : "Open to investors"}
                </Button>
              ) : null}
              <Button variant="outline" onClick={() => setOpen(false)}>Close</Button>
            </div>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

/** Harmonious only: the server returns this letter only for a published call with released wire instructions. */
function OpenLetterButton({ lineId, investorName }: { lineId: string; investorName: string }) {
  const letterFn = useServerFn(capitalCallLetterForStaffFn);
  const openLetter = useMutation({
    mutationFn: async () => {
      const detail = await letterFn({ data: { lineId } });
      const opened = await openCapitalCallLetter(detail);
      if (!opened) throw new Error("Your browser blocked the new tab. Allow pop-ups for this site and try again.");
    },
    onSuccess: () => toast.success("Letter opened in a new tab."),
    onError: (e) => toast.error(errText(e)),
  });
  return (
    <Button
      size="sm"
      variant="outline"
      aria-label={`Open ${investorName}'s capital call letter as a PDF`}
      disabled={openLetter.isPending}
      onClick={() => openLetter.mutate()}
    >
      {openLetter.isPending ? "Opening…" : "Open PDF"}
    </Button>
  );
}

function CallDetail({ detail, showLetters }: { detail: any; showLetters: boolean }) {
  const t = detail.totals ?? {};
  const lines = (detail.lines ?? []) as any[];
  return (
    <div className="space-y-4">
      <div className="grid gap-3 rounded-md border bg-muted/30 p-3 text-sm sm:grid-cols-2 lg:grid-cols-4">
        <Fact label="Fund" value={String(detail.fundName ?? "-")} />
        <Fact label="Notice date" value={fmtDate(detail.noticeDate)} />
        <Fact label="Due date" value={fmtDate(detail.dueDate)} />
        <Fact label="How the amount was split" value={basisText(detail)} />
        {detail.purpose ? <div className="sm:col-span-2 lg:col-span-4"><Fact label="Reason for the call" value={String(detail.purpose)} /></div> : null}
      </div>

      <div className="overflow-x-auto rounded-md border">
        <table className="w-full text-sm">
          <thead className="text-left text-xs text-muted-foreground">
            <tr className="border-b">
              <th className="px-3 py-2">Investor</th>
              <th className="px-3 py-2">Taking part</th>
              <th className="px-3 py-2 text-right">Capital</th>
              <th className="px-3 py-2 text-right">Fees</th>
              <th className="px-3 py-2 text-right">Total due</th>
              <th className="px-3 py-2 text-right">Received</th>
              <th className="px-3 py-2 text-right">Remaining</th>
              {showLetters ? <th className="px-3 py-2 text-right">Letter</th> : null}
            </tr>
          </thead>
          <tbody className="divide-y">
            {lines.map((l) => (
              <tr key={l.id} className={l.participating ? "" : "text-muted-foreground"}>
                <td className="px-3 py-2">
                  <span className="block max-w-56 truncate">{l.name}</span>
                  {(l.fees ?? []).length > 1 ? (
                    <span className="text-xs text-muted-foreground">{(l.fees as any[]).map((f) => `${f.label} ${usd(f.cents)}`).join(" · ")}</span>
                  ) : null}
                </td>
                <td className="px-3 py-2">{l.participating ? "Yes" : "Not taking part"}</td>
                <td className="px-3 py-2 text-right">{l.participating ? usd(l.calledCents) : "-"}</td>
                <td className="px-3 py-2 text-right">{l.participating ? usd(l.feeCents) : "-"}</td>
                <td className="px-3 py-2 text-right font-medium">{l.participating ? usd(l.totalDueCents) : "-"}</td>
                <td className="px-3 py-2 text-right">{l.participating ? usd(l.receivedCents) : "-"}</td>
                <td className="px-3 py-2 text-right">{l.participating ? usd(l.remainingCents) : "-"}</td>
                {showLetters ? (
                  <td className="px-3 py-2 text-right">
                    {l.participating && Number(l.totalDueCents) > 0 ? <OpenLetterButton lineId={l.id} investorName={l.name} /> : "-"}
                  </td>
                ) : null}
              </tr>
            ))}
            <tr className="font-semibold">
              <td className="px-3 py-2">Total</td>
              <td className="px-3 py-2">{t.investors ?? 0} taking part{t.notTakingPart ? `, ${t.notTakingPart} not` : ""}</td>
              <td className="px-3 py-2 text-right">{usd(t.calledCents)}</td>
              <td className="px-3 py-2 text-right">{usd(t.feeCents)}</td>
              <td className="px-3 py-2 text-right">{usd(t.totalDueCents)}</td>
              <td className="px-3 py-2 text-right">{usd(t.receivedCents)}</td>
              <td className="px-3 py-2 text-right">{usd(t.remainingCents)}</td>
              {showLetters ? <td className="px-3 py-2" /> : null}
            </tr>
          </tbody>
        </table>
      </div>
      <p className="text-xs text-muted-foreground">
        These figures come from the saved call. Opening it to investors is a separate confirmed step and never moves money.
      </p>
    </div>
  );
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="font-medium">{value}</p>
    </div>
  );
}

function basisText(d: any): string {
  if (d.basis === "percentage_of_commitment" && d.percentageMicro != null) return `${Number(d.percentageMicro) / 1_000_000}% of each commitment`;
  if (d.basis === "fund_total" && d.requestedTotalCents != null) {
    return `Fund total ${usd(Number(d.requestedTotalCents))}, split by ${d.allocationBasis === "remaining_commitment_pro_rata" ? "what each investor still owes" : "each investor's full commitment"}`;
  }
  if (d.basis === "fixed_amount_per_investor" && d.fixedAmountCents != null) return `${usd(Number(d.fixedAmountCents))} from each investor`;
  if (d.basis === "exact_per_investor") return "An exact amount for each investor";
  return "Not set";
}
