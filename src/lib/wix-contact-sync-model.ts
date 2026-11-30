/** Pure rules: match Wix staging investors to a fund's Harmonious investors and fill only blank contact and name fields. */
import { parseAddressParts } from "@/lib/address";

export type WixInv = { wixId: string; fullName: string | null; entityName: string | null; email: string | null; details: Record<string, unknown> };
export type HarmInv = { onboardingId: string; personId: string; firstName: string | null; lastName: string | null; profileName: string | null; person: Record<string, unknown> };
export type FieldFill = { field: string; label: string; value: string };
export type SyncRow = { onboardingId: string; personId: string; investor: string; wixId: string; fills: FieldFill[] };

const key = (s: unknown) => String(s ?? "").toLowerCase().replace(/\b(llc|lp|l\.p\.|inc|corp|corporation|ltd|the)\b/g, "").replace(/[^a-z0-9]/g, "");
const blank = (v: unknown) => v == null || String(v).trim() === "";

/** Extracts distinct addresses from Wix cells such as "one@x.com, two@x.com". */
export function wixEmails(value: unknown): string[] {
  const found = String(value ?? "").match(/[A-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Z0-9](?:[A-Z0-9-]{0,61}[A-Z0-9])?(?:\.[A-Z0-9](?:[A-Z0-9-]{0,61}[A-Z0-9])?)+/gi) ?? [];
  return [...new Set(found.map((email) => email.toLowerCase()))];
}

export function wixContact(w: WixInv) {
  const d = w.details ?? {};
  const emails = wixEmails(String(w.email || d["investorsEmail"] || ""));
  const email = emails[0] ?? "";
  const secondaryEmail = emails[1] ?? "";
  const digits = String(d["investorsPhone"] ?? "").replace(/\D/g, "");
  const phone = digits.length >= 7 ? digits : "";
  const raw = String(d["physicalAddress"] || d["mailingAddress"] || "").trim();
  const tokens = raw.split(",").map((t) => t.trim()).filter(Boolean);
  const last = tokens[tokens.length - 1] ?? "";
  const country = /^(usa|us|united states( of america)?)$/i.test(last) ? "United States" : "";
  const a = parseAddressParts(country ? tokens.slice(0, -1).join(", ") : raw);
  return { email, secondaryEmail, emails, phone, line1: a.addressLine1, line2: a.addressLine2, city: a.addressCity, region: a.addressState, postal: a.addressZip, country };
}

/** One Wix row per Harmonious investor, only when the match is unambiguous (email, exact person name, or entity name). */
export function matchInvestors(harm: HarmInv[], wix: WixInv[]): Map<string, WixInv> {
  const out = new Map<string, WixInv>();
  const used = new Set<string>();
  const uniq = (list: WixInv[]) => (list.length === 1 && !used.has(list[0]!.wixId) ? list[0]! : null);
  for (const h of harm) {
    const emails = [h.person["email"], h.person["secondary_email"]].map((value) => String(value ?? "").toLowerCase()).filter(Boolean);
    const name = key(`${h.firstName ?? ""}${h.lastName ?? ""}`);
    const prof = key(h.profileName);
    const hit = (emails.length > 0 && uniq(wix.filter((w) => wixContact(w).emails.some((email) => emails.includes(email)))))
      || (prof && uniq(wix.filter((w) => w.entityName && key(w.entityName) === prof)))
      || (name && uniq(wix.filter((w) => !w.entityName && key(w.fullName) === name)))
      || (prof && uniq(wix.filter((w) => !w.entityName && key(w.fullName) === prof)));
    if (hit) { out.set(h.onboardingId, hit); used.add(hit.wixId); }
  }
  return out;
}

/** Contact name from Wix: explicit first/last fields first, else a plain two-or-more word signer or person name. Joint names ("A/B", "A & B") are skipped. */
export function wixName(w: WixInv): { first: string; last: string } | null {
  const d = w.details ?? {};
  const clean = (v: unknown) => String(v ?? "").replace(/\s+/g, " ").trim();
  const first = clean(d["firstName"]), last = clean(d["lastName"]);
  if (first && last) return { first, last };
  const full = clean(d["entitySignatoryName"]) || (!w.entityName ? clean(w.fullName) : "");
  if (!full || /[\/&,]|\band\b/i.test(full)) return null;
  const parts = full.split(" ");
  if (parts.length < 2) return null;
  return { first: parts[0]!, last: parts.slice(1).join(" ") };
}

type ContactScalar = Exclude<keyof ReturnType<typeof wixContact>, "emails">;
const FIELDS: [string, string, ContactScalar][] = [
  ["email", "Email", "email"], ["secondary_email", "Secondary email", "secondaryEmail"], ["phone", "Phone", "phone"], ["address_line1", "Address", "line1"], ["address_line2", "Address line 2", "line2"],
  ["city", "City", "city"], ["region", "State / region", "region"], ["postal_code", "Postal code", "postal"], ["country", "Country", "country"],
];

/** Blank-only fills; an existing Harmonious value is never replaced. Address parts fill only when the whole address is empty. */
export function planSync(harm: HarmInv[], wix: WixInv[]): { rows: SyncRow[]; unmatchedHarmonious: string[]; unmatchedWix: string[] } {
  const m = matchInvestors(harm, wix);
  const rows: SyncRow[] = [];
  for (const h of harm) {
    const w = m.get(h.onboardingId); if (!w) continue;
    const c = wixContact(w);
    const addrEmpty = ["address_line1", "city", "region", "postal_code"].every((f) => blank(h.person[f]));
    const fills = FIELDS.filter(([f, , k]) => c[k] && blank(h.person[f]) && (!f.startsWith("address") && !["city", "region", "postal_code"].includes(f) || addrEmpty))
      .map(([f, label, k]) => ({ field: f, label, value: c[k] }));
    // Names fill only when both legal name parts are empty, so a partly entered name is never mixed with Wix.
    const n = wixName(w);
    if (n && blank(h.firstName) && blank(h.lastName)) {
      fills.unshift({ field: "legal_first_name", label: "First name", value: n.first }, { field: "legal_last_name", label: "Last name", value: n.last });
    }
    rows.push({ onboardingId: h.onboardingId, personId: h.personId, investor: h.profileName || `${h.firstName ?? ""} ${h.lastName ?? ""}`.trim() || "Investor", wixId: w.wixId, fills });
  }
  const matchedWix = new Set([...m.values()].map((w) => w.wixId));
  return {
    rows,
    unmatchedHarmonious: harm.filter((h) => !m.has(h.onboardingId)).map((h) => h.profileName || `${h.firstName ?? ""} ${h.lastName ?? ""}`.trim()),
    unmatchedWix: wix.filter((w) => !matchedWix.has(w.wixId)).map((w) => w.entityName || w.fullName || "(unnamed)"),
  };
}
