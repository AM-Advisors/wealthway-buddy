import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { format } from "date-fns";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { executeDistributionPaymentFn } from "@/lib/distributions.functions";
import { formatPayoutDate } from "@/lib/distribution-payout-timing";
import { recordableDatePayments, type DatePaymentCandidate } from "@/lib/distribution-payment-recording";

const usd = (cents: number) => (cents / 100).toLocaleString("en-US", { style: "currency", currency: "USD" });

type PaymentRow = DatePaymentCandidate & { investor: string; shownName?: string | null };

/** Record wires people already sent at the bank. Nothing here initiates a transfer. */
export function DistributionDatePayments({ paymentDate, rows, onRecorded }: {
  paymentDate: string;
  rows: PaymentRow[];
  onRecorded: () => void;
}) {
  const execute = useServerFn(executeDistributionPaymentFn);
  const [open, setOpen] = useState(false);
  const [sentOn, setSentOn] = useState(format(new Date(), "yyyy-MM-dd"));
  const [references, setReferences] = useState<Record<string, string>>({});
  const eligible = recordableDatePayments(rows);
  const nameFor = (row: PaymentRow) => row.shownName ?? row.investor;

  const record = useMutation({
    mutationFn: async () => {
      if (!sentOn) throw new Error("Choose the date the wires were actually sent.");
      const missing = eligible.find((row) => (references[row.lineId] ?? "").trim().length < 3);
      if (missing) throw new Error(`Enter the bank reference for ${nameFor(missing)}.`);
      let completed = 0;
      for (const row of eligible) {
        try {
          await execute({ data: { lineId: row.lineId, externalReference: (references[row.lineId] ?? "").trim(), sentOn } });
          completed += 1;
        } catch (error) {
          const detail = error instanceof Error ? error.message : "That payment could not be recorded.";
          throw new Error(`${completed} payment${completed === 1 ? " was" : "s were"} recorded. ${nameFor(row)} was not recorded: ${detail}`);
        }
      }
      return { count: completed };
    },
    onSuccess: ({ count }) => {
      toast.success(`${count} payment${count === 1 ? "" : "s"} recorded as sent. Bank matching and posting still follow.`);
      setReferences({});
      setOpen(false);
      onRecorded();
    },
    onError: (error) => {
      toast.error(error.message);
      onRecorded();
    },
  });

  if (eligible.length === 0) return null;
  return (
    <>
      <Button type="button" size="sm" variant="outline" onClick={() => setOpen(true)}>Record payments as sent</Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>Record payments for {formatPayoutDate(paymentDate)}</DialogTitle>
            <DialogDescription>Use this only after you sent these wires at the bank. This records the transfers and does not send money. Bank matching and posting still follow.</DialogDescription>
          </DialogHeader>
          <div>
            <Label htmlFor={`sent-on-${paymentDate}`}>Date actually sent</Label>
            <Input id={`sent-on-${paymentDate}`} type="date" value={sentOn} onChange={(event) => setSentOn(event.target.value)} />
          </div>
          <div className="space-y-3">
            {eligible.map((row) => (
              <div key={row.lineId} className="grid gap-2 rounded-md border p-3 sm:grid-cols-[minmax(0,1fr)_minmax(12rem,1fr)] sm:items-end">
                <div className="min-w-0">
                  <p className="font-medium">{nameFor(row)}</p>
                  <p className="text-sm text-muted-foreground">{usd(row.netCents)}</p>
                </div>
                <div>
                  <Label htmlFor={`reference-${row.lineId}`}>Bank reference for {nameFor(row)}</Label>
                  <Input
                    id={`reference-${row.lineId}`}
                    value={references[row.lineId] ?? ""}
                    onChange={(event) => setReferences((current) => ({ ...current, [row.lineId]: event.target.value }))}
                    placeholder="Reference from your bank"
                    autoComplete="off"
                  />
                </div>
              </div>
            ))}
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
            <Button type="button" disabled={record.isPending} onClick={() => record.mutate()}>
              {record.isPending ? "Recording…" : `Record ${eligible.length} payment${eligible.length === 1 ? "" : "s"} as sent`}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
