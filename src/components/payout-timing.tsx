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
  addPayoutDate,
  isPayoutTiming,
  normalizePayoutDates,
  payoutGroups,
  payoutTimingError,
  payoutTimingSummary,
  teamDateOptions,
  type PayoutLine,
  type PayoutTiming,
} from "@/lib/distribution-payout-timing";
import { Input } from "@/components/ui/input";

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
  onPickGroup,
}: {
  batch: Batch;
  lines: PayoutLine[];
  names: Record<string, string>;
  approved: boolean;
  canEdit: boolean;
  onSaved: () => void;
  /** Ticks a group's investors in the list below, ready for the group actions there. */
  onPickGroup?: ((lineIds: string[]) => void) | undefined;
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
  const [newDate, setNewDate] = useState("");
  const [addingDate, setAddingDate] = useState(false);
  const [expandedGroups, setExpandedGroups] = useState<Record<string, boolean>>({});
  const groups = payoutGroups({
    timing: batch.payoutTiming,
    dates: batch.payoutDates,
    today: todayIso(),
    approved,
    lines,
  });
  const problem = timingValueError(value);
  const setDates = batch.payoutTiming === "set_dates";

  async function quickAddDate() {
    const merged = addPayoutDate(batch.payoutDates, newDate);
    if (merged.error) {
      toast.error(merged.error);
      return;
    }
    setAddingDate(true);
    try {
      await save({
        data: {
          batchId: batch.id,
          timing: "set_dates",
          dates: merged.dates,
          note: null,
          investorsChoose: batch.investorsChooseDate,
        },
      });
      toast.success(`Added ${nice(newDate)} to this distribution's payment dates.`);
      setNewDate("");
      onSaved();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setAddingDate(false);
    }
  }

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
                ? "Investors can choose their date once approved. You can also set any investor's date directly in the list below."
                : "Set each investor's date directly in the list below."}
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
                  {onPickGroup && g.lineIds.length > 0 && !g.key.startsWith("paid") && (
                    <button type="button" className="text-xs underline hover:text-foreground" onClick={() => onPickGroup(g.lineIds)}>
                      Select these investors
                    </button>
                  )}
                </div>
                {g.lineIds.length > 0 && (
                  g.lineIds.length <= 5 || expandedGroups[g.key] ? (
                    <div className="mt-1 flex flex-wrap items-baseline gap-x-2 text-xs text-muted-foreground">
                      <span>{g.lineIds.map((id) => names[id] ?? "Investor").join(", ")}</span>
                      {g.lineIds.length > 5 && (
                        <button type="button" className="underline hover:text-foreground" onClick={() => setExpandedGroups((prev) => ({ ...prev, [g.key]: false }))}>
                          Hide names
                        </button>
                      )}
                    </div>
                  ) : (
                    <button type="button" className="mt-1 text-xs text-muted-foreground underline hover:text-foreground" onClick={() => setExpandedGroups((prev) => ({ ...prev, [g.key]: true }))}>
                      Show all {g.lineIds.length} names
                    </button>
                  )
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
      {setDates && canEdit && !editing && (
        <div className="flex flex-wrap items-end gap-2 border-t pt-3">
          <div>
            <Label htmlFor={`quick-add-date-${batch.id}`} className="text-xs">
              Need another date?
            </Label>
            <Input
              id={`quick-add-date-${batch.id}`}
              type="date"
              className="h-9 w-44"
              value={newDate}
              onChange={(e) => setNewDate(e.target.value)}
            />
          </div>
          <Button size="sm" variant="outline" disabled={addingDate || !newDate} onClick={quickAddDate}>
            {addingDate ? "Adding…" : "Add date"}
          </Button>
        </div>
      )}
    </section>
  );
}

/** Inline picker for one investor's requested payment date on a set-dates distribution. */
export function InlinePayoutDatePicker({
  lineId,
  investorName,
  dates,
  choice,
  paid,
  canEdit,
  onSaved,
}: {
  lineId: string;
  investorName: string;
  dates: string[];
  choice: string | null;
  paid: boolean;
  canEdit: boolean;
  onSaved: () => void;
}) {
  const save = useServerFn(setInvestorPayoutDateFn);
  const [busy, setBusy] = useState(false);
  const options = teamDateOptions({ timing: "set_dates", dates, today: todayIso(), paid });
  const NONE = "__none__";

  if (!canEdit || paid || options.length === 0) {
    return <span className="text-sm text-muted-foreground">{choice ? nice(choice) : "Not chosen"}</span>;
  }

  async function handleChange(val: string) {
    const next = val === NONE ? null : val;
    if (next === choice) return;
    setBusy(true);
    try {
      await save({ data: { lineId, date: next } });
      toast.success(next ? `${investorName}: payment date set to ${nice(next)}.` : `${investorName}: payment date cleared.`);
      onSaved();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Select value={choice && options.includes(choice) ? choice : NONE} disabled={busy} onValueChange={handleChange}>
      <SelectTrigger aria-label={`Payment date for ${investorName}`} className="h-8 w-40">
        <SelectValue placeholder="Choose date" />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value={NONE}>{choice ? "Clear choice" : "Not chosen"}</SelectItem>
        {options.map((d) => (
          <SelectItem key={d} value={d}>
            {nice(d)}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
