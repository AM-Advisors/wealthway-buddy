/**
 * Company check for investors that are companies, funds or trusts with their own tax ID.
 * Pure rules only: where to look a company up, which registry candidate is safe to pick
 * without a person choosing, and the plain view of a result that reviewers read.
 * A result is evidence. Nothing here approves a company check.
 */

export type CheckMethod = "lookup" | "link" | "attached";
export type CheckStatus =
  | "queued" | "candidates" | "pending" | "resolved" | "no_match"
  | "sending" | "sent" | "in_progress" | "in_review" | "finished" | "declined" | "expired" | "failed";

const str = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : typeof v === "number" ? String(v) : null);
const arr = (v: unknown): any[] => (Array.isArray(v) ? v : []);
const obj = (v: unknown): Record<string, any> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, any>) : {});

const US_STATES: Record<string, string> = {
  alabama: "AL", alaska: "AK", arizona: "AZ", arkansas: "AR", california: "CA", colorado: "CO", connecticut: "CT", delaware: "DE",
  "district of columbia": "DC", florida: "FL", georgia: "GA", hawaii: "HI", idaho: "ID", illinois: "IL", indiana: "IN", iowa: "IA",
  kansas: "KS", kentucky: "KY", louisiana: "LA", maine: "ME", maryland: "MD", massachusetts: "MA", michigan: "MI", minnesota: "MN",
  mississippi: "MS", missouri: "MO", montana: "MT", nebraska: "NE", nevada: "NV", "new hampshire": "NH", "new jersey": "NJ",
  "new mexico": "NM", "new york": "NY", "north carolina": "NC", "north dakota": "ND", ohio: "OH", oklahoma: "OK", oregon: "OR",
  pennsylvania: "PA", "rhode island": "RI", "south carolina": "SC", "south dakota": "SD", tennessee: "TN", texas: "TX", utah: "UT",
  vermont: "VT", virginia: "VA", washington: "WA", "west virginia": "WV", wisconsin: "WI", wyoming: "WY",
};
const STATE_CODES = new Set(Object.values(US_STATES));
const COUNTRIES: Record<string, string> = {
  "united states": "US", "united states of america": "US", usa: "US", "u.s.": "US", "u.s.a.": "US", america: "US",
  canada: "CA", "united kingdom": "GB", uk: "GB", "great britain": "GB", england: "GB", ireland: "IE", germany: "DE", france: "FR",
  australia: "AU", mexico: "MX", india: "IN", singapore: "SG", "hong kong": "HK", switzerland: "CH", netherlands: "NL",
  "cayman islands": "KY", "british virgin islands": "VG", bermuda: "BM", luxembourg: "LU", israel: "IL", japan: "JP",
};

/** Two-letter US state code from a state name, code, "Delaware, USA", "Texas / USA" or "US-DE". */
export function usStateCode(value: string | null | undefined): string | null {
  const raw = (value ?? "").trim();
  if (!raw) return null;
  const prefixed = /^US[-\s]([A-Za-z]{2})$/i.exec(raw);
  if (prefixed?.[1] && STATE_CODES.has(prefixed[1].toUpperCase())) return prefixed[1].toUpperCase();
  const first = (raw.split(/[,/]/)[0] ?? "").trim();
  if (/^[A-Za-z]{2}$/.test(first) && STATE_CODES.has(first.toUpperCase())) return first.toUpperCase();
  return US_STATES[first.toLowerCase().replace(/^state of\s+/, "")] ?? null;
}

function countryCode(value: string | null | undefined): string | null {
  const raw = (value ?? "").trim();
  if (!raw) return null;
  if (/^[A-Za-z]{2}$/.test(raw)) return raw.toUpperCase();
  return COUNTRIES[raw.toLowerCase()] ?? null;
}

/**
 * Registry to search. US registries are kept by state, so a US company needs the state it was formed in.
 * A two-letter jurisdiction that is a US state is read as the state unless the country says otherwise.
 */
export function registryCountryCode(country: string | null | undefined, jurisdiction: string | null | undefined): string | null {
  const c = countryCode(country);
  const state = usStateCode(jurisdiction);
  if (c && c !== "US") return c;
  if (state) return `US-${state}`;
  if (c === "US") return null;
  return countryCode(jurisdiction);
}

const SUFFIXES = /\b(l\.?l\.?c\.?|l\.?l\.?p\.?|l\.?p\.?|inc\.?|incorporated|corp\.?|corporation|co\.?|company|ltd\.?|limited|plc|gmbh|s\.?a\.?|trust)\b/g;
/** Name reduced to letters and digits for an exact comparison; "Blake Example, L.L.C." equals "BLAKE EXAMPLE LLC". */
export function normalizeCompanyName(name: string | null | undefined): string {
  return (name ?? "").toLowerCase().replace(/&/g, " and ").replace(/[.,'"’]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
}
const coreName = (name: string | null | undefined) => normalizeCompanyName((name ?? "").toLowerCase().replace(SUFFIXES, " "));
const normalizeNumber = (n: string | null | undefined) => (n ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");

export interface RegistryCandidate { id: string; name: string | null; registrationNumber: string | null; status: string | null; type: string | null; address: string | null }

export function candidatesFromSearch(search: unknown): RegistryCandidate[] {
  return arr(obj(obj(search)["kyb_registry"])["companies"]).map((c) => ({
    id: str(c?.kyb_response_id) ?? "", name: str(c?.name), registrationNumber: str(c?.registration_number),
    status: str(c?.status), type: str(c?.type), address: str(c?.registered_address),
  })).filter((c) => c.id);
}

/**
 * The one candidate that is safe to retrieve without a person choosing: a single match on the
 * registration number we were told, otherwise a single exact legal-name match. Anything less
 * certain returns null and a reviewer picks.
 */
export function pickCandidate(candidates: RegistryCandidate[], told: { name: string | null; registrationNumber?: string | null }): RegistryCandidate | null {
  const number = normalizeNumber(told.registrationNumber);
  if (number) {
    const byNumber = candidates.filter((c) => normalizeNumber(c.registrationNumber) === number);
    if (byNumber.length === 1) return byNumber[0] ?? null;
    if (byNumber.length > 1) return null;
  }
  const full = normalizeCompanyName(told.name);
  if (!full) return null;
  const exact = candidates.filter((c) => normalizeCompanyName(c.name) === full);
  if (exact.length === 1) return exact[0] ?? null;
  if (exact.length > 1) return null;
  const core = coreName(told.name);
  const loose = core ? candidates.filter((c) => coreName(c.name) === core) : [];
  // A name that only matches once the company ending is ignored is accepted only when nothing else came back.
  return loose.length === 1 && candidates.length === 1 ? (loose[0] ?? null) : null;
}

export interface CheckPerson { name: string; role: string | null; ownershipPercent: number | null; identity: string | null; active: boolean | null; source: "registry" | "declared" }
export interface CheckDocument { type: string; fileName: string | null; status: string | null; matchedRegistry: boolean | null }
export interface CheckMatch { name: string | null; score: number | null; lists: string[]; reason: string | null }
export interface CheckWarning { title: string; detail: string | null; area: string | null }
export interface RegistryView {
  legalName: string | null; registrationNumber: string | null; companyType: string | null; registryStatus: string | null;
  formed: string | null; registeredAddress: string | null; region: string | null; country: string | null; taxLast4: string | null;
  otherNames: string | null; fromRegistry: boolean; resolved: boolean; ownershipNote: string | null;
}
export interface CheckSummary {
  registry: RegistryView | null;
  people: CheckPerson[];
  documents: CheckDocument[];
  screening: { status: string | null; totalMatches: number; matches: CheckMatch[] } | null;
  questionnaire: { question: string; answer: string }[];
  warnings: CheckWarning[];
  parts: string[];
}

const last4 = (v: unknown) => { const digits = String(v ?? "").replace(/[^0-9A-Za-z]/g, ""); return digits.length >= 4 ? digits.slice(-4) : null; };
const pretty = (v: unknown) => { const s = str(v); return s ? s.replace(/_/g, " ").toLowerCase().replace(/^./, (c) => c.toUpperCase()) : null; };
const ROLE_WORDS: Record<string, string> = { ubo: "Owner", beneficial_owner: "Owner", shareholder: "Shareholder", director: "Director", officer: "Officer", representative: "Representative", legal_representative: "Legal representative" };
const roleWord = (v: unknown) => { const s = str(v); return s ? (ROLE_WORDS[s.toLowerCase()] ?? pretty(s)) : null; };
const personName = (p: any) => str(p?.name) ?? ([str(p?.first_name), str(p?.last_name)].filter(Boolean).join(" ") || str(p?.company_name));

const OWNERSHIP_NOTES: Record<string, string> = {
  not_requested: "Owners were not requested from the registry.",
  not_held: "The registry does not hold owners for this company.",
  unavailable: "The registry did not return owners for this company.",
  pending: "Owners are still being retrieved from the registry.",
};

/** The registry record as reviewers read it. Tax numbers are reduced to the last four characters. */
export function projectRegistry(company: unknown): RegistryView | null {
  const c = obj(company);
  if (!Object.keys(c).length) return null;
  const ownershipStatus = str(c["registry_ownership_status"]) ?? str(obj(c["ownership"])["status"]);
  return {
    legalName: str(c["company_name"]), registrationNumber: str(c["registration_number"]), companyType: str(c["company_type"]),
    registryStatus: pretty(c["registry_status"]) ?? pretty(c["verification_status"]), formed: str(c["incorporation_date"]),
    registeredAddress: str(c["registered_address"]), region: str(c["region"]), country: str(c["country_code"]),
    taxLast4: last4(c["tax_number"]), otherNames: str(c["alternative_names"]),
    fromRegistry: c["is_from_registry"] !== false, resolved: c["data_resolved"] !== false && str(c["fetch_status"]) !== "pending",
    ownershipNote: ownershipStatus && ownershipStatus !== "delivered" ? (OWNERSHIP_NOTES[ownershipStatus] ?? null) : null,
  };
}

function registryPeople(company: unknown): CheckPerson[] {
  const c = obj(company);
  const officers = arr(c["officers"]).map((o): CheckPerson | null => {
    const name = personName(o);
    return name ? { name, role: str(o?.designation) ?? pretty(o?.role), ownershipPercent: null, identity: pretty(o?.kyc_status), active: typeof o?.is_active === "boolean" ? o.is_active : null, source: "registry" } : null;
  });
  const owners = arr(c["beneficial_owners"]).map((o): CheckPerson | null => {
    const name = personName(o);
    const pct = Number(o?.ownership_percentage ?? o?.ownership_percent ?? o?.percentage);
    return name ? { name, role: "Owner", ownershipPercent: Number.isFinite(pct) ? pct : null, identity: pretty(o?.kyc_status), active: null, source: "registry" } : null;
  });
  return [...officers, ...owners].filter((p): p is CheckPerson => !!p);
}

const SENSITIVE_QUESTION = /\b(ssn|social security|ein|tin|tax(payer)? (id|identification)|itin|account number|routing|iban|swift|passport number|driver'?s? licen[sc]e)\b/i;

function warningsFrom(list: unknown, area: string): CheckWarning[] {
  return arr(list).map((w): CheckWarning | null => {
    const title = typeof w === "string" ? w : str(w?.short_description) ?? pretty(w?.risk) ?? pretty(w?.log_type);
    return title ? { title, detail: typeof w === "string" ? null : str(w?.long_description), area } : null;
  }).filter((w): w is CheckWarning => !!w);
}

/** Plain view of a registry retrieval (lookup) or a full company check decision. Sensitive answers are left out. */
export function projectCompanyCheck(source: unknown): CheckSummary {
  const d = obj(source);
  const standalone = obj(d["kyb_registry"]);
  const registryCheck = obj(arr(d["registry_checks"])[0]);
  const company = Object.keys(standalone).length ? standalone : obj(registryCheck["company"]);
  const registry = projectRegistry(company);
  const keyPeople = obj(arr(d["key_people_checks"])[0]);
  const declared = arr(obj(keyPeople["submitted"])["parties"]).map((p): CheckPerson | null => {
    const name = personName(p);
    if (!name || p?.is_skipped === true) return null;
    const pct = Number(obj(p?.custom_fields)["ownership_percentage"] ?? p?.ownership_percentage);
    return { name, role: arr(p?.roles).map((r) => roleWord(typeof r === "string" ? r : r?.role)).filter(Boolean).join(", ") || pretty(p?.position), ownershipPercent: Number.isFinite(pct) ? pct : null, identity: pretty(p?.kyc_session_status ?? p?.kyb_sub_session_status), active: typeof p?.is_active === "boolean" ? p.is_active : null, source: "declared" };
  }).filter((p): p is CheckPerson => !!p);
  const documentsBlock = obj(arr(d["document_verifications"])[0]);
  const documents = arr(documentsBlock["items"]).map((i): CheckDocument => {
    const people = obj(obj(i?.cross_check_result)["people"]);
    const matched = typeof people["matched"] === "boolean" ? people["matched"] : typeof people["all_matched"] === "boolean" ? people["all_matched"] : null;
    return { type: pretty(i?.document_subtype) ?? pretty(i?.document_type) ?? "Document", fileName: str(i?.original_filename), status: pretty(i?.status), matchedRegistry: matched };
  });
  const screenings = arr(d["aml_screenings"]);
  const hits = screenings.flatMap((s) => arr(s?.hits));
  const screening = screenings.length ? {
    status: pretty(screenings.some((s) => /declin|fail/i.test(String(s?.status))) ? "Declined" : screenings.some((s) => /review|warning/i.test(String(s?.status))) ? "In review" : screenings.every((s) => /approved/i.test(String(s?.status))) ? "Approved" : str(obj(screenings[0])["status"])),
    totalMatches: screenings.reduce((n, s) => n + (Number(s?.total_hits) || arr(s?.hits).length), 0),
    matches: hits.slice(0, 25).map((h): CheckMatch => ({
      name: str(h?.caption) ?? str(h?.name), score: typeof h?.match_score === "number" ? h.match_score : typeof h?.score === "number" ? h.score : null,
      lists: arr(h?.datasets).map(String).slice(0, 8),
      reason: h?.pep ? "Politically exposed person" : arr(h?.datasets).some((x) => /sanction/i.test(String(x))) ? "Sanctions list" : arr(h?.datasets).length ? "Watchlist" : null,
    })),
  } : null;
  const questionnaire = arr(d["questionnaire_responses"]).flatMap((q) => arr(q?.sections)).flatMap((s) => arr(s?.items))
    .map((i) => ({ question: str(i?.title) ?? "", answer: str(i?.value) ?? "" }))
    .filter((qa) => qa.question && qa.answer && !SENSITIVE_QUESTION.test(qa.question));
  const warnings = [
    ...warningsFrom(registryCheck["warnings"], "Registry"), ...warningsFrom(keyPeople["warnings"], "People"),
    ...warningsFrom(documentsBlock["warnings"], "Documents"), ...screenings.flatMap((s) => warningsFrom(s?.warnings, "Screening")),
  ];
  const parts = [registry ? "Registry record" : null, declared.length || registryPeople(company).length ? "People" : null, documents.length ? "Documents" : null, screening ? "Screening" : null, questionnaire.length ? "Questionnaire" : null].filter((x): x is string => !!x);
  return { registry, people: [...registryPeople(company), ...declared], documents, screening, questionnaire, warnings, parts };
}

export const hasResultData = (s: CheckSummary | null | undefined) => !!s && s.parts.length > 0;

export interface ToldDetails { legalName: string | null; entityType: string | null; jurisdiction: string | null; formed: string | null; address: string | null; taxLast4: string | null }
export interface CompareRow { label: string; told: string | null; registry: string | null; differs: boolean; compared: boolean }

const sameText = (a: string | null, b: string | null) => normalizeCompanyName(a) === normalizeCompanyName(b);

/** What the investor told us beside what the registry says. A row differs only when both sides have a value. */
export function compareTold(told: ToldDetails, registry: RegistryView | null): CompareRow[] {
  if (!registry) return [];
  const toldState = usStateCode(told.jurisdiction) ?? told.jurisdiction;
  const registryState = usStateCode(registry.region) ?? usStateCode(registry.country) ?? registry.region ?? registry.country;
  // Company type and address are worded too differently to compare safely, so they are shown side by side only.
  const rows: [string, string | null, string | null, boolean | null][] = [
    ["Legal name", told.legalName, registry.legalName, !sameText(told.legalName, registry.legalName)],
    ["Company type", told.entityType, registry.companyType, null],
    ["Where it was formed", told.jurisdiction, [registry.region, registry.country].filter(Boolean).join(", ") || null, !sameText(toldState, registryState)],
    ["Date formed", told.formed, registry.formed, (told.formed ?? "").slice(0, 10) !== (registry.formed ?? "").slice(0, 10)],
    ["Address", told.address, registry.registeredAddress, null],
    ["Tax number, last 4", told.taxLast4, registry.taxLast4, (told.taxLast4 ?? "") !== (registry.taxLast4 ?? "")],
  ];
  return rows.map(([label, a, b, differs]) => ({ label, told: a, registry: b, differs: !!a && !!b && differs === true, compared: differs !== null }));
}

/** Where a full company check stands, from the status the provider reports. */
export function linkStatus(providerStatus: string | null | undefined): CheckStatus {
  switch ((providerStatus ?? "").toLowerCase()) {
    case "approved": return "finished";
    case "declined": return "declined";
    case "in review": return "in_review";
    case "in progress": case "awaiting user": case "resubmitted": return "in_progress";
    case "expired": case "abandoned": case "kyc expired": return "expired";
    default: return "sent";
  }
}

export const STATUS_LABEL: Record<CheckStatus, string> = {
  queued: "Lookup waiting to run", candidates: "Pick the right company", pending: "Registry still answering", resolved: "Registry record found",
  no_match: "No registry record found", sending: "Sending", sent: "Sent, not opened yet", in_progress: "Waiting on the company",
  in_review: "Finished, needs review", finished: "Finished", declined: "Finished, not passed", expired: "Expired", failed: "Could not run",
};
export const METHOD_LABEL: Record<CheckMethod, string> = { lookup: "Automatic lookup", link: "Full check by link", attached: "Earlier check attached" };

/** A link can be sent again once a day while it is open; an expired one is replaced with a new link. */
export function resendDecision(row: { status: CheckStatus; lastSentAt: string | null } | null, now: number): { action: "new" | "resend" | "wait"; reason?: string } {
  if (!row || ["expired", "failed", "finished", "declined", "in_review"].includes(row.status)) return { action: "new" };
  const last = row.lastSentAt ? Date.parse(row.lastSentAt) : 0;
  if (last && now - last < 24 * 3_600_000) return { action: "wait", reason: "This link was sent in the last day. Try again tomorrow." };
  return { action: "resend" };
}

/** The newest result that carries a registry record is the one shown first; older ones stay as history. */
export function latestWithRegistry<T extends { summary: CheckSummary | null; createdAt: string }>(rows: T[]): T | null {
  return [...rows].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).find((r) => !!r.summary?.registry) ?? null;
}

/** A provider notice may progress a check but never moves a finished result backwards. */
export function nextStatus(current: CheckStatus, incoming: CheckStatus): CheckStatus {
  const final: CheckStatus[] = ["finished", "declined", "in_review"];
  if (final.includes(current) && !final.includes(incoming)) return current;
  return incoming;
}
