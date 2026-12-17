import { useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { format } from "date-fns";
import { X } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { setDistributionPayoutTimingFn } from "@/lib/distributions-inkind.functions";
import {
  PAYOUT_TIMINGS,
  PAYOUT_TIMING_HELP,
  PAYOUT_TIMING_LABELS,
  isPayoutTiming,
  normalizePayoutDates,
  payoutGroups,
  payoutTimingError,
  payoutTimingSummary,
  type PayoutLine,
  type PayoutTiming,
} from "@/lib/distribution-payout-timing";

export type PayoutTimingValue = { timing: PayoutTiming | null; dates: string[]; note: string };

const usd = (c: number) =>
  (c / 100).toLocaleString("en-US", { style: "currency", currency: "USD" });
const toDate = (iso: string) => {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y ?? 1970, (m ?? 1) - 1, d ?? 1);
};
const nice = (iso: string) => format(toDate(iso), "MMM d, yyyy");

/** The three choices, with a calendar for set dates and a note for other. Changes nothing until saved. */
export function PayoutTimingFields({
  value,
  onChange,
  idPrefix,
}: {
  value: PayoutTimingValue;
  onChange: (v: PayoutTimingValue) => void;
  idPrefix: string;
}) {
  return (
    <fieldset className="space-y-3">
      <legend className="text-sm font-medium">When should payments go out?</legend>
      <div className="space-y-2">
        {PAYOUT_TIMINGS.map((t) => (
          <label
            key={t}
            htmlFor={`${idPrefix}-${t}`}
            className="flex cursor-pointer items-start gap-3 rounded-md border p-3 text-sm has-[:checked]:border-primary has-[:checked]:bg-accent/30"
          >
            <input
              id={`${idPrefix}-${t}`}
              type="radio"
              name={`${idPrefix}-timing`}
              className="mt-1 h-4 w-4 accent-primary"
              checked={value.timing === t}
              onChange={() => onChange({ ...value, timing: t })}
            />
            <span>
              <span className="font-medium">{PAYOUT_TIMING_LABELS[t]}</span>
              <span className="block text-muted-foreground">{PAYOUT_TIMING_HELP[t]}</span>
            </span>
          </label>
        ))}
      </div>
      {value.timing === "set_dates" && (
        <div className="space-y-2">
          <p className="text-sm">Tap each payment date. Tap a date again to remove it.</p>
          <Calendar
            mode="multiple"
            selected={value.dates.map(toDate)}
            onSelect={(ds) =>
              onChange({
                ...value,
                dates: normalizePayoutDates((ds ?? []).map((d) => format(d, "yyyy-MM-dd"))),
              })
            }
            className="pointer-events-auto rounded-md border p-3"
          />
          {value.dates.length === 0 ? (
            <p className="text-sm text-muted-foreground">No dates picked yet.</p>
          ) : (
            <ul className="flex flex-wrap gap-2" aria-label="Chosen payment dates">
              {value.dates.map((d) => (
                <li key={d}>
                  <Badge variant="secondary" className="gap-1 text-sm">
                    {nice(d)}
                    <button
                      type="button"
                      aria-label={`Remove ${nice(d)}`}
                      className="rounded-sm p-0.5 hover:bg-background"
                      onClick={() =>
                        onChange({ ...value, dates: value.dates.filter((x) => x !== d) })
                      }
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </Badge>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      {value.timing === "other" && (
        <div>
          <Label htmlFor={`${idPrefix}-note`}>Instruction for the payments team</Label>
          <Textarea
            id={`${idPrefix}-note`}
            maxLength={500}
            value={value.note}
            onChange={(e) => onChange({ ...value, note: e.target.value })}
            placeholder="Hold until the escrow release is confirmed"
          />
          <p className="text-xs text-muted-foreground">Investors do not see this note.</p>
        </div>
      )}
      <p className="text-xs text-muted-foreground">
        This sets the plan only. Nothing is sent automatically; each payment is still made at the
        bank and recorded here.
      </p>
    </fieldset>
  );
}

export const timingValueError = (v: PayoutTimingValue) =>
  payoutTimingError({ timing: v.timing, dates: v.dates, note: v.note });

type Batch = {
  id: string;
  status: string;
  payoutTiming: string | null;
  payoutDates: string[];
  payoutTimingNote: string | null;
  paymentDate: string | null;
};

/** The fund's timing choice on a distribution, with what is ready, waiting and paid. */
export function PayoutTimingCard({
  batch,
  lines,
  names,
  approved,
  canEdit,
  onSaved,
}: {
  batch: Batch;
  lines: PayoutLine[];
  names: Record<string, string>;
  approved: boolean;
  canEdit: boolean;
  onSaved: () => void;
}) {
  const save = useServerFn(setDistributionPayoutTimingFn);
  const start = (): PayoutTimingValue => ({
    timing: isPayoutTiming(batch.payoutTiming) ? batch.payoutTiming : null,
    dates: batch.payoutDates,
    note: batch.payoutTimingNote ?? "",
  });
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState<PayoutTimingValue>(start);
  const [busy, setBusy] = useState(false);
  const groups = payoutGroups({
    timing: batch.payoutTiming,
    dates: batch.payoutDates,
    today: format(new Date(), "yyyy-MM-dd"),
    approved,
    lines,
  });
  const problem = timingValueError(value);

  async function submit() {
    if (problem || !value.timing) return;
    setBusy(true);
    try {
      await save({
        data: { batchId: batch.id, timing: value.timing, dates: value.dates, note: value.note },
      });
      toast.success("Payment timing saved.");
      setEditing(false);
      onSaved();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section
      aria-labelledby={`payout-timing-${batch.id}`}
      className="space-y-3 rounded-md border p-3"
    >
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3">
        <div className="min-w-0">
          <h3 id={`payout-timing-${batch.id}`} className="text-sm font-semibold">
            Payment timing
          </h3>
          <p className="text-sm">
            {batch.payoutTiming && isPayoutTiming(batch.payoutTiming) ? (
              <span className="font-medium">
                {PAYOUT_TIMING_LABELS[batch.payoutTiming]}
                {batch.payoutTiming === "as_ready" ? "" : ": "}
              </span>
            ) : null}
            {batch.payoutTiming === "as_ready"
              ? null
              : payoutTimingSummary({
                  timing: batch.payoutTiming,
                  dates: batch.payoutDates,
                  note: batch.payoutTimingNote,
                  plannedDate: batch.paymentDate,
                })}
          </p>
        </div>
        {canEdit && !editing && (
          <Button
            size="sm"
            variant="outline"
            className="shrink-0"
            onClick={() => {
              setValue(start());
              setEditing(true);
            }}
          >
            {batch.payoutTiming ? "Change timing" : "Choose timing"}
          </Button>
        )}
      </div>
      {editing && (
        <div className="space-y-3 border-t pt-3">
          <PayoutTimingFields value={value} onChange={setValue} idPrefix={`timing-${batch.id}`} />
          {value.timing && problem ? (
            <p className="text-sm text-destructive" role="alert">
              {problem}
            </p>
          ) : null}
          <div className="flex flex-wrap gap-2">
            <Button size="sm" onClick={submit} disabled={busy || Boolean(problem)}>
              {busy ? "Saving…" : "Save timing"}
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setEditing(false)} disabled={busy}>
              Cancel
            </Button>
          </div>
        </div>
      )}
      {groups.length > 0 && (
        <ul className="space-y-2 text-sm">
          {groups.map((g) => (
            <li key={g.key} className="rounded-md bg-muted/40 p-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-medium">{g.label}</span>
                <Badge variant="outline">
                  {g.lineIds.length} {g.lineIds.length === 1 ? "investor" : "investors"}
                </Badge>
                {g.totalCents > 0 && (
                  <span className="text-muted-foreground">{usd(g.totalCents)}</span>
                )}
              </div>
              {g.lineIds.length > 0 && (
                <p className="text-muted-foreground">
                  {g.lineIds.map((id) => names[id] ?? "Investor").join(", ")}
                </p>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
