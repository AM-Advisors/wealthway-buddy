/** Fictional investors for the fund Record check walkthrough. Same rules as the real screen; nothing is read from or saved to a real record. */
import { fundRecordCheck, type CheckInvestment } from "../fund-record-check-model";

export const QA_RECORD_CHECK_FNS = ["fundRecordCheckFn", "refreshFundTodoListsFn"] as const;
const base: Omit<CheckInvestment, "onboardingId" | "name"> = {
  profileType: "individual", stage: "funded", fundedCents: 5_000_000, requestedCents: 5_000_000, commitmentCents: 5_000_000, hasLogin: true, hasEmail: true, hasSignedPaper: true,
  identityApproved: true, screeningApproved: true, loginCheckApproved: true, typeConfirmed: true, taxIdType: "ssn", trustRegistered: null, coupleMode: null, jointOwners: 0, companyChecks: 0,
  bankMatchedCents: 5_000_000, todoRefreshedAt: null, blocks: [], openItems: [], distribution: { basisCents: 5_000_000, grossCents: 1_366_000 },
};
const id = (n: number) => `0e000000-0000-4000-8000-00000000000${n}`;

export function createQaRecordCheck() { return { refreshed: false }; }
type State = ReturnType<typeof createQaRecordCheck>;

export function qaRecordCheckCall(name: string, _data: unknown, state: { recordCheck?: State; role?: string }) {
  const st = (state.recordCheck ??= createQaRecordCheck());
  if (state.role !== "staff") throw new Error("Harmonious investor operations authority is required.");
  const now = Date.now();
  if (name === "refreshFundTodoListsFn") {
    if (st.refreshed) return { refreshed: 0, remaining: 0 };
    st.refreshed = true;
    return { refreshed: 2, remaining: 0 };
  }
  const fresh = new Date(now - 3_600_000).toISOString();
  const old = st.refreshed ? fresh : new Date(now - 12 * 24 * 3_600_000).toISOString();
  const investments: CheckInvestment[] = [
    { ...base, onboardingId: id(1), name: "Jordan Example", todoRefreshedAt: fresh },
    { ...base, onboardingId: id(2), name: "Pat Example", stage: "profile_selected", fundedCents: 0, requestedCents: 3_750_000, commitmentCents: null, bankMatchedCents: null, hasLogin: false, hasEmail: false, hasSignedPaper: false, identityApproved: false, screeningApproved: false, loginCheckApproved: false, todoRefreshedAt: old, openItems: ["Identity verification", "Tax form"], distribution: { basisCents: 3_750_000, grossCents: 1_024_500 } },
    { ...base, onboardingId: id(3), name: "Riley Example", stage: "profile_selected", requestedCents: 2_600_000, fundedCents: 5_100_000, commitmentCents: 5_100_000, bankMatchedCents: 5_100_000, todoRefreshedAt: old, blocks: ["Overfunding: expected $26,000, received $51,000 (over by $25,000)"], openItems: ["Tax form"], distribution: { basisCents: 5_100_000, grossCents: 1_393_000 } },
    { ...base, onboardingId: id(4), name: "Example Holdings", profileType: "other_entity", typeConfirmed: false, identityApproved: false, bankMatchedCents: null, todoRefreshedAt: fresh, openItems: ["Owners and signers"] },
    { ...base, onboardingId: id(5), name: "Example Family Trust", profileType: "trust", taxIdType: null, todoRefreshedAt: fresh, openItems: ["Tax form"] },
  ];
  return { ...fundRecordCheck(investments, now), distribution: { title: "Fictional distribution", version: 2, grossCents: 6_515_500, lines: 5 }, checkedAt: new Date(now).toISOString() };
}
