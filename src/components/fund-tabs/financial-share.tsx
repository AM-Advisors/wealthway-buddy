import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  approveFinancialShareFn,
  listFinancialSharesFn,
  openFinancialShareFn,
  prepareFinancialShareFn,
  stopFinancialShareFn,
} from "@/lib/fund-shares.functions";
import {
  SHARE_AUDIENCE_LABELS,
  SHARE_STATUS_LABELS,
  shareRequestError,
  type ShareAudience,
  type ShareStatus,
} from "@/lib/fund-statements-model";
import { FinancialCopyView } from "./financial-copy-view";
import type { Period } from "./financial-tables";
import { fmtDate } from "./shared";

const AUDIENCES: { key: Exclude<ShareAudience, "outside">; help: string }[] = [
  { key: "manager", help: "Everyone on this fund's manager list." },
  { key: "auditor", help: "Auditors who already have the Banking & books permission." },
  {
    key: "investor",
    help: "Current investors in this fund. The ledger hides other investors' details.",
  },
];
const today = () => new Date().toISOString().slice(0, 10);
const Check = ({
  id,
  checked,
  onChange,
  label,
  help,
}: {
  id: string;
  checked: boolean;
  onChange: (v: boolean) => void;
  label: string;
  help?: string;
}) => (
  <label
    htmlFor={id}
    className="flex cursor-pointer items-start gap-3 rounded-md border p-3 text-base has-[:checked]:border-primary"
  >
    <input
      id={id}
      type="checkbox"
      className="mt-1 size-4 accent-primary"
      checked={checked}
      onChange={(e) => onChange(e.target.checked)}
    />
    <span>
      <span className="font-medium">{label}</span>
      {help ? <span className="block text-sm text-muted-foreground">{help}</span> : null}
    </span>
  </label>
);

/** Share button and window: choose what, the period and who; one approval sends it. */
export function ShareFinancialsButton({
  fundId,
  period,
  start = "statements",
}: {
  fundId: string;
  period: Period;
  start?: "statements" | "ledger";
}) {
  const qc = useQueryClient();
  const list = useServerFn(listFinancialSharesFn);
  const prepare = useServerFn(prepareFinancialShareFn);
  const rights = useQuery({
    queryKey: ["financial-shares", fundId],
    queryFn: () => list({ data: { fundId } }),
    retry: false,
  });
  const [open, setOpen] = useState(false);
  const [what, setWhat] = useState({
    statements: start === "statements",
    ledger: start === "ledger",
  });
  const [who, setWho] = useState<Record<string, boolean>>({});
  const [outside, setOutside] = useState(false);
  const [emails, setEmails] = useState("");
  const [note, setNote] = useState("");
  const [confirm, setConfirm] = useState(false);
  const audiences = AUDIENCES.filter((a) => who[a.key]).map((a) => a.key);
  const outsideEmails = outside
    ? emails
        .split(/[\s,;]+/)
        .map((e) => e.trim())
        .filter(Boolean)
    : [];
  const problem = shareRequestError({
    includeStatements: what.statements,
    includeLedger: what.ledger,
    start: period.start,
    end: period.end,
    audiences,
    outsideEmails,
    today: today(),
  });
  const canApprove = Boolean(rights.data?.canApprove);
  const m = useMutation({
    mutationFn: (approveNow: boolean) =>
      prepare({
        data: {
          fundId,
          start: period.start,
          end: period.end,
          includeStatements: what.statements,
          includeLedger: what.ledger,
          audiences,
          outsideEmails,
          note: note.trim() || null,
          approveNow,
        },
      }),
    onSuccess: (r) => {
      toast.success(
        r.status === "approved"
          ? `Shared. ${r.sent} ${r.sent === 1 ? "person was" : "people were"} emailed${r.notSent ? `; ${r.notSent} could not be emailed and can still open it after signing in` : ""}.`
          : "Sent for approval. Nothing goes out until it is approved.",
      );
      qc.invalidateQueries({ queryKey: ["financial-shares", fundId] });
      setOpen(false);
      setConfirm(false);
      setNote("");
      setEmails("");
      setOutside(false);
      setWho({});
    },
    onError: (e: Error) => toast.error(e.message),
  });
  if (!rights.data?.canPrepare) return null;
  return (
    <>
      <Button onClick={() => setOpen(true)}>Share</Button>
      <Dialog
        open={open}
        onOpenChange={(o) => {
          setOpen(o);
          if (!o) setConfirm(false);
        }}
      >
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
          <DialogHeader>
            <DialogTitle>Share financials</DialogTitle>
            <DialogDescription>
              A fixed copy for {fmtDate(period.start)} to {fmtDate(period.end)} is made now. Later
              bookkeeping changes never alter it.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <fieldset className="space-y-2">
              <legend className="text-sm font-medium">What to share</legend>
              <Check
                id="share-statements"
                checked={what.statements}
                onChange={(v) => setWhat({ ...what, statements: v })}
                label="Financial statements"
                help="Balance sheet, income statement and changes in capital."
              />
              <Check
                id="share-ledger"
                checked={what.ledger}
                onChange={(v) => setWhat({ ...what, ledger: v })}
                label="General ledger"
                help="Every account and entry for the period."
              />
            </fieldset>
            <fieldset className="space-y-2">
              <legend className="text-sm font-medium">Share with</legend>
              {AUDIENCES.map((a) => (
                <Check
                  key={a.key}
                  id={`share-${a.key}`}
                  checked={Boolean(who[a.key])}
                  onChange={(v) => setWho({ ...who, [a.key]: v })}
                  label={SHARE_AUDIENCE_LABELS[a.key]}
                  help={a.help}
                />
              ))}
              <Check
                id="share-outside"
                checked={outside}
                onChange={setOutside}
                label="Someone else"
                help="A lender or outside accountant. They get a private link that needs an emailed code and stops working after 30 days."
              />
              {outside ? (
                <div>
                  <Label htmlFor="share-emails">Email addresses</Label>
                  <Input
                    id="share-emails"
                    autoComplete="off"
                    value={emails}
                    onChange={(e) => setEmails(e.target.value)}
                    placeholder="name@example.com, second@example.com"
                  />
                </div>
              ) : null}
            </fieldset>
            <div>
              <Label htmlFor="share-note">Note to include (optional)</Label>
              <Textarea
                id="share-note"
                maxLength={1000}
                value={note}
                onChange={(e) => setNote(e.target.value)}
              />
            </div>
            {confirm ? (
              <p
                className="rounded-md border border-primary bg-accent/30 p-3 text-base"
                role="status"
              >
                You are approving this yourself. It will be emailed now to{" "}
                {[
                  ...audiences.map((a) => SHARE_AUDIENCE_LABELS[a].toLowerCase()),
                  ...(outsideEmails.length
                    ? [
                        `${outsideEmails.length} outside ${outsideEmails.length === 1 ? "address" : "addresses"}`,
                      ]
                    : []),
                ].join(", ")}
                .
              </p>
            ) : null}
          </div>
          <DialogFooter className="gap-2">
            {confirm ? (
              <>
                <Button variant="ghost" disabled={m.isPending} onClick={() => setConfirm(false)}>
                  Go back
                </Button>
                <Button disabled={m.isPending} onClick={() => m.mutate(true)}>
                  {m.isPending ? "Sharing…" : "Yes, approve and share"}
                </Button>
              </>
            ) : (
              <>
                {problem ? (
                  <p className="mr-auto text-sm text-muted-foreground">{problem}</p>
                ) : null}
                {canApprove ? (
                  <>
                    <Button
                      variant="outline"
                      disabled={Boolean(problem) || m.isPending}
                      onClick={() => m.mutate(false)}
                    >
                      Send for approval
                    </Button>
                    <Button
                      disabled={Boolean(problem) || m.isPending}
                      onClick={() => setConfirm(true)}
                    >
                      Approve and share
                    </Button>
                  </>
                ) : (
                  <Button
                    disabled={Boolean(problem) || m.isPending}
                    onClick={() => m.mutate(false)}
                  >
                    {m.isPending ? "Sending…" : "Send for approval"}
                  </Button>
                )}
              </>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

/** Every copy made on this fund: who approved it, who it went to, who opened it, and Stop sharing. */
export function SharedCopies({ fundId }: { fundId: string }) {
  const qc = useQueryClient();
  const list = useServerFn(listFinancialSharesFn);
  const approve = useServerFn(approveFinancialShareFn);
  const stop = useServerFn(stopFinancialShareFn);
  const [viewing, setViewing] = useState<string | null>(null);
  const q = useQuery({
    queryKey: ["financial-shares", fundId],
    queryFn: () => list({ data: { fundId } }),
    retry: false,
  });
  const done = () => qc.invalidateQueries({ queryKey: ["financial-shares", fundId] });
  const am = useMutation({
    mutationFn: (shareId: string) => approve({ data: { shareId } }),
    onSuccess: (r) => {
      toast.success(
        `Approved and shared. ${r.sent} emailed${r.notSent ? `, ${r.notSent} not emailed` : ""}.`,
      );
      done();
    },
    onError: (e: Error) => toast.error(e.message),
  });
  const sm = useMutation({
    mutationFn: (shareId: string) => stop({ data: { shareId } }),
    onSuccess: () => {
      toast.success("Sharing stopped. The copy is kept in this list.");
      done();
    },
    onError: (e: Error) => toast.error(e.message),
  });
  if (q.isPending || q.error || !q.data || q.data.shares.length === 0) return null;
  const d = q.data;
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-lg">Shared copies</CardTitle>
        <CardDescription>
          Fixed copies of the statements and ledger. Copies are never deleted; stopping one keeps it
          here.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <ul className="divide-y rounded-md border">
          {d.shares.map((s) => (
            <li key={s.id} className="space-y-2 p-3">
              <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3">
                <div className="min-w-0">
                  <p className="text-base font-medium">{s.what}</p>
                  <p className="text-sm text-muted-foreground">
                    {fmtDate(s.start)} to {fmtDate(s.end)} · prepared {fmtDate(s.preparedAt)}
                    {s.preparedBy ? ` by ${s.preparedBy}` : ""}
                  </p>
                  {s.approvedAt ? (
                    <p className="text-sm text-muted-foreground">
                      Approved {fmtDate(s.approvedAt)}
                      {s.approvedBy ? ` by ${s.approvedBy}` : ""}
                      {s.selfApproved ? " (approved their own)" : ""}
                    </p>
                  ) : null}
                </div>
                <Badge
                  variant={s.status === "approved" ? "default" : "secondary"}
                  className="shrink-0"
                >
                  {SHARE_STATUS_LABELS[s.status as ShareStatus] ?? s.status}
                </Badge>
              </div>
              {s.status === "pending" ? (
                <p className="text-sm">
                  Will go to:{" "}
                  {[
                    ...s.audiences.map((a) => SHARE_AUDIENCE_LABELS[a as ShareAudience]),
                    ...(s.outsideCount
                      ? [
                          `${s.outsideCount} outside ${s.outsideCount === 1 ? "address" : "addresses"}`,
                        ]
                      : []),
                  ].join(", ")}
                </p>
              ) : s.recipients.length ? (
                <ul className="flex flex-wrap gap-2 text-sm">
                  {s.recipients.map((r) => (
                    <li key={r.audience} className="rounded-md bg-muted px-2 py-1">
                      {SHARE_AUDIENCE_LABELS[r.audience]}: {r.total} · {r.notified} emailed ·{" "}
                      {r.opened} opened
                    </li>
                  ))}
                </ul>
              ) : s.status !== "cancelled" && d.canPrepare ? (
                <p className="text-sm text-muted-foreground">
                  No one matched the chosen groups when this was approved.
                </p>
              ) : null}
              {s.outside.length ? (
                <p className="break-words text-sm text-muted-foreground">
                  Outside:{" "}
                  {s.outside
                    .map((o) => `${o.email}${o.off ? " (off)" : o.opened ? " (opened)" : ""}`)
                    .join(", ")}
                </p>
              ) : null}
              {s.note ? <p className="text-sm text-muted-foreground">Note: {s.note}</p> : null}
              <div className="flex flex-wrap gap-2">
                <Button size="sm" variant="outline" onClick={() => setViewing(s.id)}>
                  Open copy
                </Button>
                {s.status === "pending" && d.canApprove ? (
                  <Button
                    size="sm"
                    disabled={am.isPending}
                    onClick={() => {
                      if (
                        window.confirm(
                          s.preparedByMe
                            ? "You prepared this copy. Approve it yourself and share it now?"
                            : "Approve this copy and share it now?",
                        )
                      )
                        am.mutate(s.id);
                    }}
                  >
                    Approve and share
                  </Button>
                ) : null}
                {(s.status === "pending" || s.status === "approved") && d.canPrepare ? (
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={sm.isPending}
                    onClick={() => {
                      if (
                        window.confirm(
                          s.status === "pending"
                            ? "Cancel this copy before it is shared?"
                            : "Stop sharing this copy? People it was shared with will no longer be able to open it.",
                        )
                      )
                        sm.mutate(s.id);
                    }}
                  >
                    {s.status === "pending" ? "Cancel" : "Stop sharing"}
                  </Button>
                ) : null}
              </div>
            </li>
          ))}
        </ul>
      </CardContent>
      <CopyDialog shareId={viewing} onClose={() => setViewing(null)} />
    </Card>
  );
}

/** Opens one copy for a signed-in person; the server decides what they may read. */
export function CopyDialog({ shareId, onClose }: { shareId: string | null; onClose: () => void }) {
  const load = useServerFn(openFinancialShareFn);
  const q = useQuery({
    queryKey: ["financial-share", shareId],
    queryFn: () => load({ data: { shareId: shareId! } }),
    enabled: Boolean(shareId),
    retry: false,
  });
  return (
    <Dialog
      open={Boolean(shareId)}
      onOpenChange={(o) => {
        if (!o) onClose();
      }}
    >
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-4xl">
        <DialogHeader>
          <DialogTitle>{q.data?.what ?? "Shared copy"}</DialogTitle>
          <DialogDescription>
            {q.data ? `${fmtDate(q.data.start)} to ${fmtDate(q.data.end)}` : "Loading the copy…"}
          </DialogDescription>
        </DialogHeader>
        {q.error ? (
          <p role="alert" className="text-base text-destructive">
            {(q.error as Error).message}
          </p>
        ) : null}
        {q.data ? (
          <FinancialCopyView
            snapshot={q.data.snapshot}
            fullLedger={q.data.fullLedger}
            status={
              q.data.approvedAt
                ? `Approved on ${fmtDate(q.data.approvedAt)}`
                : "Draft, waiting for approval"
            }
          />
        ) : null}
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Close
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
