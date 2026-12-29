import { useState } from "react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { US_STATE_OPTIONS, usStateCode } from "@/lib/entity-check-model";

const OUTSIDE = "outside";
/** Where a company was formed: a US state picked from a list, or a country typed only when it is outside the US. */
export function FormationPlaceInput({ id, label, value, onChange }: { id: string; label: string; value: string | null | undefined; onChange: (value: string) => void }) {
  const initialState = usStateCode(value);
  const [choice, setChoice] = useState<string>(initialState ?? ((value ?? "").trim() ? OUTSIDE : ""));
  const [country, setCountry] = useState(initialState ? "" : (value ?? "").trim());
  return (
    <div className="space-y-1">
      <Label htmlFor={id}>{label}</Label>
      <Select value={choice} onValueChange={(v) => { setChoice(v); onChange(v === OUTSIDE ? country : v); }}>
        <SelectTrigger id={id}><SelectValue placeholder="Choose a state" /></SelectTrigger>
        <SelectContent>
          {US_STATE_OPTIONS.map((s) => <SelectItem key={s.code} value={s.code}>{s.name}</SelectItem>)}
          <SelectItem value={OUTSIDE}>Outside the United States</SelectItem>
        </SelectContent>
      </Select>
      {choice === OUTSIDE ? <Input aria-label="Country of formation" placeholder="Country" value={country} onChange={(e) => { setCountry(e.target.value); onChange(e.target.value); }} /> : null}
      <p className="text-xs text-muted-foreground">The state is needed to find the company's registration record.</p>
    </div>
  );
}
