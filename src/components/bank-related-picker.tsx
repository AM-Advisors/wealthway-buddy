import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Command, CommandGroup, CommandInput, CommandItem, CommandList, CommandEmpty } from "@/components/ui/command";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { vendorChoices } from "@/lib/bank-activity-model";
import { managementFeeChoices } from "@/lib/management-fee-attribution";
import type { MoneyNameInvestor } from "@/lib/fund-money-names";

export type RelatedChoice = { investor: string | null; asset: string | null; vendor: string | null };
export const relatedChoice = (value: string): RelatedChoice => ({ investor: value.startsWith("inv:") ? value.slice(4) : null, asset: value.startsWith("asset:") ? value.slice(6) : null, vendor: value.startsWith("vendor:") ? value.slice(7) : null });
/** The one Related to picker for every money screen. `immediate` hands the choice straight to a form that saves it later. */
export function BankRelatedPicker({ value, label, vendors, investors, assets, managers = [], category, counted = false, countedInvestor, immediate = false, onSave }: {
  value: string; label?: string; vendors: string[]; investors: MoneyNameInvestor[]; assets: { id: string; name: string }[]; counted?: boolean; countedInvestor?: string | undefined;
  managers?: string[]; category?: string | null | undefined; immediate?: boolean;
  onSave: (choice: RelatedChoice) => Promise<unknown>;
}) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [draft, setDraft] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const lockedValue = countedInvestor ? `inv:${countedInvestor}` : value;
  const managerChoices = managementFeeChoices(category, managers, value.startsWith("vendor:") ? [value.slice(7)] : []);
  const managerName = (name: string) => managerChoices.some((m) => m.toLowerCase() === name.toLowerCase());
  const choices = vendorChoices(vendors.filter((name) => !managerName(name)), search);
  const display = (key: string) => key.startsWith("inv:") ? investors.find((i) => i.id === key.slice(4))?.name ?? "Investor" : key.startsWith("asset:") ? assets.find((a) => a.id === key.slice(6))?.name ?? key.slice(6) : key.startsWith("vendor:") ? key.slice(7) : key === "conflict" ? "Review assignments" : "Not assigned";
  const type = (key: string) => key.startsWith("inv:") ? "Investor" : key.startsWith("asset:") ? "Asset" : key.startsWith("vendor:") ? category === "Management fee" ? "Fund manager" : "Vendor" : null;
  const pick = (key: string) => { setOpen(false); setSearch(""); if (immediate) void onSave(relatedChoice(key)); else setDraft(key); };
  return <div className="min-w-0 space-y-2">
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild><Button variant="outline" role="combobox" aria-label={label ?? "Related to"} aria-expanded={open} disabled={saving} className="h-auto min-h-9 w-full justify-start whitespace-normal text-left font-normal"><span className="min-w-0 break-words">{type(draft ?? value) && <Badge variant="secondary" className="mr-2">{type(draft ?? value)}</Badge>}{display(draft ?? value)}</span></Button></PopoverTrigger>
      <PopoverContent align="start" className="w-80 max-w-[calc(100vw-2rem)] p-0">
        <Command><CommandInput aria-label="Search related names" placeholder="Search related names" value={search} onValueChange={setSearch} maxLength={120} /><CommandList>
          <CommandEmpty>No matching names.</CommandEmpty>
          <CommandGroup><CommandItem value="Not assigned" onSelect={() => pick("none")}>Not assigned</CommandItem></CommandGroup>
          {managerChoices.length > 0 && <CommandGroup heading="Fund managers">{managerChoices.map((name) => <CommandItem key={name} value={`Fund manager ${name}`} onSelect={() => pick(`vendor:${name}`)}>{name}</CommandItem>)}</CommandGroup>}
          <CommandGroup heading="Investors">{investors.map((i) => <CommandItem key={i.id} value={`Investor ${i.name} ${i.contactName ?? ""} ${i.id}`} onSelect={() => pick(`inv:${i.id}`)}><span className="min-w-0 break-words"><span className="block">{i.name}</span>{i.contactName && <span className="block text-xs text-muted-foreground">Contact: {i.contactName}</span>}</span></CommandItem>)}</CommandGroup>
          <CommandGroup heading="Assets">{assets.map((a) => <CommandItem key={a.id} value={`Asset ${a.name}`} onSelect={() => pick(`asset:${a.id}`)}>{a.name}</CommandItem>)}</CommandGroup>
          <CommandGroup heading="Vendors">{choices.vendors.map((v) => <CommandItem key={v} value={`Vendor ${v}`} onSelect={() => pick(`vendor:${v}`)}>{v}</CommandItem>)}</CommandGroup>
          <CommandGroup heading="Suggested vendors">{choices.suggestions.map((v) => <CommandItem key={v.name} value={`Vendor ${v.name}`} onSelect={() => pick(`vendor:${v.name}`)}>{v.name}</CommandItem>)}</CommandGroup>
          {choices.create && !managerName(choices.create) && <CommandGroup heading={category === "Management fee" ? "New fund manager name" : "New vendor"}><CommandItem value={`Add ${category === "Management fee" ? "fund manager" : "vendor"} ${choices.create}`} onSelect={() => pick(`vendor:${choices.create}`)}>Add {category === "Management fee" ? "fund manager" : "vendor"}: {choices.create}</CommandItem></CommandGroup>}
        </CommandList></Command>
      </PopoverContent>
    </Popover>
    {counted && <p className="text-xs text-muted-foreground">Counted toward funding. Its investor cannot be changed here.</p>}
    {draft !== null && <div className="space-y-2 rounded-md border bg-muted/30 p-2">
      <p className="break-words text-xs">Current: {display(value)}. New: {display(draft)}.</p>
      {category === "Management fee" && <p className="text-xs text-muted-foreground">This labels the fee only. It does not grant fund-manager access or send money.</p>}
      {counted && draft !== lockedValue ? <p role="alert" className="text-xs text-destructive">This wire already counts toward funding. Use the authorized correction process to change its investor.</p> : null}
      <div className="flex flex-wrap gap-2"><Button size="sm" disabled={saving || (counted && draft !== lockedValue)} onClick={async () => { setSaving(true); try { await onSave(relatedChoice(draft)); setDraft(null); } catch (e) { toast.error(e instanceof Error ? e.message : "Couldn't save this assignment."); } finally { setSaving(false); } }}>{saving ? "Saving…" : "Save change"}</Button><Button size="sm" variant="ghost" disabled={saving} onClick={() => setDraft(null)}>Cancel</Button></div>
    </div>}
  </div>;
}
