import { wixContact, wixName, type WixInv } from "@/lib/wix-contact-sync-model";

export type WixImportSource = WixInv & { committedCents: number; receivedCents: number };

/** Explicit allowlist: tax identifiers and verification/signature claims never enter the import. */
export const NAME_REVIEW = "Review the investor's first and last name before importing.";
export type ContactName = { first: string; last: string };

/** Suggests a contact person from an entity name like "ALEX BERNSTEIN HIPPO HEALTH HOLDING"; staff must confirm it. */
export function suggestContactName(entityName: string | null | undefined): ContactName | null {
  const words = (entityName ?? "").trim().split(/\s+/).filter((x) => /^[A-Za-z][A-Za-z'.-]*$/.test(x));
  if (words.length < 2) return null;
  const tc = (x: string) => x.charAt(0).toUpperCase() + x.slice(1).toLowerCase();
  return { first: tc(words[0]!), last: tc(words[1]!) };
}

/** Staff-confirmed contact name, used only when the source row has no name of its own. */
export function wixInvestorDraft(w: WixImportSource, offeringId: string, contactName?: ContactName) {
  const source = wixName(w);
  if (source && contactName) throw new Error("This investor already has a name in the source; import it as is.");
  const raw = source ?? (contactName && contactName.first.trim() && contactName.last.trim() && w.entityName?.trim() ? { first: contactName.first.trim(), last: contactName.last.trim() } : null);
  if (!raw) throw new Error(NAME_REVIEW);
  // Wix joint rows put both first names in one field ("Kyle, Jill" + "Tananbaum"): the first person is the contact, the account is joint.
  const firsts = raw.first.split(/\s*(?:,|&|\band\b|\/)\s*/i).map((x) => x.trim()).filter(Boolean);
  const joint = firsts.length === 2;
  if (firsts.length > 2) throw new Error(NAME_REVIEW);
  const name = { first: firsts[0] ?? raw.first, last: raw.last };
  if (!Number.isSafeInteger(w.committedCents) || w.committedCents < 0) throw new Error("Review the committed amount before importing.");
  if (!Number.isSafeInteger(w.receivedCents) || w.receivedCents < 0) throw new Error("Review the received amount before importing.");
  const c = wixContact(w);
  if (c.emails.length > 2) throw new Error("Review the additional email addresses before importing; each person can have a primary and one secondary email.");
  const entity = w.entityName?.trim();
  const trust = /\btrust\b/i.test(entity ?? "");
  return {
    offeringId,
    person: {
      firstName: name.first, lastName: name.last,
      ...(c.email ? { email: c.email } : {}), ...(c.secondaryEmail ? { secondaryEmail: c.secondaryEmail } : {}), ...(c.phone ? { phone: c.phone } : {}),
      ...(c.line1 ? { addressLine1: c.line1 } : {}), ...(c.line2 ? { addressLine2: c.line2 } : {}),
      ...(c.city ? { city: c.city } : {}), ...(c.region ? { region: c.region } : {}),
      ...(c.postal ? { postalCode: c.postal } : {}), ...(c.country ? { country: c.country } : {}),
    },
    profile: {
      type: entity ? (trust ? "trust" : "entity") : joint ? "joint" : "individual",
      ...(entity && !trust ? { subType: "other_entity" } : {}),
      legalName: entity || (joint ? `${firsts[0]} & ${firsts[1]} ${name.last}` : `${name.first} ${name.last}`),
    },
    investment: { amountCents: w.committedCents, commitmentCents: w.committedCents },
    allowPreLaunch: true, allowMissingEmail: true,
    // Existing possible people must be explicitly reviewed, never forced into a new identity.
    confirmedNew: false,
  };
}
export type WixSignedDoc = { url: string; fileName: string; ugdId: string };

/** Signed Fund Documents column: wix:document://v1/ugd/<id>.pdf/<name>. Only Wix's own PDF host is allowed. */
export function wixSignedDocs(details: Record<string, unknown>): WixSignedDoc[] {
  let raw: unknown = details["signedFundDocuments"];
  if (typeof raw === "string") { try { raw = JSON.parse(raw); } catch { raw = [raw]; } }
  const list = Array.isArray(raw) ? raw : raw ? [raw] : [];
  const out: WixSignedDoc[] = [];
  for (const v of list) {
    const m = typeof v === "string" ? v.match(/^wix:document:\/\/v1\/ugd\/([A-Za-z0-9_]+\.pdf)(?:\/([^#?]*))?/) : null;
    if (!m || out.some((d) => d.ugdId === m[1])) continue;
    const name = (m[2] ? decodeURIComponent(m[2]) : m[1]!).replace(/[^A-Za-z0-9._-]+/g, "_").slice(-120);
    out.push({ ugdId: m[1]!, url: `https://static.wixstatic.com/ugd/${m[1]}`, fileName: name.toLowerCase().endsWith(".pdf") ? name : `${name}.pdf` });
  }
  return out;
}

/** Wix records the submission time when the e-signed packet is created; falls back to today. */
export function wixSignedOn(details: Record<string, unknown>, today = new Date()): string {
  const d = new Date(String(details["_createdDate"] ?? ""));
  return (Number.isNaN(d.getTime()) || d > today ? today : d).toISOString().slice(0, 10);
}

/** Accepts only a real YYYY-MM-DD calendar date between 2000 and today; anything else means "not found". */
export function normalizeSignedDate(v: unknown, today = new Date()): string | null {
  if (typeof v !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return null;
  const d = new Date(`${v}T00:00:00Z`);
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== v || d.getUTCFullYear() < 2000 || d > today) return null;
  return v;
}

/** Labels a copied Wix signed file from its filename; anything unrecognized stays a subscription agreement. */
export function wixSignedDocKind(fileName: string): { kind: "subscription_agreement" | "operating_agreement"; title: string } {
  const n = fileName.toLowerCase().replace(/[^a-z0-9]+/g, " ");
  if (/\b(operating ?agreement|llc ?agreement|lloa|lpa|limited partnership agreement|partnership agreement)\b/.test(n) && !/subscription/.test(n))
    return { kind: "operating_agreement", title: "Operating / Partnership Agreement" };
  return { kind: "subscription_agreement", title: "Subscription Agreement" };
}

/** The document whose signature date counts: the first subscription agreement, never an operating agreement. */
export function wixSignedDateDoc<T extends { fileName: string }>(docs: T[]): T | undefined {
  return docs.find((d) => wixSignedDocKind(d.fileName).kind === "subscription_agreement");
}

/** Only explicitly named W-9/W-8 PDFs from Tax Documents; K-1s and unknown files are not tax certifications. */
export function wixTaxDocs(details: Record<string, unknown>): WixSignedDoc[] {
  let raw: unknown = details["taxDocuments"];
  if (typeof raw === "string") { try { raw = JSON.parse(raw); } catch { raw = [raw]; } }
  const list = Array.isArray(raw) ? raw : raw ? [raw] : [];
  const out: WixSignedDoc[] = [];
  for (const value of list) {
    if (typeof value !== "string") continue;
    try {
      for (const doc of wixSignedDocs({ signedFundDocuments: [value] })) {
        if (/(?:^|[^a-z0-9])w[ _-]?(?:9|8(?:[ _-]?ben(?:[ _-]?e)?|[ _-]?eci|[ _-]?exp|[ _-]?imy)?)(?=[ _.-]|$)/i.test(doc.fileName)
          && !/(?:^|[^a-z0-9])k[ _-]?1(?=[ _.-]|$)/i.test(doc.fileName) && !out.some((d) => d.ugdId === doc.ugdId)) out.push(doc);
      }
    } catch { /* An unreadable filename stays excluded; no document identity is guessed. */ }
  }
  return out;
}

export type WixTaxSelectionRow = { wixId: string; imported: boolean; taxDocs: number; taxCopied: boolean; taxCleanup?: boolean };
export function selectableWixTaxRows<T extends WixTaxSelectionRow>(rows: T[]): T[] {
  return rows.filter((r) => r.imported && r.taxDocs > 0 && (!r.taxCopied || r.taxCleanup));
}
