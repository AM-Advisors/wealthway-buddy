/**
 * Business / trust verification application: what must be on file before the
 * entity can submit itself for Harmonious review. Pure and shared by the page
 * and the server, which re-checks it on submit.
 */
export type EntityApplicationFacts = {
  profileType: string;
  legalName: string | null;
  jurisdiction: string | null;
  formationDate: string | null;
  trustDate: string | null;
  address: { line1: string | null; city: string | null; region: string | null; postal: string | null; country: string | null };
  taxIdType: string | null;
  taxIdLast4: string | null;
  documentCount: number;
  peopleCount: number;
};

export type ChecklistItem = { key: string; label: string; done: boolean };

const has = (v: string | null | undefined) => !!v && v.trim().length > 0;

/** A trust using its trustees' SSNs has no EIN of its own to supply. */
export function needsEin(profileType: string, taxIdType: string | null) {
  return !(profileType === "trust" && taxIdType === "ssn");
}

export function entityApplicationChecklist(f: EntityApplicationFacts): ChecklistItem[] {
  const isTrust = f.profileType === "trust";
  const a = f.address;
  return [
    { key: "legal_name", label: isTrust ? "Trust legal name" : "Legal name", done: has(f.legalName) && f.legalName!.trim().length >= 2 },
    { key: "jurisdiction", label: isTrust ? "State or country where the trust was formed" : "State or country of formation", done: has(f.jurisdiction) },
    { key: "date", label: isTrust ? "Date the trust was signed" : "Formation date", done: isTrust ? has(f.trustDate) || has(f.formationDate) : has(f.formationDate) },
    { key: "address", label: "Full address", done: has(a.line1) && has(a.city) && has(a.region) && has(a.postal) && has(a.country) },
    needsEin(f.profileType, f.taxIdType)
      ? { key: "ein", label: "EIN", done: f.taxIdType === "ein" && has(f.taxIdLast4) }
      : { key: "ein", label: "Tax ID (uses the trustees' SSNs)", done: true },
    { key: "documents", label: isTrust ? "Trust agreement or certificate of trust" : "Formation documents", done: f.documentCount > 0 },
    { key: "people", label: isTrust ? "At least one trustee listed" : "At least one owner or control person listed", done: f.peopleCount > 0 },
  ];
}

export function missingItems(f: EntityApplicationFacts) {
  return entityApplicationChecklist(f).filter((i) => !i.done).map((i) => i.label);
}

/** Editing stops once submitted; only Harmonious can reopen a submitted or verified application. */
export function applicationLocked(kybStatus: string | null | undefined) {
  return kybStatus === "review" || kybStatus === "approved";
}
