import { agreementAmountProblem, investorAmounts } from "@/lib/investor-amounts";
import { amountAmendmentProblem, amountAmendmentStale, amountAmendmentText, type AmountAmendment, type AmountAmendmentInput } from "@/lib/subscription-amount-amendment";
import { amendmentEmailDecision, AMENDMENT_EMAIL_SKIP } from "@/lib/amendment-email";
import { QA_DATE_SOURCES } from "./date-amendment-fixture";
import type { QaInvestorChanges } from "./investor-changes-fixture";

export const QA_AMOUNT_AMENDMENT_FNS = ["amountAmendmentsFn", "recordAgreementAmountFn", "requestAmountAmendmentFn", "signAmountAmendmentFn", "cancelAmountAmendmentFn", "amountAmendmentCopyFn", "amendmentEmailLogFn", "sendAmendmentEmailsFn"] as const;
type Extra = { agreement?: { amountCents: number; foundIn: string; recordedAt: string } | null; amountAmendments?: AmountAmendment[]; amendmentEmails?: { kind: string; id: string; signerKey: string; recipient: string; outcome: string; at: string }[] };
const NAMES = { fund: "Example Fund LP", investor: "Jordan Example" };
const SIGNED = 20_000_000, COMMITTED = 25_000_000, RECEIVED = 10_000_000, CALLED = 5_000_000;

/** Fictional only: nothing is saved and no email leaves; the "sent" log is invented in memory. */
export function qaAmendmentEmail(state: QaInvestorChanges, kind: string, id: string, resend: boolean) {
  const log = ((state as QaInvestorChanges & Extra).amendmentEmails ??= []);
  const prior = log.filter((e) => e.kind === kind && e.id === id && e.outcome === "sent").map((e) => e.at);
  const decision = amendmentEmailDecision({ email: "jordan@example.invalid", alreadySigned: false, resend, priorSentAt: prior });
  if (decision !== "send") return [{ signerKey: "investor", name: "Jordan Example", outcome: "skipped" as const, reason: AMENDMENT_EMAIL_SKIP[decision] }];
  log.unshift({ kind, id, signerKey: "investor", recipient: "jordan@example.invalid", outcome: "sent", at: new Date().toISOString() });
  return [{ signerKey: "investor", name: "Jordan Example", outcome: "sent" as const }];
}

export function handleQaAmountAmendment(fn: string, data: any, role: string, state: QaInvestorChanges): unknown {
  const s = state as QaInvestorChanges & Extra;
  const list = (s.amountAmendments ??= []);
  const team = () => { if (!["staff", "manager"].includes(role)) throw new Error("Only the fund manager or Harmonious can prepare amendments."); };
  const signed = [...list].reverse().find((a) => a.status === "signed");
  const amounts = investorAmounts({ signed: true, snapshotCents: SIGNED, agreementCents: s.agreement?.amountCents ?? null, amendedCents: signed?.newCents ?? null, committedCents: COMMITTED, entrySource: "harmonious", receivedCents: RECEIVED, provenCents: RECEIVED });
  switch (fn) {
    case "recordAgreementAmountFn": {
      team(); const problem = agreementAmountProblem({ signed: true, amountCents: data.amountCents, foundIn: data.foundIn, reason: data.reason ?? "", previousCents: s.agreement?.amountCents ?? null });
      if (problem) throw new Error(problem);
      s.agreement = { amountCents: data.amountCents, foundIn: data.foundIn, recordedAt: new Date().toISOString() }; return { ok: true };
    }
    case "amountAmendmentsFn": return { canManage: true, canSign: true, agreement: s.agreement ?? null, amounts, calledCents: CALLED, names: NAMES, sources: QA_DATE_SOURCES.slice(0, 1), amendments: list };
    case "requestAmountAmendmentFn": {
      team(); const input = data as AmountAmendmentInput;
      const problem = amountAmendmentProblem({ signedCents: amounts.signedCents, committedCents: amounts.committedCents, newAmountCents: input.newAmountCents, reason: input.reason, agreementCount: input.agreements.length, openAmendment: list.some((a) => a.status === "open") });
      if (problem) throw new Error(problem);
      const bound = input.agreements.map((a) => { const source = QA_DATE_SOURCES.find((v) => v.key === a.key && v.fingerprint === a.fingerprint); if (!source) throw new Error("A selected agreement changed or is no longer available. Reload and review it again."); return source; });
      const id = `cccccccc-cccc-4ccc-8ccc-${String(++state.seq).padStart(12, "0")}`;
      list.unshift({ id, signedCents: amounts.signedCents!, newCents: input.newAmountCents, reason: input.reason, text: amountAmendmentText({ ...NAMES, signedCents: amounts.signedCents!, newCents: input.newAmountCents, reason: input.reason, calledCents: CALLED }, bound), status: "open", requestedAt: new Date().toISOString(), signedAt: null, signerName: null });
      return { id, emails: qaAmendmentEmail(state, "amount", id, false) };
    }
    case "signAmountAmendmentFn": {
      const r = list.find((a) => a.id === data.id); if (!r || r.status !== "open") throw new Error("This amendment is already signed or cancelled.");
      if (!data.agreed || data.text !== r.text || data.signerName.trim().length < 2) throw new Error("Read and agree to the exact amendment, then enter your full legal name.");
      if (amountAmendmentStale(r.newCents, COMMITTED)) throw new Error("The commitment changed after this amendment was prepared. Ask the fund to prepare a new one.");
      r.status = "signed"; r.signerName = data.signerName; r.signedAt = new Date().toISOString(); return { signedAt: r.signedAt };
    }
    case "cancelAmountAmendmentFn": { team(); const r = list.find((a) => a.id === data.id); if (!r || r.status !== "open") throw new Error("This amendment is already signed or cancelled."); r.status = "cancelled"; return { ok: true }; }
    case "amountAmendmentCopyFn": throw new Error("Downloads are not part of the fictional check.");
    case "amendmentEmailLogFn": return s.amendmentEmails ?? [];
    case "sendAmendmentEmailsFn": { team(); return qaAmendmentEmail(state, String(data.kind), String(data.id), true); }
    default: throw new Error("This amendment action is not modeled.");
  }
}
