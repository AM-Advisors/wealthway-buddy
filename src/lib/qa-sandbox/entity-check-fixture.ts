/** Fictional company investor for the Company check card. Same rules as the real card; nothing is looked up, emailed or charged. */
import {
  METHOD_LABEL, STATUS_LABEL, autoApproval, companyChecklist, compareTold, hasResultData, registryFlags, latestWithRegistry, pickCandidate, projectCompanyCheck, resendDecision,
  type CheckMethod, type CheckStatus, type CheckSummary, type RegistryCandidate, type ToldDetails,
} from "../entity-check-model";

export const QA_COMPANY_CHECK_FNS = ["companyCheckCardFn", "runCompanyLookupFn", "sendFullCompanyCheckFn", "syncCompanyCheckFn", "attachCompanyCheckFn", "runCompanyCheckFn"] as const;
export const QA_COMPANY_ONBOARDING_ID = "0c000000-0000-4000-8000-0000000000c1";
export const QA_RETIREMENT_ONBOARDING_ID = "0c000000-0000-4000-8000-0000000000c2";

const told: ToldDetails = { legalName: "Blake Example LLC", entityType: "llc", jurisdiction: "Delaware", formed: "2019-03-04", address: "9 Sample Street, Austin, TX, 78701", taxLast4: "6789" };
const registryCompany = { company_name: "BLAKE EXAMPLE, LLC", registration_number: "7654321", company_type: "Limited Liability Company", registry_status: "active", incorporation_date: "2019-04-03", registered_address: "1 Example Way, Dover, DE, 19901", region: "DE", country_code: "US", tax_number: "12-3456789", data_resolved: true, fetch_status: "resolved", registry_ownership_status: "not_requested", officers: [{ name: "AVERY EXAMPLE", designation: "Manager", is_active: true }] };
const fullDecision = {
  status: "In Review",
  registry_checks: [{ company: registryCompany, warnings: [{ short_description: "Date formed differs", long_description: "The date the company entered is one month earlier than the registry date." }] }],
  key_people_checks: [{ submitted: { parties: [{ name: "Avery Example", roles: [{ role: "director" }], kyc_session_status: "Approved" }, { name: "Casey Example", roles: [{ role: "ubo" }], custom_fields: { ownership_percentage: 60 }, kyc_session_status: "In Progress" }] }, warnings: [] }],
  document_verifications: [{ items: [{ document_type: "CERTIFICATE_OF_FORMATION", original_filename: "formation-certificate.pdf", status: "Approved", cross_check_result: { people: { matched: true } } }, { document_type: "OPERATING_AGREEMENT", original_filename: "operating-agreement.pdf", status: "In Review", cross_check_result: { people: { matched: false } } }], warnings: [] }],
  aml_screenings: [{ status: "In Review", total_hits: 1, hits: [{ caption: "Blake Example Ltd", match_score: 71, datasets: ["us_ofac_sanctions"] }], warnings: [] }],
  questionnaire_responses: [{ sections: [{ items: [{ title: "Source of funds", value: "Operating income" }, { title: "Company EIN", value: "12-3456789" }] }] }],
};
const candidates: RegistryCandidate[] = [
  { id: "qa-candidate-1", name: "BLAKE EXAMPLE, LLC", registrationNumber: "7654321", status: "active", type: "Limited Liability Company", address: "Dover, DE" },
  { id: "qa-candidate-2", name: "Blake Example LLC", registrationNumber: "8811002", status: "inactive", type: "Limited Liability Company", address: "Wilmington, DE" },
];

interface Row { id: string; method: CheckMethod; status: CheckStatus; createdAt: string; updatedAt: string; sentTo: string | null; lastSentAt: string | null; note: string | null; summary: CheckSummary | null; candidates: RegistryCandidate[] }

export function createQaCompanyCheck() {
  return { rows: [] as Row[], emails: [] as { to: string }[], attached: false, lookups: 0, screened: false, approved: false };
}
type State = ReturnType<typeof createQaCompanyCheck>;

const stamp = () => new Date().toISOString();
const add = (st: State, method: CheckMethod, status: CheckStatus, over: Partial<Row> = {}) => {
  const row: Row = { id: `0c000000-0000-4000-8000-0000000001${String(st.rows.length + 1).padStart(2, "0")}`, method, status, createdAt: new Date(Date.now() + st.rows.length).toISOString(), updatedAt: stamp(), sentTo: null, lastSentAt: null, note: null, summary: null, candidates: [], ...over };
  st.rows.unshift(row);
  return row;
};

export function qaCompanyCheckCall(name: string, data: any, state: { companyCheck?: State; role?: string }) {
  if (data?.onboardingId === QA_RETIREMENT_ONBOARDING_ID) {
    if (name === "companyCheckCardFn") return { isCompany: false };
    throw new Error("Retirement accounts do not need a business check.");
  }
  if (data?.onboardingId !== QA_COMPANY_ONBOARDING_ID) throw new Error("Only the fictional company investor is available.");
  const st = (state.companyCheck ??= createQaCompanyCheck());
  const staff = state.role === "staff";
  if (name === "companyCheckCardFn") {
    const results = st.rows.map((r) => ({ ...r, methodLabel: METHOD_LABEL[r.method], statusLabel: STATUS_LABEL[r.status], summary: hasResultData(r.summary) ? r.summary : null, candidates: r.status === "candidates" ? r.candidates : [] }));
    const latest = latestWithRegistry(results);
    const open = results.find((r) => r.method === "link" && ["sent", "in_progress"].includes(r.status)) ?? null;
    const qaPeople = [{ role: "manager", signer: true, ownershipPercent: 40, identity: "approved" }, { role: "beneficial owner", signer: false, ownershipPercent: 60, identity: "pending" }];
    const qaRegistry = latest?.summary?.registry ?? null;
    const qaFlags = registryFlags(told, qaRegistry);
    const inReview = st.rows.some((r) => r.status === "in_review");
    const qaBusiness = st.approved ? "approved" : inReview || st.screened ? "review" : "not_started";
    const qaScreening = inReview ? "review" : st.screened ? "approved" : "not_started";
    const qaAuto = autoApproval({ profileType: "llc", businessStatus: qaBusiness, screeningStatus: qaScreening, hasName: true, taxOnFile: true, companyDocuments: 1, flags: qaFlags, sentBackByReviewer: false });
    return {
      waitingOn: qaAuto.waitingOn, canDecide: staff && qaBusiness === "review", approvedAutomatically: st.approved,
      flags: qaFlags, notNeededReason: null, trustPath: null,
      checklist: companyChecklist({ registry: qaRegistry, flags: qaFlags, lookupApplies: true, lookupReason: null, taxOnFile: true, people: qaPeople, noOwnersOver25: false, ownersApply: true, screeningStatus: qaScreening, documentsOnFile: 1 + (latest?.summary?.documents.length ?? 0), businessStatus: qaBusiness, waitingOn: qaAuto.waitingOn }),
      isCompany: true, notNeeded: false, companyName: told.legalName, businessStatus: qaBusiness, screeningStatus: qaScreening,
      told, results, latestId: latest?.id ?? null, compare: compareTold(told, latest?.summary?.registry ?? null),
      listedPeople: [{ name: "Avery Example", role: "manager", signer: true, ownershipPercent: 40, identity: "approved", email: "avery@example.test" }, { name: "Casey Example", role: "beneficial owner", signer: false, ownershipPercent: 60, identity: "pending", email: "casey@example.test" }],
      contacts: [{ email: "avery@example.test", name: "Avery Example" }, { email: "casey@example.test", name: "Casey Example" }],
      lookupProblem: null, linkProblem: null,
      openLink: open ? { id: open.id, statusLabel: open.statusLabel, sentTo: open.sentTo, resend: resendDecision({ status: open.status, lastSentAt: open.lastSentAt }, Date.now()) } : null,
      staff, unattached: staff && data.includeUnattached === true && !st.attached ? [{ sessionId: "0c000000-0000-4000-8000-0000000002a1", status: "In Review", receivedAt: "2026-10-14T22:43:00.000Z", companyName: "Blake Example LLC", hasFullResult: true, sameName: true }] : [],
    };
  }
  if (name === "runCompanyCheckFn") {
    // Same rule as the real check: the fictional company has its name, tax number and one document on file.
    if (st.approved) return { approved: true, alreadyApproved: true, waitingOn: [] };
    const inReview = st.rows.some((r) => r.status === "in_review");
    st.screened = true;
    const registry = latestWithRegistry(st.rows.map((r) => ({ ...r, summary: hasResultData(r.summary) ? r.summary : null })))?.summary?.registry ?? null;
    const decision = autoApproval({ profileType: "llc", businessStatus: "review", screeningStatus: inReview ? "review" : "approved", hasName: true, taxOnFile: true, companyDocuments: 1, flags: registryFlags(told, registry), sentBackByReviewer: false });
    st.approved = decision.approve;
    return { approved: decision.approve, alreadyApproved: false, waitingOn: decision.waitingOn };
  }
  if (name === "runCompanyLookupFn") {
    if (data.resultId && data.candidateId) {
      const row = st.rows.find((r) => r.id === data.resultId);
      if (!row || row.status !== "candidates" || !row.candidates.some((c) => c.id === data.candidateId)) throw new Error("That choice is no longer available. Run the lookup again.");
      Object.assign(row, { status: "resolved", candidates: [], summary: projectCompanyCheck({ kyb_registry: registryCompany }), updatedAt: stamp() });
      return { status: "resolved", statusLabel: STATUS_LABEL.resolved };
    }
    st.lookups += 1;
    // Two companies share the name, so the same rule as the real lookup leaves the choice to a person.
    const picked = pickCandidate(candidates, { name: told.legalName });
    const status: CheckStatus = picked ? "resolved" : "candidates";
    add(st, "lookup", status, picked ? { summary: projectCompanyCheck({ kyb_registry: registryCompany }) } : { candidates });
    return { status, statusLabel: STATUS_LABEL[status] };
  }
  if (name === "sendFullCompanyCheckFn") {
    const to = String(data.email ?? "").toLowerCase();
    if (!["avery@example.test", "casey@example.test"].includes(to)) throw new Error("Choose one of the people already listed on this investment.");
    const open = st.rows.find((r) => r.method === "link" && ["sent", "in_progress"].includes(r.status)) ?? null;
    const decision = resendDecision(open ? { status: open.status, lastSentAt: open.lastSentAt } : null, Date.now());
    if (decision.action === "wait") throw new Error(decision.reason ?? "This link was sent recently.");
    st.emails.push({ to });
    if (decision.action === "resend" && open) { open.lastSentAt = stamp(); open.sentTo = to; return { outcome: "resent", sentTo: to }; }
    add(st, "link", "sent", { sentTo: to, lastSentAt: stamp() });
    return { outcome: "sent", sentTo: to };
  }
  if (name === "syncCompanyCheckFn") {
    const row = st.rows.find((r) => r.id === data.resultId);
    if (!row) throw new Error("That company check is not on this investor.");
    if (row.method === "link") Object.assign(row, { status: "in_review", summary: projectCompanyCheck(fullDecision), updatedAt: stamp() });
    return { status: row.status, statusLabel: STATUS_LABEL[row.status] };
  }
  if (name === "attachCompanyCheckFn") {
    if (!staff) throw new Error("Only Harmonious can attach an earlier company check.");
    if (st.attached) throw new Error("That check is already attached to an investor.");
    st.attached = true;
    add(st, "attached", "in_review", { summary: projectCompanyCheck(fullDecision), note: "Attached by Harmonious from an earlier check. Attaching does not approve the company check." });
    return { attached: true, hasResult: true };
  }
  throw new Error("That action is not available in the fictional test area.");
}
