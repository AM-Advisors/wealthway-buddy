import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";

import { SearchablePeoplePicker } from "@/components/ui/searchable-people-picker";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { assignOnboardingFn } from "@/lib/investor-onboarding.functions";
import { getOpsWorkOwners } from "@/lib/ops-work-queue.functions";

export type WorkOwner = { id: string; name: string; canOnboard: boolean };
export const ANY_OWNER = "__any";
export const NO_OWNER = "__none";

export function useOpsWorkOwners() {
  const load = useServerFn(getOpsWorkOwners);
  return useQuery({ queryKey: ["ops-work-owners"], queryFn: () => load(), staleTime: 60_000, retry: false });
}

export function ownerFilterMatches(item: { assignedTo?: string | null; assignedToName?: string | null }, selected: string, viewerId?: string) {
  if (selected === ANY_OWNER) return true;
  if (selected === NO_OWNER) return !item.assignedTo && !item.assignedToName;
  if (selected === "mine") return Boolean(viewerId && item.assignedTo === viewerId);
  return item.assignedTo === selected;
}

/** Uses the existing investor assignment endpoint and its append-only history. */
export function WorkOwnerSelect({ item, owners }: {
  item: { id: string; source: string; assignedTo?: string | null; assignedToName?: string | null };
  owners: WorkOwner[];
}) {
  const assign = useServerFn(assignOnboardingFn);
  const qc = useQueryClient();
  const [busy, setBusy] = useState(false);
  const onboardingId = item.source === "onboarding.review" && item.id.startsWith("onboarding:") ? item.id.slice("onboarding:".length) : null;
  if (!onboardingId) return null;
  const eligible = owners.filter((o) => o.canOnboard);
  const save = async (value: string) => {
    setBusy(true);
    try {
      await assign({ data: { onboardingId, assignee: value === NO_OWNER ? null : value } });
      toast.success("Owner updated.");
      await Promise.all([
        qc.invalidateQueries({ queryKey: ["approvals-inbox"] }),
        qc.invalidateQueries({ queryKey: ["ops-work-queue"] }),
      ]);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <SearchablePeoplePicker value={item.assignedTo ?? NO_OWNER} onValueChange={(v) => void save(v)} disabled={busy}>
      <SelectTrigger className="h-9 w-44" aria-label="Owner"><SelectValue placeholder={item.assignedToName ?? "Unassigned"} /></SelectTrigger>
      <SelectContent>
        <SelectItem value={NO_OWNER}>Unassigned</SelectItem>
        {eligible.map((owner) => <SelectItem key={owner.id} value={owner.id}>{owner.name}</SelectItem>)}
      </SelectContent>
    </SearchablePeoplePicker>
  );
}

export function WorkOwnerFilter({ value, onChange, owners, viewerId }: {
  value: string;
  onChange: (value: string) => void;
  owners: WorkOwner[];
  viewerId?: string | undefined;
}) {
  return (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger className="w-[190px]" aria-label="Owner filter"><SelectValue /></SelectTrigger>
      <SelectContent>
        <SelectItem value={ANY_OWNER}>Any owner</SelectItem>
        {viewerId && <SelectItem value="mine">Assigned to me</SelectItem>}
        <SelectItem value={NO_OWNER}>Unassigned</SelectItem>
        {owners.map((owner) => <SelectItem key={owner.id} value={owner.id}>{owner.name}</SelectItem>)}
      </SelectContent>
    </Select>
  );
}
