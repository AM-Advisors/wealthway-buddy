import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { OWNER_STATUS_LABEL, ownerRowProblems, validateOwners, type OwnerInput } from "@/lib/entity-owners";
import { addEntityOwnerFn, confirmNoEntityOwnersFn, listEntityOwnersFn, resendEntityOwnerCheckFn } from "@/lib/investor-onboarding.functions";

export const blankOwner = (): OwnerInput => ({ firstName: "", lastName: "", email: "", phone: "", ownershipPercent: "", isSelf: false });

function OwnerRow({ idPrefix, row, onChange, onRemove, allowSelf }: { idPrefix: string; row: OwnerInput; onChange: (r: OwnerInput) => void; onRemove?: () => void; allowSelf: boolean }) {
  const set = (k: keyof OwnerInput, v: string) => onChange({ ...row, [k]: v });
  return (
    <div className="space-y-3 rounded-md border p-3">
      {row.isSelf ? (
        <p className="text-sm">You. Your own identity check covers this, so nothing extra is sent.</p>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2">
          <div><Label htmlFor={`${idPrefix}-first`}>First name</Label><Input id={`${idPrefix}-first`} autoComplete="off" value={row.firstName} onChange={(e) => set("firstName", e.target.value)} /></div>
          <div><Label htmlFor={`${idPrefix}-last`}>Last name</Label><Input id={`${idPrefix}-last`} autoComplete="off" value={row.lastName} onChange={(e) => set("lastName", e.target.value)} /></div>
          <div><Label htmlFor={`${idPrefix}-email`}>Email</Label><Input id={`${idPrefix}-email`} type="email" inputMode="email" autoComplete="off" value={row.email} onChange={(e) => set("email", e.target.value)} /></div>
          <div><Label htmlFor={`${idPrefix}-phone`}>Phone number</Label><Input id={`${idPrefix}-phone`} type="tel" inputMode="tel" autoComplete="off" value={row.phone} onChange={(e) => set("phone", e.target.value)} /></div>
        </div>
      )}
      <div className="flex flex-wrap items-end gap-3">
        <div className="w-32"><Label htmlFor={`${idPrefix}-pct`}>Ownership %</Label><Input id={`${idPrefix}-pct`} inputMode="decimal" autoComplete="off" value={String(row.ownershipPercent)} onChange={(e) => set("ownershipPercent", e.target.value)} /></div>
        {allowSelf || row.isSelf ? (
          <Button type="button" size="sm" variant="outline" onClick={() => onChange({ ...row, isSelf: !row.isSelf })}>{row.isSelf ? "This is someone else" : "This is me"}</Button>
        ) : null}
        {onRemove ? <Button type="button" size="sm" variant="ghost" onClick={onRemove}>Remove</Button> : null}
      </div>
    </div>
  );
}

/** Owners of 25% or more, entered with a new company. Each person added is emailed an identity check on save. */
export function EntityOwnersEditor({ idPrefix, owners, onOwnersChange, none, onNoneChange }: {
  idPrefix: string; owners: OwnerInput[]; onOwnersChange: (rows: OwnerInput[]) => void; none: boolean; onNoneChange: (v: boolean) => void;
}) {
  const problem = validateOwners(owners, none);
  const hasSelf = owners.some((o) => o.isSelf);
  return (
    <fieldset className="space-y-3">
      <legend className="text-sm font-medium">Owners of 25% or more</legend>
      <p className="text-sm text-muted-foreground">Add each person who owns 25% or more of the company. We email each one a short identity check as soon as you continue.</p>
      {owners.map((row, i) => (
        <OwnerRow key={i} idPrefix={`${idPrefix}-${i}`} row={row} allowSelf={!hasSelf}
          onChange={(r) => onOwnersChange(owners.map((o, j) => (j === i ? r : o)))}
          onRemove={() => onOwnersChange(owners.filter((_, j) => j !== i))} />
      ))}
      {!none && owners.length < 4 ? <Button type="button" variant="outline" onClick={() => onOwnersChange([...owners, blankOwner()])}>Add an owner</Button> : null}
      {owners.length === 0 ? (
        <label className="flex items-center gap-2 text-sm">
          <Checkbox checked={none} onCheckedChange={(v) => onNoneChange(v === true)} />
          No one owns 25% or more
        </label>
      ) : null}
      {problem && (owners.length > 0 || !none) ? <p className="text-sm text-muted-foreground" role="status">{problem}</p> : null}
    </fieldset>
  );
}

/** After the company is saved: who is listed, where each identity check stands, and adding or re-sending. */
export function EntityOwnersCard({ onboardingId, onChanged }: { onboardingId: string; onChanged?: () => void }) {
  const qc = useQueryClient();
  const key = ["entity-owners", onboardingId];
  const listFn = useServerFn(listEntityOwnersFn);
  const addFn = useServerFn(addEntityOwnerFn);
  const resendFn = useServerFn(resendEntityOwnerCheckFn);
  const noneFn = useServerFn(confirmNoEntityOwnersFn);
  const q = useQuery({ queryKey: key, queryFn: () => listFn({ data: { onboardingId } }), retry: false });
  const [draft, setDraft] = useState<OwnerInput | null>(null);
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: key });
    for (const k of [["onboarding", onboardingId], ["investment-parties", onboardingId], ["investment-readiness"]]) void qc.invalidateQueries({ queryKey: k });
    onChanged?.();
  };
  const add = useMutation({
    mutationFn: (owner: OwnerInput) => addFn({ data: { onboardingId, owner } }),
    onSuccess: (r) => {
      if (r.isSelf) toast.success("You're listed as an owner.");
      else if (r.emailed) toast.success("Owner added. We emailed them an identity check.");
      else toast.warning("Owner added, but the email could not be sent. Use Send again.");
      setDraft(null); refresh();
    },
    onError: (e) => toast.error((e as Error).message),
  });
  const resend = useMutation({
    mutationFn: (relationshipId: string) => resendFn({ data: { onboardingId, relationshipId } }),
    onSuccess: () => { toast.success("Identity check sent again."); refresh(); },
    onError: (e) => toast.error((e as Error).message),
  });
  const none = useMutation({
    mutationFn: (v: boolean) => noneFn({ data: { onboardingId, none: v } }),
    onSuccess: () => refresh(),
    onError: (e) => toast.error((e as Error).message),
  });

  if (q.isError) return <p className="text-sm text-destructive">The owners couldn't be loaded. <button type="button" className="underline" onClick={() => q.refetch()}>Try again</button></p>;
  const d = q.data;
  if (!d || !d.applies) return null;
  const draftProblems = draft ? ownerRowProblems(draft) : [];
  const needsOwners = d.owners.length === 0 && !d.noOwnersOver25;

  return (
    <section className="space-y-3 rounded-md border p-4" aria-label="Owners of 25% or more">
      <div>
        <h3 className="text-base font-medium">Owners of 25% or more</h3>
        <p className="text-sm text-muted-foreground">
          {needsOwners ? "Add each person who owns 25% or more of the company. Each one is emailed a short identity check." : "Each owner verifies their own identity. Verification finishes once every owner is done."}
        </p>
      </div>
      {d.owners.length ? (
        <ul className="space-y-2">
          {d.owners.map((o) => (
            <li key={o.relationshipId} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 rounded-md border p-3">
              <div className="min-w-0">
                <p className="truncate text-sm font-medium">{o.name}{o.isYou ? " (you)" : ""}{o.ownershipPercent != null ? ` · ${o.ownershipPercent}%` : ""}</p>
                <Badge variant={o.status === "verified" ? "default" : "secondary"}>{o.isYou && o.status !== "verified" ? "Finish your own identity check" : OWNER_STATUS_LABEL[o.status]}</Badge>
              </div>
              {o.canResend ? <Button size="sm" variant="outline" className="shrink-0" disabled={resend.isPending} onClick={() => resend.mutate(o.relationshipId)}>Send again</Button> : null}
            </li>
          ))}
        </ul>
      ) : null}
      {draft ? (
        <div className="space-y-2">
          <OwnerRow idPrefix={`own-${onboardingId}`} row={draft} onChange={setDraft} allowSelf={!d.owners.some((o) => o.isYou)} />
          {draftProblems.length ? <p className="text-sm text-muted-foreground" role="status">Still needed: {draftProblems.join(", ")}.</p> : null}
          <div className="flex flex-wrap gap-2">
            <Button disabled={add.isPending || draftProblems.length > 0} onClick={() => add.mutate(draft)}>{add.isPending ? "Saving…" : draft.isSelf ? "Add me as an owner" : "Add owner and send identity check"}</Button>
            <Button variant="ghost" onClick={() => setDraft(null)}>Cancel</Button>
          </div>
        </div>
      ) : d.owners.length < 4 && !d.noOwnersOver25 ? (
        <Button variant="outline" onClick={() => setDraft(blankOwner())}>Add an owner</Button>
      ) : null}
      {d.owners.length === 0 && !draft ? (
        <label className="flex items-center gap-2 text-sm">
          <Checkbox checked={d.noOwnersOver25} disabled={none.isPending} onCheckedChange={(v) => none.mutate(v === true)} />
          No one owns 25% or more
        </label>
      ) : null}
    </section>
  );
}
