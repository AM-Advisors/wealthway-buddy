import { wixContact, wixName, type WixInv } from "@/lib/wix-contact-sync-model";

export type WixImportSource = WixInv & { committedCents: number; receivedCents: number };

/** Explicit allowlist: tax identifiers and verification/signature claims never enter the import. */
export function wixInvestorDraft(w: WixImportSource, offeringId: string) {
  const name = wixName(w);
  if (!name) throw new Error("Review the investor's first and last name before importing.");
  if (!Number.isSafeInteger(w.committedCents) || w.committedCents <= 0) throw new Error("Review the committed amount before importing.");
  if (!Number.isSafeInteger(w.receivedCents) || w.receivedCents < 0) throw new Error("Review the received amount before importing.");
  const c = wixContact(w);
  const entity = w.entityName?.trim();
  const trust = /\btrust\b/i.test(entity ?? "");
  return {
    offeringId,
    person: {
      firstName: name.first, lastName: name.last,
      ...(c.email ? { email: c.email } : {}), ...(c.phone ? { phone: c.phone } : {}),
      ...(c.line1 ? { addressLine1: c.line1 } : {}), ...(c.line2 ? { addressLine2: c.line2 } : {}),
      ...(c.city ? { city: c.city } : {}), ...(c.region ? { region: c.region } : {}),
      ...(c.postal ? { postalCode: c.postal } : {}), ...(c.country ? { country: c.country } : {}),
    },
    profile: {
      type: entity ? (trust ? "trust" : "entity") : "individual",
      ...(entity && !trust ? { subType: "other_entity" } : {}),
      legalName: entity || `${name.first} ${name.last}`,
    },
    investment: { amountCents: w.committedCents, commitmentCents: w.committedCents },
    allowPreLaunch: true, allowMissingEmail: true,
    // Existing possible people must be explicitly reviewed, never forced into a new identity.
    confirmedNew: false,
  };
}