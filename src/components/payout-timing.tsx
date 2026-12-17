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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  setDistributionPayoutTimingFn,
  setInvestorPayoutDateFn,
} from "@/lib/distributions-inkind.functions";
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

export type PayoutTimingValue = {
  timing: PayoutTiming | null;
  dates: string[];
  note: string;
  /** Investors may pick which set date they are paid on. */
  investorsChoose: boolean;
};

const usd = (c: number) =>
  (c / 100).toLocaleString("en-US", { style: "currency", currency: "USD" });
const toDate = (iso: string) => {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y ?? 1970, (m ?? 1) - 1, d ?? 1);
};
const nice = (iso: string) => format(toDate(iso), "MMM d, yyyy");
const todayIso = () => format(new Date(), "yyyy-MM-dd");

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
          <label
            htmlFor={`${idPrefix}-investors-choose`}
            className="flex cursor-pointer items-start gap-3 rounded-md border p-3 text-sm"
          >
            <input
              id={`${idPrefix}-investors-choose`}
              type="checkbox"
              className="mt-1 h-4 w-4 accent-primary"
              checked={value.investorsChoose}
              onChange={(e) => onChange({ ...value, investorsChoose: e.target.checked })}
            />
            <span>
              <span className="font-medium">Let investors choose their date</span>
              <span className="block text-muted-foreground">
                Each investor picks one of these dates. Anyone who does not pick is paid on the next
                date they are ready for.
              </span>
            </span>
          </label>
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
  investorsChooseDate: boolean;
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
    investorsChoose: batch.investorsChooseDate,
  });
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState<PayoutTimingValue>(start);
  const [busy, setBusy] = useState(false);
  const groups = payoutGroups({
    timing: batch.payoutTiming,
    dates: batch.payoutDates,
    today: todayIso(),
    approved,
    lines,
  });
  const problem = timingValueError(value);
  const setDates = batch.payoutTiming === "set_dates";

  async function submit() {
    if (problem || !value.timing) return;
    setBusy(true);
    try {
      await save({
        data: {
          batchId: batch.id,
          timing: value.timing,
          dates: value.dates,
          note: value.note,
          investorsChoose: value.investorsChoose,
        },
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
          {setDates && (
            <p className="text-sm text-muted-foreground">
              {batch.investorsChooseDate
                ? "Investors can choose their date once the distribution is approved."
                : "The fund sets each investor's date."}
            </p>
          )}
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
          {groups.map((g, i) => (
            <li key={g.key}>
              {g.heading && groups[i - 1]?.heading !== g.heading ? (
                <p className="mb-1 mt-2 font-semibold">{g.heading}</p>
              ) : null}
              <div className="rounded-md bg-muted/40 p-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-medium">{g.label}</span>
                  {g.lineIds.length > 0 && (
                    <Badge variant="outline">
                      {g.lineIds.length} {g.lineIds.length === 1 ? "investor" : "investors"}
                    </Badge>
                  )}
                  {g.totalCents > 0 && (
                    <span className="text-muted-foreground">{usd(g.totalCents)}</span>
                  )}
                </div>
                {g.lineIds.length > 0 && (
                  <p className="text-muted-foreground">
                    {g.lineIds.map((id) => names[id] ?? "Investor").join(", ")}
                  </p>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
      {setDates && canEdit && (
        <SetInvestorDate batch={batch} lines={lines} names={names} onSaved={onSaved} />
      )}
    </section>
  );
}

/** The fund team sets one investor's date, for example after the investor replies by email. */
function SetInvestorDate({
  batch,
  lines,
  names,
  onSaved,
}: {
  batch: Batch;
  lines: PayoutLine[];
  names: Record<string, string>;
  onSaved: () => void;
}) {
  const save = useServerFn(setInvestorPayoutDateFn);
  const unpaid = lines.filter((l) => l.netCents > 0 && !l.paid);
  const dates = batch.payoutDates.filter((d) => d >= todayIso());
  const [lineId, setLineId] = useState("");
  const [date, setDate] = useState("");
  const [busy, setBusy] = useState(false);
  if (unpaid.length === 0 || dates.length === 0) return null;
  const current = unpaid.find((l) => l.id === lineId)?.choice ?? null;

  async function submit(next: string | null) {
    setBusy(true);
    try {
      await save({ data: { lineId, date: next } });
      toast.success(next ? `Payment date set to ${nice(next)}.` : "Payment date choice cleared.");
      setDate("");
      onSaved();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-2 border-t pt-3">
      <p className="text-sm font-medium">Set a date for an investor</p>
      <p className="text-sm text-muted-foreground">
        Use this when an investor tells you their date another way. The choice is kept with your
        name and the time.
      </p>
      <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]">
        <Select value={lineId} onValueChange={setLineId}>
          <SelectTrigger aria-label="Investor">
            <SelectValue placeholder="Choose investor" />
          </SelectTrigger>
          <SelectContent>
            {unpaid.map((l) => (
              <SelectItem key={l.id} value={l.id}>
                {names[l.id] ?? "Investor"}
                {l.choice ? ` · ${nice(l.choice)}` : ""}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={date} onValueChange={setDate}>
          <SelectTrigger aria-label="Payment date">
            <SelectValue placeholder="Choose date" />
          </SelectTrigger>
          <SelectContent>
            {dates.map((d) => (
              <SelectItem key={d} value={d}>
                {nice(d)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Button size="sm" disabled={busy || !lineId || !date} onClick={() => submit(date)}>
          Set date
        </Button>
      </div>
      {lineId && current ? (
        <Button size="sm" variant="ghost" disabled={busy} onClick={() => submit(null)}>
          Clear this investor's choice
        </Button>
      ) : null}
    </div>
  );
}
