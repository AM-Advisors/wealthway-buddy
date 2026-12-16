import { useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { saveClassSplitFn } from "@/lib/fund-setup-canonical.functions";
import { checkClassSplit, type ClassPart, type SplitClass } from "@/lib/class-split";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

const usd = (cents: number) =>
  `$${(cents / 100).toLocaleString("en-US", { maximumFractionDigits: 2 })}`;
const toCents = (v: string) => {
  const n = Number(v.replace(/[$,\s]/g, ""));
  return v.trim() && Number.isFinite(n) ? Math.round(n * 100) : 0;
};

/** Harmonious divides one investment between classes. The parts must add up to the investment amount. */
export function ClassSplitEditor({
  onboardingId,
  investor,
  classes,
  wholeCents,
  current,
  onDone,
  onCancel,
}: {
  onboardingId: string;
  investor: string;
  classes: SplitClass[];
  wholeCents: number | null;
  current: ClassPart[] | null;
  onDone: () => void;
  onCancel: () => void;
}) {
  const save = useServerFn(saveClassSplitFn);
  const [amounts, setAmounts] = useState<Record<string, string>>(() =>
    Object.fromEntries((current ?? []).map((p) => [p.classKey, String(p.amountCents / 100)])),
  );
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const parts = classes
    .map((c) => ({ classKey: c.key, amountCents: toCents(amounts[c.key] ?? "") }))
    .filter((p) => p.amountCents > 0);
  const sum = parts.reduce((s, p) => s + p.amountCents, 0);
  const check = checkClassSplit({
    hasMultipleClasses: true,
    classes,
    investmentCents: wholeCents,
    parts,
  });
  const submit = async (next: ClassPart[]) => {
    setBusy(true);
    try {
      await save({ data: { onboardingId, parts: next, reason } });
      toast.success(next.length ? "Class amounts saved" : "Class division removed");
      onDone();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "The class amounts couldn't be saved.");
    } finally {
      setBusy(false);
    }
  };
  return (
    <div
      className="space-y-4 rounded-md border p-4 text-sm"
      role="group"
      aria-label={`Divide ${investor} between classes`}
    >
      <div>
        <p className="font-medium">Divide {investor} between classes</p>
        <p className="text-muted-foreground">
          Enter the amount in each class. Leave a class blank if the investor is not in it. The
          amounts must add up to the investment{wholeCents ? ` of ${usd(wholeCents)}` : ""}.
        </p>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        {classes.map((c) => (
          <div key={c.key} className="space-y-1">
            <Label htmlFor={`split-${onboardingId}-${c.key}`}>{c.name}</Label>
            <Input
              id={`split-${onboardingId}-${c.key}`}
              inputMode="decimal"
              placeholder="$0"
              value={amounts[c.key] ?? ""}
              onChange={(e) => setAmounts((a) => ({ ...a, [c.key]: e.target.value }))}
            />
          </div>
        ))}
      </div>
      <p aria-live="polite" className={check.ok ? "text-muted-foreground" : "text-destructive"}>
        Entered {usd(sum)}
        {wholeCents ? ` of ${usd(wholeCents)}` : ""}.
        {!check.ok && parts.length > 0 ? ` ${check.error}` : ""}
      </p>
      {check.ok && check.outsideRange.length > 0 && (
        <p className="text-muted-foreground">
          {check.outsideRange.join(" and ")}: this amount is outside the class's usual range. Say in
          the reason which signed paper allows it.
        </p>
      )}
      <div className="space-y-1">
        <Label htmlFor={`split-reason-${onboardingId}`}>Reason (kept with the record)</Label>
        <Input
          id={`split-reason-${onboardingId}`}
          value={reason}
          maxLength={500}
          placeholder="For example: two signed subscription agreements dated October 22"
          onChange={(e) => setReason(e.target.value)}
        />
      </div>
      <div className="flex flex-wrap gap-2">
        <Button
          disabled={busy || !check.ok || reason.trim().length < 3}
          onClick={() => void submit(parts)}
        >
          Save class amounts
        </Button>
        {current && (
          <Button
            variant="outline"
            disabled={busy || reason.trim().length < 3}
            onClick={() => void submit([])}
          >
            Remove the division
          </Button>
        )}
        <Button variant="ghost" disabled={busy} onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </div>
  );
}
