import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Copy, Plus, Trash2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { removeFranchiseFeeFn, saveAnnualFeesFn } from "@/lib/fund-regulatory.functions";
import {
  ANNUAL_FEE_TYPE_LABELS,
  ANNUAL_FEE_TYPES,
  annualFeeBatchSchema,
  annualFeeCompletedOn,
  annualFeeTypeOf,
  annualFeeUsesFilingDate,
  annualFeeYearLabel,
  copyAnnualFeeToNextYear,
  defaultAnnualFeeYear,
  type AnnualFeeEntry,
  type AnnualFeeRecord,
  type AnnualFeeType,
} from "@/lib/annual-fees";
import { fmtDate, toCents, usd } from "./shared";

type FeeDraft = {
  key: string;
  id: string | null;
  feeType: AnnualFeeType;
  feeYear: number | null;
  yearTouched: boolean;
  state: string;
  description: string;
  amount: string;
  dueDate: string | null;
  filedOn: string | null;
  paidOn: string | null;
  confirmation: string;
  linkUrl: string;
};

const newKey = () => crypto.randomUUID();
const blankDraft = (): FeeDraft => ({
  key: newKey(),
  id: null,
  feeType: "franchise_tax",
  feeYear: defaultAnnualFeeYear("franchise_tax", null),
  yearTouched: false,
  state: "",
  description: "",
  amount: "",
  dueDate: null,
  filedOn: null,
  paidOn: null,
  confirmation: "",
  linkUrl: "",
});

function draftFromFee(fee: AnnualFeeRecord): FeeDraft {
  const feeType = annualFeeTypeOf(fee.fee_type);
  return {
    key: newKey(),
    id: fee.id,
    feeType,
    feeYear: fee.fee_year,
    yearTouched: true,
    state: fee.state,
    description: fee.description ?? "",
    amount: (fee.amount_cents / 100).toFixed(2),
    dueDate: fee.due_date,
    filedOn: fee.filed_on,
    paidOn: fee.paid_on,
    confirmation: fee.confirmation_number ?? "",
    linkUrl: fee.link_url ?? "",
  };
}

export function AnnualFeesCard({
  fundId,
  fees,
  onChanged,
}: {
  fundId: string;
  fees: AnnualFeeRecord[];
  onChanged: () => void;
}) {
  const [drafts, setDrafts] = useState<FeeDraft[] | null>(null);
  const save = useServerFn(saveAnnualFeesFn);
  const remove = useServerFn(removeFranchiseFeeFn);
  const saveMutation = useMutation({
    mutationFn: (entries: AnnualFeeEntry[]) => save({ data: { fundId, entries } }),
    onSuccess: (result) => {
      toast.success(`Saved ${result.count} annual fee${result.count === 1 ? "" : "s"}.`);
      setDrafts(null);
      onChanged();
    },
    onError: (error) => toast.error(error.message),
  });
  const removeMutation = useMutation({
    mutationFn: (id: string) => remove({ data: { fundId, id } }),
    onSuccess: () => {
      toast.success("Annual fee removed.");
      onChanged();
    },
    onError: (error) => toast.error(error.message),
  });

  const patch = (key: string, change: Partial<FeeDraft>) =>
    setDrafts(
      (current) =>
        current?.map((draft) => {
          if (draft.key !== key) return draft;
          const next = { ...draft, ...change };
          if (
            (change.feeType !== undefined || change.dueDate !== undefined) &&
            !draft.yearTouched
          ) {
            next.feeYear = defaultAnnualFeeYear(next.feeType, next.dueDate);
          }
          return next;
        }) ?? null,
    );

  const copyNextYear = (draft: FeeDraft) => {
    if (draft.feeYear == null) {
      toast.error("Enter the current fee year before copying.");
      return;
    }
    const copied = copyAnnualFeeToNextYear(draft);
    setDrafts((current) => [...(current ?? []), { ...copied, key: newKey(), yearTouched: true }]);
  };

  const submit = () => {
    if (!drafts) return;
    const entries = drafts.map((draft): AnnualFeeEntry => ({
      id: draft.id,
      feeType: draft.feeType,
      feeYear: draft.feeYear ?? 0,
      state: draft.state,
      description: draft.description,
      amountCents: toCents(draft.amount) ?? -1,
      dueDate: draft.dueDate,
      filedOn: draft.filedOn,
      paidOn: draft.paidOn,
      confirmation: draft.confirmation,
      linkUrl: draft.linkUrl,
    }));
    const parsed = annualFeeBatchSchema.safeParse({ fundId, entries });
    if (!parsed.success) {
      toast.error(parsed.error.issues[0]?.message ?? "Check the annual fee entries.");
      return;
    }
    saveMutation.mutate(parsed.data.entries);
  };

  return (
    <Card>
      <CardHeader className="flex flex-row items-start justify-between gap-2">
        <div>
          <CardTitle>Annual state and service fees</CardTitle>
          <CardDescription>
            Track franchise tax, registered agent charges, annual reports and other fees by year.
            Recording here doesn't file or pay anything.
          </CardDescription>
        </div>
        <Button size="sm" onClick={() => setDrafts([blankDraft()])}>
          <Plus className="mr-2 h-4 w-4" />
          Add fees
        </Button>
      </CardHeader>
      <CardContent className="overflow-x-auto">
        {fees.length === 0 ? (
          <p className="text-sm text-muted-foreground">No annual fees recorded.</p>
        ) : (
          <table className="w-full text-sm">
            <thead className="text-left text-xs text-muted-foreground">
              <tr>
                <th className="py-2">Year</th>
                <th>Type</th>
                <th>State</th>
                <th>Description</th>
                <th>Cost</th>
                <th>Due</th>
                <th>Completed</th>
                <th>Confirmation</th>
                <th />
              </tr>
            </thead>
            <tbody className="divide-y">
              {fees.map((fee) => {
                const type = annualFeeTypeOf(fee.fee_type);
                const completed = annualFeeCompletedOn(fee);
                return (
                  <tr key={fee.id}>
                    <td className="py-2 font-medium">{annualFeeYearLabel(fee.fee_year)}</td>
                    <td>{ANNUAL_FEE_TYPE_LABELS[type]}</td>
                    <td>{fee.state}</td>
                    <td>{fee.description || "-"}</td>
                    <td>{usd(fee.amount_cents)}</td>
                    <td>{fee.due_date ? fmtDate(fee.due_date) : "-"}</td>
                    <td>
                      {completed ? (
                        `${fee.filed_on ? "Filing date" : "Payment date"}: ${fmtDate(completed)}`
                      ) : (
                        <Badge variant="outline">
                          {annualFeeUsesFilingDate(type) ? "Not filed" : "Not paid"}
                        </Badge>
                      )}
                    </td>
                    <td>
                      {fee.confirmation_number || "-"}
                      {fee.link_url && (
                        <>
                          {" "}
                          ·{" "}
                          <a
                            className="text-primary underline"
                            href={fee.link_url}
                            target="_blank"
                            rel="noreferrer"
                          >
                            Receipt
                          </a>
                        </>
                      )}
                    </td>
                    <td className="space-x-2 text-right whitespace-nowrap">
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => setDrafts([draftFromFee(fee)])}
                      >
                        Edit
                      </Button>
                      {!completed && (
                        <Button
                          size="sm"
                          variant="ghost"
                          disabled={removeMutation.isPending}
                          onClick={() => removeMutation.mutate(fee.id)}
                        >
                          Remove
                        </Button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </CardContent>

      <Dialog open={!!drafts} onOpenChange={(open) => !open && setDrafts(null)}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-4xl">
          <DialogHeader>
            <DialogTitle>
              {drafts?.[0]?.id ? "Edit annual fee" : "Add annual fees by year"}
            </DialogTitle>
          </DialogHeader>
          <p className="text-sm text-muted-foreground">
            Franchise tax normally covers the year before its due date. You can change any year
            before saving.
          </p>
          <div className="space-y-4">
            {drafts?.map((draft, index) => (
              <section
                key={draft.key}
                className="space-y-3 rounded-md border p-4"
                aria-label={`Annual fee ${index + 1}`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="font-medium">Year {annualFeeYearLabel(draft.feeYear)}</p>
                  <div className="flex flex-wrap gap-2">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => copyNextYear(draft)}
                    >
                      <Copy className="mr-2 h-4 w-4" />
                      Copy to next year
                    </Button>
                    {drafts.length > 1 && (
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        onClick={() =>
                          setDrafts(
                            (current) => current?.filter((x) => x.key !== draft.key) ?? null,
                          )
                        }
                      >
                        <Trash2 className="mr-2 h-4 w-4" />
                        Remove row
                      </Button>
                    )}
                  </div>
                </div>
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                  <div>
                    <Label>Type</Label>
                    <Select
                      value={draft.feeType}
                      onValueChange={(feeType) =>
                        patch(draft.key, { feeType: feeType as AnnualFeeType })
                      }
                    >
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {ANNUAL_FEE_TYPES.map((type) => (
                          <SelectItem key={type} value={type}>
                            {ANNUAL_FEE_TYPE_LABELS[type]}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div>
                    <Label>Year</Label>
                    <Input
                      type="number"
                      min={2000}
                      max={2100}
                      value={draft.feeYear ?? ""}
                      onChange={(event) =>
                        patch(draft.key, {
                          feeYear: event.target.value ? Number(event.target.value) : null,
                          yearTouched: true,
                        })
                      }
                    />
                  </div>
                  <div>
                    <Label>State</Label>
                    <Input
                      value={draft.state}
                      placeholder="DE"
                      onChange={(event) => patch(draft.key, { state: event.target.value })}
                    />
                  </div>
                  <div>
                    <Label>Cost ($)</Label>
                    <Input
                      inputMode="decimal"
                      value={draft.amount}
                      onChange={(event) => patch(draft.key, { amount: event.target.value })}
                    />
                  </div>
                  <div className="sm:col-span-2 lg:col-span-4">
                    <Label>Description{draft.feeType === "other" ? " *" : ""}</Label>
                    <Input
                      value={draft.description}
                      placeholder={
                        draft.feeType === "registered_agent"
                          ? "Registered agent annual renewal"
                          : "Annual LLC franchise tax"
                      }
                      onChange={(event) => patch(draft.key, { description: event.target.value })}
                    />
                  </div>
                  <div>
                    <Label>Due date</Label>
                    <Input
                      type="date"
                      value={draft.dueDate ?? ""}
                      onChange={(event) =>
                        patch(draft.key, { dueDate: event.target.value || null })
                      }
                    />
                  </div>
                  {annualFeeUsesFilingDate(draft.feeType) ? (
                    <div>
                      <Label>Filing date</Label>
                      <Input
                        type="date"
                        value={draft.filedOn ?? ""}
                        onChange={(event) =>
                          patch(draft.key, { filedOn: event.target.value || null })
                        }
                      />
                    </div>
                  ) : (
                    <div>
                      <Label>Payment date</Label>
                      <Input
                        type="date"
                        value={draft.paidOn ?? ""}
                        onChange={(event) =>
                          patch(draft.key, { paidOn: event.target.value || null })
                        }
                      />
                    </div>
                  )}
                  <div>
                    <Label>Confirmation number</Label>
                    <Input
                      value={draft.confirmation}
                      onChange={(event) => patch(draft.key, { confirmation: event.target.value })}
                    />
                  </div>
                  <div>
                    <Label>Payment or receipt link</Label>
                    <Input
                      placeholder="https://"
                      value={draft.linkUrl}
                      onChange={(event) => patch(draft.key, { linkUrl: event.target.value })}
                    />
                  </div>
                </div>
              </section>
            ))}
          </div>
          {!drafts?.[0]?.id && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => setDrafts((current) => [...(current ?? []), blankDraft()])}
            >
              <Plus className="mr-2 h-4 w-4" />
              Add another year
            </Button>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setDrafts(null)}>
              Cancel
            </Button>
            <Button onClick={submit} disabled={saveMutation.isPending}>
              {saveMutation.isPending
                ? "Saving…"
                : `Save ${drafts?.length ?? 0} fee${drafts?.length === 1 ? "" : "s"}`}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  );
}
