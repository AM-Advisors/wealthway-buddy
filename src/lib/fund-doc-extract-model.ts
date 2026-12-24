/**
 * Fund Setup AI reader: pure rules. The AI returns raw text per field with the page it
 * came from; this module normalizes values, redacts numbers that must never be read by AI,
 * merges readings across documents (flagging disagreements) and compares with current setup.
 * Nothing here saves; every value needs an explicit person's Approve or Update.
 */
/**
 * Most documents one AI read run takes. Each document gets its own read (two at a time,
 * 10 MB each), and every detail it suggests still needs a person's Approve, Update or Deny,
 * so the cap bounds both the run and the review list. Set at 30 on 2026-12-11.
 */
export const FUND_DOC_MAX_FILES = 30;
/** Largest single file the setup reader takes; PDFs over one AI part are split by pages. */
export const SETUP_FILE_MAX_BYTES = 25 * 1024 * 1024;
/** Largest part sent in one AI read. */
export const SETUP_PART_MAX_BYTES = 9 * 1024 * 1024;

export type FundFieldKind = "text" | "cents" | "percent" | "date" | "months" | "fye" | "cik" | "secret";
export type FundFieldGroup = "details" | "fees" | "tax" | "banking" | "questions" | "sec";
/** How a field saves: through existing setup savers, or reference only (shown, never saved here). */
export type FundFieldTarget = "legal_name" | "offering" | "address" | "setup" | "economics" | "regulatory" | "secure" | "signatory" | "client" | "reference";

export const FUND_FIELDS = [
  { key: "legalName", label: "Legal name", group: "details", kind: "text", target: "legal_name" },
  { key: "gpName", label: "GP or manager", group: "details", kind: "text", target: "offering" },
  { key: "signatoryName", label: "Signatory", group: "details", kind: "text", target: "signatory" },
  { key: "signatoryEmail", label: "Signatory email", group: "details", kind: "text", target: "reference" },
  { key: "clientName", label: "Client (managing company)", group: "details", kind: "text", target: "client" },
  { key: "clientContactEmail", label: "Client main contact email", group: "details", kind: "text", target: "reference" },
  { key: "signatoryTitle", label: "Signatory title", group: "details", kind: "text", target: "offering" },
  { key: "entityType", label: "Entity type", group: "details", kind: "text", target: "offering" },
  { key: "seriesMaster", label: "Series LLC master", group: "details", kind: "text", target: "reference" },
  { key: "jurisdiction", label: "State formed", group: "details", kind: "text", target: "offering" },
  { key: "formationDate", label: "Formation date", group: "details", kind: "date", target: "offering" },
  { key: "registeredAgent", label: "Registered agent", group: "details", kind: "text", target: "offering" },
  { key: "principalAddress", label: "Principal address", group: "details", kind: "text", target: "offering" },
  { key: "addressLine1", label: "Address line 1", group: "details", kind: "text", target: "address" },
  { key: "addressLine2", label: "Address line 2", group: "details", kind: "text", target: "address" },
  { key: "addressCity", label: "City", group: "details", kind: "text", target: "address" },
  { key: "addressState", label: "State (address)", group: "details", kind: "text", target: "address" },
  { key: "addressZip", label: "ZIP code", group: "details", kind: "text", target: "address" },
  { key: "arbitrationCity", label: "Arbitration city", group: "details", kind: "text", target: "offering" },
  { key: "arbitrationState", label: "Arbitration state", group: "details", kind: "text", target: "offering" },
  { key: "fiscalYearEnd", label: "Fiscal year end (MM-DD)", group: "details", kind: "fye", target: "setup" },
  { key: "fundTermMonths", label: "Fund term (months)", group: "details", kind: "months", target: "setup" },
  { key: "investmentPeriodMonths", label: "Investment period (months)", group: "details", kind: "months", target: "setup" },
  { key: "targetRaiseCents", label: "Target raise", group: "details", kind: "cents", target: "offering" },
  { key: "maxOfferingCents", label: "Maximum offering", group: "details", kind: "cents", target: "offering" },
  { key: "minInvestmentCents", label: "Minimum investment", group: "details", kind: "cents", target: "offering" },
  { key: "managementFeePercent", label: "Management fee (%)", group: "fees", kind: "percent", target: "economics" },
  { key: "carryPercent", label: "Carried interest (%)", group: "fees", kind: "percent", target: "economics" },
  { key: "preferredReturnPercent", label: "Preferred return (%)", group: "fees", kind: "percent", target: "economics" },
  { key: "distributionFrequency", label: "Distribution frequency", group: "fees", kind: "text", target: "economics" },
  { key: "orgExpenseTreatment", label: "Organizational expenses", group: "fees", kind: "text", target: "economics" },
  { key: "classesSummary", label: "Classes and amount ranges", group: "fees", kind: "text", target: "reference" },
  { key: "einLetterName", label: "Name on EIN letter", group: "tax", kind: "text", target: "reference" },
  { key: "einNumber", label: "Fund EIN", group: "tax", kind: "secret", target: "secure" },
  { key: "bankRoutingNumber", label: "Routing number", group: "banking", kind: "secret", target: "reference" },
  { key: "bankAccountNumber", label: "Account number", group: "banking", kind: "secret", target: "reference" },
  { key: "bankName", label: "Bank name", group: "banking", kind: "text", target: "reference" },
  { key: "beneficiaryName", label: "Wire beneficiary", group: "banking", kind: "text", target: "reference" },
  { key: "bankAddress", label: "Bank address", group: "banking", kind: "text", target: "reference" },
  { key: "beneficiaryAddress", label: "Beneficiary address", group: "banking", kind: "text", target: "reference" },
  { key: "statementPeriodEnd", label: "Statement period end", group: "banking", kind: "date", target: "reference" },
  { key: "statementEndingBalanceCents", label: "Statement ending balance", group: "banking", kind: "cents", target: "reference" },
  { key: "investorEligibility", label: "Investor eligibility", group: "questions", kind: "text", target: "reference" },
  { key: "cik", label: "SEC CIK number", group: "sec", kind: "cik", target: "regulatory" },
  { key: "firstSaleDate", label: "Date of first sale", group: "sec", kind: "date", target: "regulatory" },
  { key: "secFileNumber", label: "SEC file number", group: "sec", kind: "text", target: "reference" },
  { key: "formDFilingDate", label: "Form D filing date", group: "sec", kind: "date", target: "reference" },
  { key: "formDFilingType", label: "Original or amendment", group: "sec", kind: "text", target: "reference" },
  { key: "exemption", label: "Exemption claimed", group: "sec", kind: "text", target: "reference" },
  { key: "amountSoldCents", label: "Amount sold", group: "sec", kind: "cents", target: "reference" },
  { key: "amountRemainingCents", label: "Amount remaining", group: "sec", kind: "cents", target: "reference" },
  { key: "investorCounts", label: "Investors (accredited / non-accredited)", group: "sec", kind: "text", target: "reference" },
  { key: "relatedPersons", label: "Related persons", group: "sec", kind: "text", target: "reference" },
  { key: "salesCommissions", label: "Sales commissions and finder's fees", group: "sec", kind: "text", target: "reference" },
  { key: "blueSkyStates", label: "State notice filings", group: "sec", kind: "text", target: "reference" },
] as const satisfies ReadonlyArray<{ key: string; label: string; group: FundFieldGroup; kind: FundFieldKind; target: FundFieldTarget }>;

export type FundFieldKey = (typeof FUND_FIELDS)[number]["key"];
export const FUND_FIELD_KEYS = FUND_FIELDS.map((f) => f.key) as FundFieldKey[];
export const fundField = (k: string) => FUND_FIELDS.find((f) => f.key === k) ?? null;
export const GROUP_LABEL: Record<FundFieldGroup, string> = { details: "Fund details", fees: "Fees and terms", tax: "Tax", banking: "Banking", questions: "Investor questions", sec: "SEC filings" };

export const DOC_KINDS = ["operating_agreement", "subscription_agreement", "ppm", "side_letter", "ein_letter", "ss4", "wire_instructions", "formation_certificate", "term_sheet", "questionnaire", "form_d", "form_id", "blue_sky_notice", "close_sheet", "bank_statement", "other"] as const;
export type FundDocKind = (typeof DOC_KINDS)[number];
export const DOC_KIND_LABEL: Record<FundDocKind, string> = {
  operating_agreement: "Operating Agreement", subscription_agreement: "Subscription Agreement", ppm: "PPM", side_letter: "Side letter",
  ein_letter: "EIN letter", ss4: "SS-4", wire_instructions: "Wire instructions", formation_certificate: "Formation certificate", term_sheet: "Term sheet", questionnaire: "Investor questionnaire", form_d: "Form D", form_id: "Form ID / EDGAR access", blue_sky_notice: "State notice filing", close_sheet: "Close sheet", bank_statement: "Bank statement", other: "Other",
};
/** Fund Documents categories a reading can be added to (others are filed on their own steps). */
export type FilingTarget =
  | { kind: "documents"; category: "operating_agreement" | "subscription_agreement" | "ppm" | "other"; label: string; tab: "documents" }
  | { kind: "formation"; label: string; tab: "setup" }
  | { kind: "restricted"; docType: "ein_letter" | "ss4" | "wire_instructions"; label: string; tab: "setup" | "money" }
  | { kind: "compliance"; label: string; tab: "regulatory" }
  | { kind: "close"; label: string; tab: "closes" }
  | { kind: "statement"; label: string; tab: "money" };
/** A file named as a close sheet is always a close, whatever the AI guessed. */
export function isCloseSheetName(name: string): boolean {
  return /clos(e|ing)[\s_\-.]*(sheet|statement|memo|summary)/i.test(name);
}
/** Where the reader files each recognized document: the place staff already use for it. */
export function filingTargetFor(kind: FundDocKind): FilingTarget {
  const cat = documentCategoryFor(kind);
  if (cat) return { kind: "documents", category: cat, label: "Documents", tab: "documents" };
  if (kind === "formation_certificate") return { kind: "formation", label: "Details → Formation", tab: "setup" };
  if (kind === "ein_letter" || kind === "ss4") return { kind: "restricted", docType: kind, label: "Details → Tax", tab: "setup" };
  if (kind === "wire_instructions") return { kind: "restricted", docType: "wire_instructions", label: "Money → Accounts & wires", tab: "money" };
  if (kind === "bank_statement") return { kind: "statement", label: "Money → Bank statements", tab: "money" };
  if (kind === "close_sheet") return { kind: "close", label: "Close → saved as a draft close", tab: "closes" };
  if (kind === "form_d" || kind === "form_id" || kind === "blue_sky_notice") return { kind: "compliance", label: "Compliance → Filings & records", tab: "regulatory" };
  return { kind: "documents", category: "other", label: "Documents", tab: "documents" };
}
/** Documents whose questions or eligibility terms can become draft investor questions once filed. */
export const QUESTION_SOURCE_KINDS: readonly FundDocKind[] = ["questionnaire", "subscription_agreement", "ppm", "operating_agreement"];

export function documentCategoryFor(kind: FundDocKind): "operating_agreement" | "subscription_agreement" | "ppm" | "other" | null {
  if (kind === "operating_agreement" || kind === "subscription_agreement" || kind === "ppm") return kind;
  if (kind === "side_letter" || kind === "term_sheet" || kind === "questionnaire") return "other";
  return null;
}

const fieldSchema = { type: "object", additionalProperties: false, required: ["value", "page"], properties: { value: { type: ["string", "null"] }, page: { type: ["integer", "null"] } } };
export const FUND_EXTRACT_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["documentKind", "fields", "notes"],
  properties: {
    documentKind: { type: "string", enum: [...DOC_KINDS] },
    fields: { type: "object", additionalProperties: false, required: FUND_FIELD_KEYS, properties: Object.fromEntries(FUND_FIELD_KEYS.map((k) => [k, fieldSchema])) },
    notes: { type: "array", items: { type: "string" } },
  },
} as const;

export const FUND_EXTRACT_INSTRUCTIONS = [
  "You read private fund documents (operating agreements, LLOAs, PPMs, subscription agreements, side letters, EIN letters, SS-4s, wire instructions, formation certificates, term sheets, investor questionnaires, SEC Form D and Form D/A filings, Form ID or EDGAR access confirmations, state Blue Sky notice filings, close sheets summarizing an investor closing, bank statements) to help set up a fund.",
  "For each field return the value exactly as the document states it and the page number it appears on. Use null when the document does not state it. Never guess.",
  "Money: write the dollar amount, e.g. 250000. Percentages: write the number, e.g. 0.25 for 0.25%. Dates: YYYY-MM-DD. Fiscal year end: MM-DD. Terms and periods: number of months.",
  "managementFeePercent, carryPercent, preferredReturnPercent: the fund's default terms. If classes differ, summarize each class with its fee, carry and amount range in classesSummary.",
  "legalName, gpName, entityType, jurisdiction and signatory fields describe the fund or SPV being set up (the issuer, e.g. 'X SPV, a series of Y Master LLC'), never a portfolio company the fund invests in. In a term sheet, purchase agreement or stock certificate for a company the fund buys into, leave these fields null and mention the company in notes.",
  "registeredAgent is the fund's registered agent when named. principalAddress and addressLine1, addressLine2, addressCity, addressState, addressZip describe the fund's principal business address, never a bank, investor, registered agent or portfolio company's address. Return the printed address components separately as well as the full address; leave absent components null. jurisdiction is the state of formation, not the address state.",
  "investorEligibility: who may invest, e.g. 'Accredited investors only' or 'Qualified purchasers'.",
  "SEC filings: cik is the issuer's CIK (it is public, return it). firstSaleDate is the Form D 'Date of First Sale'. formDFilingType: 'Original' or 'Amendment'. exemption: the rule claimed, e.g. 'Rule 506(b)'. amountSoldCents and amountRemainingCents: dollar amounts. investorCounts: e.g. '12 accredited, 0 non-accredited'. relatedPersons: 'Name (role)' separated by semicolons. blueSkyStates: state codes filed.",
  "Photos: if a page is blurry, cut off, rotated or too dark to read, add a note starting 'Retake this photo:' saying what is unreadable.",
  "einNumber: the fund's own EIN (from an EIN letter, SS-4 or W-9). bankRoutingNumber and bankAccountNumber: the fund's receiving account from wire instructions, digits only. Return these only in those fields. A bank statement is the fund's own account: bankName, beneficiaryName (account holder), bankAccountNumber, bankRoutingNumber when printed, statementPeriodEnd and statementEndingBalanceCents.",
  "signatoryName, signatoryTitle, signatoryEmail: the person who signs for the fund, as printed in its signature block. clientName: the managing company or GP entity that runs the fund (e.g. 'Y Capital Management LLC'), never the fund itself, an investor or a portfolio company. clientContactEmail: that company's main contact email when printed.",
  "bankName, beneficiaryName, bankAddress and beneficiaryAddress: the receiving bank's name and address and the fund receiving account's name and beneficiary address, only when stated. Never substitute an investor's sending account or guess missing banking details.",
  "NEVER return SSNs, ITINs, dates of birth, ID numbers, or any person's tax ID, and never put any account, routing or tax number in another field or in notes.",
  "notes: short plain-English points a reviewer should know, such as two values that disagree inside the document. No numbers that are listed as forbidden.",
].join("\n");

export type FieldReading = { value: string | null; page: number | null };
export type FundDocReading = { documentKind: FundDocKind; fields: Partial<Record<FundFieldKey, FieldReading>>; notes: string[] };

/** Long digit runs (account, routing, EIN, SSN) are removed from any text the AI returns. */
export function redactNumbers(s: string): string {
  return s
    .replace(/\b\d{2}-\d{7}\b/g, "[removed]")
    .replace(/\b\d{3}-\d{2}-\d{4}\b/g, "[removed]")
    .replace(/(?<![\d.,$])\d{8,}(?![\d.,])/g, "[removed]");
}

const MONTHS: Record<string, string> = { jan: "01", feb: "02", mar: "03", apr: "04", may: "05", jun: "06", jul: "07", aug: "08", sep: "09", oct: "10", nov: "11", dec: "12" };

/** Turns raw text into the stored form for a field kind, or null when it cannot be read reliably. */
export function normalizeFieldValue(kind: FundFieldKind, raw: string | null | undefined): string | null {
  const s = String(raw ?? "").trim();
  if (!s) return null;
  switch (kind) {
    case "cents": {
      const m = s.replace(/[$,\s]/g, "").match(/^(\d+(?:\.\d+)?)(k|m|million|thousand)?$/i);
      if (!m) return null;
      const mult = /^m/i.test(m[2] ?? "") ? 1_000_000 : /^(k|thousand)/i.test(m[2] ?? "") ? 1_000 : 1;
      return String(Math.round(Number(m[1]) * mult * 100));
    }
    case "percent": {
      const m = s.replace(/[%\s]/g, "").match(/^(\d*\.?\d+)$/);
      if (!m) return null;
      const n = Number(m[1]);
      return n >= 0 && n <= 100 ? String(n) : null;
    }
    case "date": {
      const iso = s.match(/^(\d{4})-(\d{2})-(\d{2})$/);
      if (iso) return s;
      const us = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
      if (us) return `${us[3]}-${us[1]!.padStart(2, "0")}-${us[2]!.padStart(2, "0")}`;
      const t = Date.parse(s);
      return Number.isFinite(t) ? new Date(t).toISOString().slice(0, 10) : null;
    }
    case "months": {
      const m = s.match(/(\d+(?:\.\d+)?)\s*(year|yr|month|mo)?/i);
      if (!m) return null;
      const n = Number(m[1]) * (/^y/i.test(m[2] ?? "") ? 12 : 1);
      return Number.isInteger(n) && n >= 0 && n <= 600 ? String(n) : null;
    }
    case "fye": {
      const mmdd = s.match(/^(\d{1,2})[-/](\d{1,2})$/);
      if (mmdd) return `${mmdd[1]!.padStart(2, "0")}-${mmdd[2]!.padStart(2, "0")}`;
      const word = s.toLowerCase().match(/(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+(\d{1,2})/);
      return word ? `${MONTHS[word[1]!]}-${word[2]!.padStart(2, "0")}` : null;
    }
    case "secret": {
      const d = s.replace(/[\s-]/g, "");
      return /^\d{6,17}$/.test(d) ? d : null;
    }
    case "cik": {
      const d = s.replace(/\D/g, "");
      return d.length >= 1 && d.length <= 10 && /^\d{1,10}$/.test(s.replace(/[\s-]/g, "").replace(/^cik:?/i, "")) ? d.padStart(10, "0") : null;
    }
    default: {
      const t = redactNumbers(s).replace(/\s+/g, " ").slice(0, 500);
      return t && t !== "[removed]" ? t : null;
    }
  }
}

export function normalizeFundReading(raw: any): FundDocReading {
  const kind = (DOC_KINDS as readonly string[]).includes(raw?.documentKind) ? (raw.documentKind as FundDocKind) : "other";
  const fields: FundDocReading["fields"] = {};
  for (const f of FUND_FIELDS) {
    const r = raw?.fields?.[f.key];
    const value = normalizeFieldValue(f.kind, r?.value);
    if (value != null) fields[f.key] = { value, page: Number.isInteger(r?.page) && r.page > 0 ? r.page : null };
  }
  const notes = (Array.isArray(raw?.notes) ? raw.notes : []).map((n: unknown) => redactNumbers(String(n ?? "")).trim().slice(0, 300)).filter(Boolean).slice(0, 10);
  return { documentKind: kind, fields, notes };
}

export type Source = { fileName: string; page: number | null };
export type Candidate = { value: string; sources: Source[] };
export type FieldStatus = "matches" | "suggested" | "conflict" | "reference";
export type FieldRow = { key: FundFieldKey; label: string; group: FundFieldGroup; kind: FundFieldKind; target: FundFieldTarget; current: string | null; candidates: Candidate[]; status: FieldStatus };

const same = (kind: FundFieldKind, a: string | null, b: string | null) => {
  if (a == null || b == null) return a === b;
  if (kind === "text") return a.trim().toLowerCase().replace(/[.,]/g, "") === b.trim().toLowerCase().replace(/[.,]/g, "");
  if (kind === "percent" || kind === "cents" || kind === "months") return Number(a) === Number(b);
  return a === b;
};

/** Combines readings of several documents; different values for one field become a conflict. */
export function mergeFundReadings(readings: Array<{ fileName: string; reading: FundDocReading }>, current: Partial<Record<FundFieldKey, string | null>>): FieldRow[] {
  const rows: FieldRow[] = [];
  for (const f of FUND_FIELDS) {
    const candidates: Candidate[] = [];
    for (const { fileName, reading } of readings) {
      const r = reading.fields[f.key];
      if (!r?.value) continue;
      const hit = candidates.find((c) => same(f.kind, c.value, r.value));
      if (hit) hit.sources.push({ fileName, page: r.page });
      else candidates.push({ value: r.value, sources: [{ fileName, page: r.page }] });
    }
    if (!candidates.length) continue;
    const cur = current[f.key] ?? null;
    const status: FieldStatus = f.target === "reference" ? "reference"
      : candidates.length > 1 ? "conflict"
      : same(f.kind, candidates[0]!.value, cur) ? "matches" : "suggested";
    rows.push({ key: f.key, label: f.label, group: f.group, kind: f.kind, target: f.target, current: cur, candidates, status });
  }
  return rows;
}

/** Readable value for screens: cents as dollars, percent with %. */
export function displayFieldValue(kind: FundFieldKind, v: string | null): string {
  if (v == null || v === "") return "Not set";
  if (kind === "secret") return `•••• ${v.slice(-4)}`;
  if (kind === "cents") return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 }).format(Number(v) / 100);
  if (kind === "percent") return `${v}%`;
  return v;
}

/** Secure comparison values are masked before leaving the authorized server reader. */
export function fundSetupComparisonDetails(ein: string | null, wire: Record<string, unknown>): Partial<Record<FundFieldKey, string | null>> {
  const text = (v: unknown) => typeof v === "string" && v.trim() ? v.trim() : null;
  const masked = (v: unknown) => { const s = text(v); return s ? `•••• ${s.slice(-4)}` : null; };
  return {
    einNumber: masked(ein), bankName: text(wire["bank_name"]), beneficiaryName: text(wire["account_name"]),
    bankAddress: text(wire["bank_address"]), beneficiaryAddress: text(wire["beneficiary_address"]),
    bankRoutingNumber: masked(wire["routing_number"]), bankAccountNumber: masked(wire["account_number"]),
  };
}
/** Value to type in the Update box (dollars for money). */
export function editableFieldValue(kind: FundFieldKind, v: string | null): string {
  if (v == null) return "";
  return kind === "cents" ? String(Number(v) / 100) : v;
}

/** Saved setup details that no document supplied and Setup still lacks, so the reviewer knows what is left. */
export function missingFundDetails(rows: FieldRow[], current: Partial<Record<FundFieldKey, string | null>>): string[] {
  const found = new Set(rows.map((r) => r.key));
  return FUND_FIELDS.filter((f) => f.target !== "reference" && f.target !== "regulatory" && f.target !== "address" && !found.has(f.key) && (current[f.key] ?? null) == null).map((f) => f.label);
}

/** Combines readings of parts of one document: first value per field wins, pages shifted by each part's start. */
export function combinePartReadings(parts: Array<{ reading: FundDocReading; pageOffset: number }>): FundDocReading {
  const fields: FundDocReading["fields"] = {};
  const notes: string[] = [];
  for (const { reading, pageOffset } of parts) {
    for (const [k, r] of Object.entries(reading.fields) as Array<[FundFieldKey, FieldReading]>) {
      if (!fields[k] && r?.value) fields[k] = { value: r.value, page: r.page == null ? null : r.page + pageOffset };
    }
    notes.push(...reading.notes);
  }
  const kind = parts.find((p) => p.reading.documentKind !== "other")?.reading.documentKind ?? "other";
  return { documentKind: kind, fields, notes: notes.slice(0, 10) };
}

/** Money amounts that contradict the fund's other figures; flagged rows need a person to look before approving. */
export function amountSanityFlags(rows: FieldRow[], current: Partial<Record<FundFieldKey, string | null>>): Partial<Record<FundFieldKey, string>> {
  const val = (k: FundFieldKey) => { const r = rows.find((x) => x.key === k); const v = r && r.candidates.length === 1 ? r.candidates[0]!.value : current[k] ?? null; return v == null ? null : Number(v); };
  const min = val("minInvestmentCents"), max = val("maxOfferingCents"), target = val("targetRaiseCents");
  const out: Partial<Record<FundFieldKey, string>> = {};
  const cap = max ?? target;
  if (min != null && cap != null && min > cap) out.minInvestmentCents = "Check this amount: the minimum is larger than the offering.";
  else if (min != null && min > 1_000_000_000) out.minInvestmentCents = "Check this amount: a minimum over $10,000,000 is unusual.";
  if (target != null && max != null && target > max) out.targetRaiseCents = "Check this amount: the target is larger than the maximum offering.";
  return out;
}
