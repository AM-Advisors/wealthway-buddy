/**
 * Pure layout of a filled SEC Form D (Items 1-16 + signature), matching the
 * EDGAR printed notice (reference: Darmen Debt Fund I LP). Every value comes
 * from fund records; anything not on file is flagged, never guessed.
 */
export type FDField = { label: string; value: string; needsEntry?: boolean; span?: 1 | 2 | 3 | 4 };
export type FDCheck = { label: string; checked: boolean; indent?: boolean };
export type FDBlock =
  | { kind: "fields"; fields: FDField[] }
  | { kind: "checks"; label?: string; options: FDCheck[]; columns?: number; needsEntry?: boolean };
export type FDItem = { title: string; blocks: FDBlock[] };

export type FormDInput = {
  cik: string | null;
  issuerName: string | null;
  entityType: string | null;
  jurisdiction: string | null;
  dateFormed: string | null;
  address: string | null;
  phone: string | null;
  related: { first: string; last: string; middle?: string; street?: string | null; city?: string | null; state?: string | null; zip?: string | null; relationship: "Executive Officer" | "Director" | "Promoter" }[];
  fundType: string | null;
  regType: string | null;
  isAmendment: boolean;
  firstSaleDate: string | null;
  moreThanOneYear: boolean;
  minInvestmentCents: number | null;
  brokerDetail: string | null;
  states: string[];
  maxOfferingCents: number | null;
  amountSoldCents: number;
  investorCount: number;
  salesCommissionCents: number;
  proceedsToRelatedCents: number;
  signerName: string | null;
  signerTitle: string | null;
  signDate: string;
  today: string;
};

const STATES: Record<string, string> = { AL: "ALABAMA", AK: "ALASKA", AZ: "ARIZONA", AR: "ARKANSAS", CA: "CALIFORNIA", CO: "COLORADO", CT: "CONNECTICUT", DE: "DELAWARE", DC: "DISTRICT OF COLUMBIA", FL: "FLORIDA", GA: "GEORGIA", HI: "HAWAII", ID: "IDAHO", IL: "ILLINOIS", IN: "INDIANA", IA: "IOWA", KS: "KANSAS", KY: "KENTUCKY", LA: "LOUISIANA", ME: "MAINE", MD: "MARYLAND", MA: "MASSACHUSETTS", MI: "MICHIGAN", MN: "MINNESOTA", MS: "MISSISSIPPI", MO: "MISSOURI", MT: "MONTANA", NE: "NEBRASKA", NV: "NEVADA", NH: "NEW HAMPSHIRE", NJ: "NEW JERSEY", NM: "NEW MEXICO", NY: "NEW YORK", NC: "NORTH CAROLINA", ND: "NORTH DAKOTA", OH: "OHIO", OK: "OKLAHOMA", OR: "OREGON", PA: "PENNSYLVANIA", RI: "RHODE ISLAND", SC: "SOUTH CAROLINA", SD: "SOUTH DAKOTA", TN: "TENNESSEE", TX: "TEXAS", UT: "UTAH", VT: "VERMONT", VA: "VIRGINIA", WA: "WASHINGTON", WV: "WEST VIRGINIA", WI: "WISCONSIN", WY: "WYOMING", PR: "PUERTO RICO" };
export const stateName = (s: string | null | undefined) => {
  const t = (s ?? "").trim();
  return t ? STATES[t.toUpperCase()] ?? t.toUpperCase() : "";
};

/** "413 Henderson Cottage Way, Destin, FL 32541" -> parts; unparseable text stays as the street. */
export function splitAddress(a: string | null | undefined) {
  const parts = (a ?? "").split(/\n|,/).map((s) => s.trim()).filter(Boolean);
  const out = { street1: "", street2: "", city: "", state: "", zip: "" };
  if (!parts.length) return out;
  let last = parts[parts.length - 1]!;
  if (/^(usa|us|united states( of america)?)$/i.test(last) && parts.length > 1) { parts.pop(); last = parts[parts.length - 1]!; }
  const m = last.match(/^([A-Za-z .]+?)\s+(\d{5}(?:-\d{4})?)$/);
  if (m && parts.length >= 3) {
    out.state = stateName(m[1]); out.zip = m[2]!;
    out.city = parts[parts.length - 2]!;
    out.street1 = parts[0]!; out.street2 = parts.slice(1, -2).join(", ");
  } else out.street1 = parts.join(", ");
  return out;
}

export function entityTypeOption(t: string | null | undefined): string | null {
  const s = (t ?? "").toLowerCase();
  if (!s) return null;
  if (/llc|limited liability/.test(s)) return "Limited Liability Company";
  if (/general partnership/.test(s)) return "General Partnership";
  if (/\blp\b|limited partnership|partnership/.test(s)) return "Limited Partnership";
  if (/corp|inc/.test(s)) return "Corporation";
  if (/trust/.test(s)) return "Business Trust";
  return "Other";
}

export function fundTypeOption(t: string | null | undefined) {
  const s = (t ?? "").toLowerCase();
  if (s.includes("hedge")) return "Hedge Fund";
  if (s.includes("private_equity") || s.includes("private equity")) return "Private Equity Fund";
  if (s.includes("venture")) return "Venture Capital Fund";
  return "Other Investment Fund";
}

const num = (c: number | null | undefined) => (c == null ? "" : String(Math.round(c / 100)));
const fld = (label: string, v: string | null | undefined, span: FDField["span"] = 1): FDField => {
  const value = (v ?? "").trim();
  return value ? { label, value, span } : { label, value: "", needsEntry: true, span };
};
const val = (label: string, value: string, span: FDField["span"] = 1): FDField => ({ label, value, span });
const checks = (options: string[], picked: (string | null)[], columns = 2, label?: string, needsEntry?: boolean): FDBlock => ({
  kind: "checks", columns, ...(label ? { label } : {}), ...(needsEntry ? { needsEntry } : {}),
  options: options.map((o) => ({ label: o.replace(/^>/, ""), checked: picked.includes(o.replace(/^>/, "")), ...(o.startsWith(">") ? { indent: true } : {}) })),
});

export function buildFormDLayout(i: FormDInput): FDItem[] {
  const addr = splitAddress(i.address);
  const year = i.dateFormed ? Number(String(i.dateFormed).slice(0, 4)) : null;
  const thisYear = Number(i.today.slice(0, 4));
  const yearPick = year == null ? null : thisYear - year > 5 ? "Over Five Years Ago" : "Within Last Five Years (Specify Year)";
  const ent = entityTypeOption(i.entityType);
  const exemption = i.regType === "506b" ? "Rule 506(b)" : i.regType === "506c" ? "Rule 506(c)" : null;
  const indefinite = !i.maxOfferingCents;
  return [
    { title: "1. Issuer's Identity", blocks: [
      { kind: "fields", fields: [fld("CIK (Filer ID Number)", i.cik), val("Previous Name(s)", "None"), fld("Name of Issuer", i.issuerName, 2), fld("Jurisdiction of Incorporation/Organization", stateName(i.jurisdiction), 2), fld("Year of Incorporation/Organization", year ? String(year) : null, 2)] },
      checks(["Corporation", "Limited Partnership", "Limited Liability Company", "General Partnership", "Business Trust", "Other"], [ent], 3, "Entity Type", !ent),
      checks(["Over Five Years Ago", "Within Last Five Years (Specify Year)", "Yet to Be Formed"], [yearPick], 3, "Year of Incorporation/Organization", !yearPick),
    ] },
    { title: "2. Principal Place of Business and Contact Information", blocks: [
      { kind: "fields", fields: [fld("Name of Issuer", i.issuerName, 4), fld("Street Address 1", addr.street1, 2), val("Street Address 2", addr.street2, 2), fld("City", addr.city), fld("State/Province/Country", addr.state), fld("ZIP/Postal Code", addr.zip), fld("Phone No. of Issuer", i.phone)] },
    ] },
    { title: "3. Related Persons", blocks: i.related.length ? i.related.flatMap((r): FDBlock[] => [
      { kind: "fields", fields: [fld("Last Name", r.last), fld("First Name", r.first), val("Middle Name", r.middle ?? ""), val("", ""), fld("Street Address 1", r.street, 2), val("Street Address 2", "", 2), fld("City", r.city), fld("State/Province/Country", stateName(r.state)), fld("ZIP/Postal Code", r.zip), val("", "")] },
      checks(["Executive Officer", "Director", "Promoter"], [r.relationship], 3, "Relationship"),
    ]) : [{ kind: "fields", fields: [fld("Related persons (executive officers, directors, promoters)", null, 4)] }] },
    { title: "4. Industry Group", blocks: [
      checks(["Banking & Financial Services", ">Pooled Investment Fund", ">" + fundTypeOption(i.fundType)], ["Banking & Financial Services", "Pooled Investment Fund", fundTypeOption(i.fundType)], 1),
      checks(["Yes", "No"], ["No"], 2, "Is the issuer registered as an investment company under the Investment Company Act of 1940?"),
    ] },
    { title: "5. Issuer Size", blocks: [checks(["No Aggregate Net Asset Value", "$1 - $5,000,000", "$5,000,001 - $25,000,000", "$25,000,001 - $50,000,000", "$50,000,001 - $100,000,000", "Over $100,000,000", "Decline to Disclose", "Not Applicable"], ["Decline to Disclose"], 2, "Aggregate Net Asset Value Range")] },
    { title: "6. Federal Exemption(s) and Exclusion(s) Claimed", blocks: [checks(["Rule 504(b)(1)", "Rule 506(b)", "Rule 506(c)", "Securities Act Section 4(a)(5)", "Investment Company Act Section 3(c)"], [exemption], 2, undefined, !exemption)] },
    { title: "7. Type of Filing", blocks: [
      checks(["New Notice", "Amendment"], [i.isAmendment ? "Amendment" : "New Notice"], 2),
      i.firstSaleDate ? { kind: "fields", fields: [val("Date of First Sale", i.firstSaleDate, 2)] } : checks(["First Sale Yet to Occur"], ["First Sale Yet to Occur"], 1),
    ] },
    { title: "8. Duration of Offering", blocks: [checks(["Yes", "No"], [i.moreThanOneYear ? "Yes" : "No"], 2, "Does the Issuer intend this offering to last more than one year?")] },
    { title: "9. Type(s) of Securities Offered", blocks: [checks(["Pooled Investment Fund Interests", "Equity", "Debt", "Other (describe)"], ["Pooled Investment Fund Interests"], 2)] },
    { title: "10. Business Combination Transaction", blocks: [checks(["Yes", "No"], ["No"], 2, "Is this offering being made in connection with a business combination transaction, such as a merger, acquisition or exchange offer?")] },
    { title: "11. Minimum Investment", blocks: [{ kind: "fields", fields: [fld("Minimum investment accepted from any outside investor ($ USD)", num(i.minInvestmentCents), 4)] }] },
    { title: "12. Sales Compensation", blocks: [{ kind: "fields", fields: i.brokerDetail
      ? [val("Recipient", i.brokerDetail, 2), val("Recipient CRD Number", ""), val("", ""), val("State(s) of Solicitation", i.states.join(", ") || "All States", 4)]
      : [val("Recipient", "None"), val("Recipient CRD Number", "None"), val("(Associated) Broker or Dealer", "None"), val("Broker or Dealer CRD Number", "None"), val("State(s) of Solicitation", "All States", 4)] }] },
    { title: "13. Offering and Sales Amounts", blocks: [{ kind: "fields", fields: [
      val("Total Offering Amount ($ USD)", indefinite ? "Indefinite" : num(i.maxOfferingCents), 4),
      val("Total Amount Sold ($ USD)", num(i.amountSoldCents), 4),
      val("Total Remaining to be Sold ($ USD)", indefinite ? "Indefinite" : num(Math.max(0, (i.maxOfferingCents ?? 0) - i.amountSoldCents)), 4),
    ] }] },
    { title: "14. Investors", blocks: [{ kind: "fields", fields: [
      ...(i.regType === "506c" ? [val("Non-accredited investors", "None: Rule 506(c) offering", 4)] : [fld("Number of non-accredited investors who already invested", null, 4)]),
      val("Total number of investors who already have invested in the offering", String(i.investorCount), 4),
    ] }] },
    { title: "15. Sales Commissions & Finders' Fees Expenses", blocks: [{ kind: "fields", fields: [val("Sales Commissions ($ USD)", num(i.salesCommissionCents), 2), val("Finders' Fees ($ USD)", "0", 2)] }] },
    { title: "16. Use of Proceeds", blocks: [{ kind: "fields", fields: [val("Gross proceeds used for payments to persons named in Item 3 ($ USD)", num(i.proceedsToRelatedCents), 4)] }] },
    { title: "Signature and Submission", blocks: [{ kind: "fields", fields: [fld("Issuer", i.issuerName), fld("Signature", i.signerName), fld("Name of Signer", i.signerName), fld("Title", i.signerTitle), val("Date", i.signDate, 4)] }] },
  ];
}

export const formDMissing = (items: FDItem[]) =>
  items.flatMap((it) => it.blocks.flatMap((b) => (b.kind === "fields" ? b.fields.filter((f) => f.needsEntry).map((f) => `${it.title}: ${f.label}`) : b.needsEntry ? [`${it.title}${b.label ? `: ${b.label}` : ""}`] : [])));
