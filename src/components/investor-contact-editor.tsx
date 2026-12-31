import { useRef, useState, type RefObject } from "react";
import { Pencil } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { entrySourceLabel, usesEntityInvestmentDetails, type EntrySource } from "@/lib/investor-record-model";

export type InvestorContactPerson = {
  firstName?: string | null;
  middleName?: string | null;
  lastName?: string | null;
  preferredName?: string | null;
  email?: string | null;
  phone?: string | null;
  citizenship?: string | null;
  dateOfBirth?: string | null;
  addressLine1?: string | null;
  addressLine2?: string | null;
  city?: string | null;
  region?: string | null;
  postalCode?: string | null;
  country?: string | null;
  hasAccount?: boolean;
};

export type InvestorContactPatch = {
  firstName?: string | undefined;
  middleName?: string | undefined;
  lastName?: string | undefined;
  preferredName?: string | undefined;
  email?: string | undefined;
  phone?: string | undefined;
  citizenship?: string | undefined;
  dateOfBirth?: string | undefined;
  addressLine1?: string | undefined;
  addressLine2?: string | undefined;
  city?: string | undefined;
  region?: string | undefined;
  postalCode?: string | undefined;
  country?: string | undefined;
};

/** Shared staff/manager contact editor. Typed values stay in a ref so keystrokes do not redraw the long investor page. */
export function InvestorContactEditor({
  person,
  profileType,
  profileTypeLabel,
  taxIdType,
  claimState,
  enteredBy,
  staff,
  removed,
  contactEditMode,
  contactEmailMode,
  detailsEditMode,
  editing,
  onEditingChange,
  onSave,
  contactRef,
}: {
  person: InvestorContactPerson | null;
  profileType?: string | null | undefined;
  profileTypeLabel?: string | null | undefined;
  taxIdType?: string | null | undefined;
  claimState?: string | undefined;
  enteredBy?: EntrySource | undefined;
  staff: boolean;
  removed: boolean;
  contactEditMode: "direct" | "suggest";
  contactEmailMode: "direct" | "suggest";
  detailsEditMode: "direct" | "suggest";
  editing: boolean;
  onEditingChange: (editing: boolean) => void;
  onSave: (person: InvestorContactPatch) => Promise<boolean>;
  contactRef?: RefObject<HTMLDivElement | null>;
}) {
  const editRef = useRef<Record<string, string>>({});
  const [formKey, setFormKey] = useState(0);
  const [busy, setBusy] = useState(false);
  const edit = editRef.current;
  const entityContact = usesEntityInvestmentDetails(profileType, taxIdType);
  const set = (key: string) => (event: { target: { value: string } }) => {
    editRef.current[key] = event.target.value;
  };
  const field = (
    key: string,
    label: string,
    current: unknown,
    props: Record<string, unknown> = {},
  ) => (
    <div className="space-y-1">
      <Label htmlFor={`ir-${key}`}>{label}</Label>
      <Input
        id={`ir-${key}`}
        defaultValue={current == null ? "" : String(current)}
        onChange={set(key)}
        disabled={removed || busy}
        readOnly={!editing}
        {...props}
      />
    </div>
  );
  const clear = () => {
    for (const key of Object.keys(editRef.current)) delete editRef.current[key];
    setFormKey((key) => key + 1);
  };
  const save = async () => {
    setBusy(true);
    try {
      const saved = await onSave({
        firstName: edit["firstName"],
        middleName: edit["middleName"],
        lastName: edit["lastName"],
        preferredName: edit["preferredName"],
        email: edit["email"],
        phone: edit["phone"],
        citizenship: edit["citizenship"],
        dateOfBirth: edit["dob"] || undefined,
        addressLine1: edit["address1"],
        addressLine2: edit["address2"],
        city: edit["city"],
        region: edit["region"],
        postalCode: edit["postal"],
        country: edit["country"],
      });
      if (saved) {
        clear();
        onEditingChange(false);
      }
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card ref={contactRef} className={`scroll-mt-4 ${entityContact ? "order-last" : ""}`}>
      <CardHeader>
        <CardTitle className="text-base">
          {entityContact ? "Account login (who signs in)" : "Investor details"}
        </CardTitle>
        {entityContact ? (
          <p className="text-sm text-muted-foreground">
            This person signs in to the portal. The{" "}
            {String(profileTypeLabel ?? "entity").toLowerCase()} above is the investor; its trustees
            and signers are listed in &quot;{profileTypeLabel} &amp; people&quot;.
          </p>
        ) : null}
        {contactEditMode === "suggest" ? (
          <p className="text-sm text-muted-foreground">
            Changes need review because this contact is shared with another investment.
          </p>
        ) : null}
        {!staff && contactEditMode === "direct" ? (
          <div className="space-y-1 text-sm text-muted-foreground">
            <p>
              Email, phone and address corrections save directly. Earlier history and signed
              documents stay unchanged.
            </p>
            {contactEmailMode === "suggest" && person?.hasAccount ? (
              <p>
                This investor's email is connected to their sign-in. Email changes go to Harmonious
                for review; phone and address save directly.
              </p>
            ) : null}
            {detailsEditMode === "suggest" ? (
              <p>Legal name and other identity detail changes still go to Harmonious for review.</p>
            ) : null}
          </div>
        ) : null}
        {contactEditMode === "direct" && claimState === "prepared" ? (
          <p className="text-sm text-muted-foreground">
            Prepared record: entered by {entrySourceLabel(enteredBy)}, not by the investor. Nobody
            has access to it until the investor signs in with this email, and they'll be asked to
            confirm it.
          </p>
        ) : null}
      </CardHeader>
      <CardContent key={formKey} className="grid gap-3 sm:grid-cols-2">
        {field("firstName", "Legal first name", person?.firstName)}
        {field("middleName", "Middle name", person?.middleName)}
        {field("lastName", "Last name", person?.lastName)}
        {field("preferredName", "Preferred name", person?.preferredName)}
        {field("email", "Email", person?.email, { type: "email" })}
        {field("phone", "Phone", person?.phone, { type: "tel" })}
        {field("citizenship", "Citizenship", person?.citizenship)}
        {field(
          "dob",
          staff ? "Date of birth" : "Date of birth (entered values are visible to Harmonious only)",
          staff ? person?.dateOfBirth : undefined,
          { type: "date" },
        )}
        {field("address1", "Residential address", person?.addressLine1)}
        {field("address2", "Address line 2", person?.addressLine2)}
        {field("city", "City", person?.city)}
        {field("region", "State / region", person?.region)}
        {field("postal", "Postal code", person?.postalCode)}
        {field("country", "Country", person?.country)}
        <div className="flex flex-wrap gap-2 sm:col-span-2">
          {!editing ? (
            !removed ? (
              <Button variant="outline" onClick={() => onEditingChange(true)}>
                <Pencil className="mr-2 h-4 w-4" />
                Edit
              </Button>
            ) : null
          ) : (
            <>
              <Button disabled={removed || busy} onClick={() => void save()}>
                {busy
                  ? "Saving…"
                  : contactEditMode === "suggest"
                    ? "Submit correction for review"
                    : "Save investor details"}
              </Button>
              <Button
                variant="outline"
                disabled={busy}
                onClick={() => {
                  clear();
                  onEditingChange(false);
                }}
              >
                Cancel
              </Button>
            </>
          )}
        </div>
      </CardContent>
    </Card>
  );
}
