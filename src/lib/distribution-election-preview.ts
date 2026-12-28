/** Preview-only rules. No server functions, storage, email or money movement. */
export type Election = { kind: "cash" | "reinvest"; date: string; destinationId: string | null };
export type ElectionRecord = Election & { version: number; actorId: string; investmentId: string; allocationVersion: string; at: string; requestId: string };
export type ElectionFacts = {
  fundId: string; investmentId: string; ownerId: string; informationConfirmed: boolean;
  allocationVersion: string; allocationApproved: boolean; allocatedCents: number;
  dates: string[]; datesApproved: boolean;
  destinations: { id: string; label: string; approved: boolean; investorAccepted: boolean }[];
  signedDocuments: boolean; identity: boolean; entityCheck: boolean; compliance: boolean;
  taxReviewed: boolean; bankApproved: boolean; bankVerified: boolean; coolingOffComplete: boolean;
  boundBankVersion: string | null; currentBankVersion: string | null;
  withholdingReviewed: boolean; fundingException: boolean; alreadyPaid: boolean;
};
export type ElectionActor = { id: string; verifiedEmail: boolean; investmentId: string; fundId: string; canElect: boolean };
export type ElectionState = { history: ElectionRecord[]; receipts: Map<string, ElectionRecord>; approvedInvestments: Map<string, { electionVersion: number; checkerId: string; preparedBy: string }> };
export const createElectionState = (): ElectionState => ({ history: [], receipts: new Map(), approvedInvestments: new Map() });

export function electionProblem(f: ElectionFacts, actor: ElectionActor, choice: Election, today: string): string | null {
  if (choice.kind !== "cash" && choice.kind !== "reinvest") return "Choose cash or reinvestment.";
  if (!actor.verifiedEmail || !actor.canElect || actor.id !== f.ownerId || actor.investmentId !== f.investmentId || actor.fundId !== f.fundId)
    return "This election is not available to your account.";
  if (f.alreadyPaid) return "This allocation has already been paid.";
  if (!f.informationConfirmed) return "Confirm your information before choosing.";
  if (!f.allocationApproved || !f.allocationVersion || !Number.isSafeInteger(f.allocatedCents) || f.allocatedCents <= 0)
    return "An approved allocation is required before choosing.";
  if (!f.datesApproved) return "The fund manager must approve the available dates first.";
  if (!f.dates.includes(choice.date) || choice.date <= today) return "Choose an available future date.";
  if (choice.kind === "cash") return choice.destinationId ? "A cash election cannot name a reinvestment fund." : null;
  const destination = f.destinations.find((d) => d.id === choice.destinationId);
  if (!destination?.approved || !destination.investorAccepted) return "That reinvestment requires separate fund approval and investor acceptance.";
  return null;
}

/** Append one receipt, refusing stale edits. A retry never becomes a second election. */
export function recordElection(state: ElectionState, f: ElectionFacts, actor: ElectionActor, input: {
  choice: Election; expectedVersion: number; allocationVersion: string; requestId: string; at: string;
}): ElectionRecord {
  const problem = electionProblem(f, actor, input.choice, input.at.slice(0, 10));
  if (problem) throw new Error(problem);
  if (!input.requestId.trim() || Number.isNaN(Date.parse(input.at))) throw new Error("The election request is incomplete.");
  if (input.allocationVersion !== f.allocationVersion) throw new Error("The allocation changed. Review it before choosing again.");
  const previous = state.receipts.get(input.requestId);
  if (previous) {
    if (previous.actorId !== actor.id || previous.investmentId !== f.investmentId || previous.allocationVersion !== input.allocationVersion || previous.kind !== input.choice.kind || previous.date !== input.choice.date || previous.destinationId !== input.choice.destinationId)
      throw new Error("This request was already used for a different election.");
    return previous;
  }
  if (state.approvedInvestments.has(f.investmentId)) throw new Error("The batch already has its recorded approval. A change needs a new reviewed batch.");
  const latest = state.history.filter((r) => r.investmentId === f.investmentId).at(-1);
  if (input.expectedVersion !== (latest?.version ?? 0)) throw new Error("Your election changed. Refresh before making another change.");
  const receipt = { ...input.choice, version: input.expectedVersion + 1, actorId: actor.id, investmentId: f.investmentId, allocationVersion: f.allocationVersion, at: input.at, requestId: input.requestId };
  state.history.push(receipt);
  state.receipts.set(input.requestId, receipt);
  return receipt;
}

/** Payout readiness is separate from close readiness and information confirmation. */
export function electionReadiness(f: ElectionFacts, election: ElectionRecord | undefined): string[] {
  const holds: string[] = [];
  if (!f.informationConfirmed) holds.push("Information confirmation");
  if (!f.signedDocuments) holds.push("Applicable signed documents");
  if (!f.identity) holds.push("Identity review");
  if (!f.entityCheck) holds.push("Entity review");
  if (!f.compliance) holds.push("Compliance review");
  if (!f.taxReviewed) holds.push("Tax form review");
  if (!f.withholdingReviewed) holds.push("Withholding review");
  if (f.fundingException) holds.push("Funding exception decision");
  if (!f.allocationApproved || !f.allocationVersion || !Number.isSafeInteger(f.allocatedCents) || f.allocatedCents <= 0) holds.push("Approved allocation");
  if (!election || election.investmentId !== f.investmentId || election.actorId !== f.ownerId) holds.push("Investor election");
  else {
    if (election.allocationVersion !== f.allocationVersion) holds.push("Updated allocation election");
    if (!f.datesApproved || !f.dates.includes(election.date)) holds.push("Approved payout date");
    if (election.kind === "cash") {
      if (!f.bankApproved || !f.bankVerified || !f.coolingOffComplete) holds.push("Verified payment destination");
      if (!f.boundBankVersion || f.boundBankVersion !== f.currentBankVersion) holds.push("Current bank instructions");
    } else if (!f.destinations.some((d) => d.id === election.destinationId && d.approved && d.investorAccepted)) holds.push("Separate reinvestment approval and acceptance");
  }
  if (f.alreadyPaid) holds.push("Payment already recorded");
  return holds;
}

export type PreviewBatch = { fundId: string; preparedBy: string; approvedBy: string | null; date: string; kind: Election["kind"]; destinationId: string | null; lines: { investmentId: string; allocationVersion: string; electionVersion: number; bankVersion: string | null; amountCents: number }[] };
export function prepareElectionBatches(facts: ElectionFacts[], state: ElectionState, preparer: string, today: string) {
  if (!preparer) throw new Error("A preparer is required.");
  if (new Set(facts.map((f) => f.investmentId)).size !== facts.length) throw new Error("Duplicate investment in batch input.");
  const batches: PreviewBatch[] = [];
  const held: { investmentId: string; reasons: string[] }[] = [];
  for (const f of facts) {
    const e = state.history.filter((r) => r.investmentId === f.investmentId).at(-1);
    const reasons = electionReadiness(f, e);
    if (e && e.date < today) reasons.push("Choose a new date; the elected date has passed");
    if (reasons.length || !e) { held.push({ investmentId: f.investmentId, reasons }); continue; }
    let b = batches.find((b) => b.fundId === f.fundId && b.date === e.date && b.kind === e.kind && b.destinationId === e.destinationId);
    if (!b) { b = { fundId: f.fundId, preparedBy: preparer, approvedBy: null, date: e.date, kind: e.kind, destinationId: e.destinationId, lines: [] }; batches.push(b); }
    b.lines.push({ investmentId: f.investmentId, allocationVersion: f.allocationVersion, electionVersion: e.version, bankVersion: e.kind === "cash" ? f.boundBankVersion : null, amountCents: f.allocatedCents });
  }
  return { batches, held };
}

/** Review only, never payment execution. Revalidate exact grants and every pinned input. */
export function approveElectionBatch(batch: PreviewBatch, facts: ElectionFacts[], state: ElectionState, checker: { id: string; authorizedFundIds: string[] }, today: string): PreviewBatch {
  if (!checker.id || checker.id === batch.preparedBy || !checker.authorizedFundIds.includes(batch.fundId)) throw new Error("A different authorized reviewer for this fund must approve.");
  if (!batch.lines.length || new Set(batch.lines.map((l) => l.investmentId)).size !== batch.lines.length) throw new Error("The batch has no unique investor lines.");
  if (batch.date < today) throw new Error("The elected date has passed. Prepare a new batch.");
  for (const line of batch.lines) {
    const f = facts.find((f) => f.investmentId === line.investmentId && f.fundId === batch.fundId);
    const e = state.history.filter((r) => r.investmentId === line.investmentId).at(-1);
    if (!f || !e || electionReadiness(f, e).length || e.version !== line.electionVersion || f.allocationVersion !== line.allocationVersion || f.allocatedCents !== line.amountCents || e.date !== batch.date || e.kind !== batch.kind || e.destinationId !== batch.destinationId || (e.kind === "cash" && f.currentBankVersion !== line.bankVersion)) throw new Error("A batch input changed or an investor is held. Prepare and review a new batch.");
  }
  if (batch.approvedBy && batch.approvedBy !== checker.id) throw new Error("This batch already has its recorded reviewer.");
  for (const line of batch.lines) {
    const reserved = state.approvedInvestments.get(line.investmentId);
    if (reserved && (reserved.electionVersion !== line.electionVersion || reserved.checkerId !== checker.id || reserved.preparedBy !== batch.preparedBy)) throw new Error("This investment is already reserved in an approved batch.");
  }
  for (const line of batch.lines) state.approvedInvestments.set(line.investmentId, { electionVersion: line.electionVersion, checkerId: checker.id, preparedBy: batch.preparedBy });
  return { ...batch, approvedBy: checker.id };
}