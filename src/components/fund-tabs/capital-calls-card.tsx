import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import {
  capitalCallBoardFn,
  prepareCapitalCallFn,
  previewCapitalCallFn,
  publishCapitalCallFn,
  requestCapitalCallFn,
  reviewCapitalCallFn,
} from "@/lib/capital-calls.functions";
import { fmtDate, toCents, toPct, usd } from "./shared";

type Basis = "percentage_of_commitment" | "fund_total" | "fixed_amount_per_investor";

const STATUS_LABEL: Record<string, string> = {
  draft: "Draft",
  requested: "Waiting for Harmonious review",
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

  const refresh = () => qc.invalidateQueries({ queryKey: ["capital-calls", fundId] });
  const request = useServerFn(requestCapitalCallFn);
  const review = useServerFn(reviewCapitalCallFn);
  const publish = useServerFn(publishCapitalCallFn);
  const act = useMutation({
    mutationFn: async ({ kind, callId }: { kind: "request" | "review" | "publish"; callId: string }) => {
      const fn = kind === "request" ? request : kind === "review" ? review : publish;
      return fn({ data: { callId } });
    },
    onSuccess: (_d, v) => {
      toast.success(v.kind === "request" ? "Sent to Harmonious for review." : v.kind === "review" ? "Approved. It's ready to publish." : "Published. Investors can now see it.");
      refresh();
    },
    onError: (e) => toast.error(errText(e)),
  });

  const calls = (callsQ.data ?? []) as any[];

  return (
    <Card>
      <CardHeader className="grid grid-cols-[minmax(0,1fr)_auto] gap-3 space-y-0">
        <div className="min-w-0">
          <CardTitle className="text-base">Capital calls</CardTitle>
          <CardDescription>
            Ask investors for money against their commitments. Fund managers and Harmonious can prepare a call. Harmonious reviews and publishes it, and the person who prepared it can't approve it. No money moves on its own.
          </CardDescription>
        </div>
        {!open && <Button size="sm" className="shrink-0" onClick={() => setOpen(true)}>New capital call</Button>}
      </CardHeader>
      <CardContent className="space-y-4">
        {open && <NewCallForm fundId={fundId} onDone={() => { setOpen(false); refresh(); }} onCancel={() => setOpen(false)} />}
        {callsQ.isLoading ? (
          <p className="text-sm text-muted-foreground">Loading capital calls…</p>
        ) : callsQ.isError ? (
          <p className="text-sm text-destructive">{errText(callsQ.error)}</p>
        ) : calls.length === 0 ? (
          <p className="text-sm text-muted-foreground">No capital calls yet.</p>
        ) : (
          <div className="divide-y rounded-md border">
            {calls.map((c) => {
              const busy = act.isPending && act.variables?.callId === c.id;
              return (
                <div key={c.id} className="grid grid-cols-[minmax(0,1fr)_auto] gap-3 p-3 text-sm sm:flex sm:items-center sm:justify-between">
                  <div className="min-w-0">
                    <p className="truncate font-medium">{c.title || `Capital call ${c.callNumber}`}{c.version > 1 ? ` (version ${c.version})` : ""}</p>
                    <p className="text-xs text-muted-foreground">
                      {c.investors} investor{c.investors === 1 ? "" : "s"} · {usd(c.calledCents)} called · {usd(c.receivedCents)} received · due {fmtDate(c.dueDate)}
                    </p>
                    {c.purpose && <p className="text-xs text-muted-foreground">{c.purpose}</p>}
                  </div>
                  <div className="flex shrink-0 flex-wrap items-center justify-end gap-2">
                    <Badge variant="outline">{STATUS_LABEL[c.status] ?? c.status}</Badge>
                    {c.status === "draft" && (
                      <Button size="sm" disabled={busy} onClick={() => act.mutate({ kind: "request", callId: c.id })}>Send for review</Button>
                    )}
                    {staff && c.status === "requested" && (
                      <Button size="sm" disabled={busy} onClick={() => act.mutate({ kind: "review", callId: c.id })}>Approve</Button>
                    )}
                    {staff && c.status === "in_review" && (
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

function NewCallForm({ fundId, onDone, onCancel }: { fundId: string; onDone: () => void; onCancel: () => void }) {
  const [basis, setBasis] = useState<Basis>("percentage_of_commitment");
  const [amount, setAmount] = useState("");
  const [allocation, setAllocation] = useState<"commitment_pro_rata" | "remaining_commitment_pro_rata">("commitment_pro_rata");
  const [everyone, setEveryone] = useState(true);
  const [chosen, setChosen] = useState<string[]>([]);
  const [title, setTitle] = useState("");
  const [purpose, setPurpose] = useState("");
  const [noticeDate, setNoticeDate] = useState(new Date().toISOString().slice(0, 10));
  const [dueDate, setDueDate] = useState("");

  const preview = useServerFn(previewCapitalCallFn);
  const prepare = useServerFn(prepareCapitalCallFn);

  const pct = basis === "percentage_of_commitment" ? toPct(amount) : null;
  const cents = basis !== "percentage_of_commitment" ? toCents(amount) : null;
  const payload = {
    offeringId: fundId,
    callType: (everyone ? "whole_fund" : "investor_specific") as "whole_fund" | "investor_specific",
    basis,
    percentageBps: pct != null ? Math.round(pct * 100) : null,
    totalAmountCents: basis === "fund_total" ? cents : null,
    allocationBasis: basis === "fund_total" ? allocation : null,
    fixedAmountCents: basis === "fixed_amount_per_investor" ? cents : null,
    includeOnly: everyone ? null : chosen,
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
        data: { ...payload, confirmedAggregateCents: basis === "fixed_amount_per_investor" ? p?.totalCalledCents ?? null : null },
      }),
    onSuccess: () => { toast.success("Capital call saved as a draft. Send it for review when it looks right."); onDone(); },
    onError: (e) => toast.error(errText(e)),
  });

  const amountLabel = basis === "percentage_of_commitment" ? "Percent of each commitment" : basis === "fund_total" ? "Total amount for the fund ($)" : "Amount per investor ($)";
  const canSave = !!p && p.problems.length === 0 && p.lines.length > 0 && !!dueDate && !save.isPending;

  return (
    <div className="space-y-4 rounded-md border bg-muted/30 p-4">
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
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="cc-amount">{amountLabel}</Label>
          <Input id="cc-amount" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />
        </div>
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
        <Label>Who it's for</Label>
        <div className="flex flex-wrap gap-2">
          <Button type="button" size="sm" variant={everyone ? "default" : "outline"} onClick={() => setEveryone(true)}>All investors</Button>
          <Button type="button" size="sm" variant={!everyone ? "default" : "outline"} onClick={() => setEveryone(false)}>Chosen investors</Button>
        </div>
        {!everyone && (
          <div className="grid gap-2 sm:grid-cols-2">
            {(p?.investors ?? []).map((i) => (
              <label key={i.key} className="flex items-center gap-2 text-sm">
                <Checkbox
                  checked={chosen.includes(i.key)}
                  onCheckedChange={(v) => setChosen((c) => (v ? [...c, i.key] : c.filter((k) => k !== i.key)))}
                />
                <span className="min-w-0 truncate">{i.name}</span>
                <span className="shrink-0 text-xs text-muted-foreground">{usd(i.commitmentCents)}</span>
              </label>
            ))}
          </div>
        )}
      </div>

      <div className="space-y-2">
        <p className="text-sm font-medium">Each investor's amount</p>
        {previewQ.isLoading ? (
          <p className="text-sm text-muted-foreground">Working out amounts…</p>
        ) : previewQ.isError ? (
          <p className="text-sm text-destructive">{errText(previewQ.error)}</p>
        ) : p && p.problems.length > 0 && amount.trim() ? (
          <p className="text-sm text-amber-700">{p.problems[0]}</p>
        ) : p && p.lines.length > 0 && amount.trim() ? (
          <div className="divide-y rounded-md border bg-background text-sm">
            {p.lines.map((l) => (
              <div key={l.key} className="grid grid-cols-[minmax(0,1fr)_auto] gap-3 px-3 py-2">
                <span className="truncate">{l.name}</span>
                <span className="font-medium">{usd(l.calledCents)}</span>
              </div>
            ))}
            <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-3 px-3 py-2 font-semibold">
              <span>Total</span><span>{usd(p.totalCalledCents)}</span>
            </div>
          </div>
        ) : p && p.investors.length === 0 ? (
          <p className="text-sm text-muted-foreground">This fund has no accepted investors with a commitment yet.</p>
        ) : (
          <p className="text-sm text-muted-foreground">Enter an amount to see each investor's share.</p>
        )}
      </div>

      <div className="flex flex-wrap justify-end gap-2">
        <Button variant="outline" onClick={onCancel}>Cancel</Button>
        <Button disabled={!canSave} onClick={() => save.mutate()}>{save.isPending ? "Saving…" : "Save draft"}</Button>
      </div>
      {!dueDate && <p className="text-right text-xs text-muted-foreground">Add a due date to save.</p>}
    </div>
  );
}
