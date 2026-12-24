import type { QaPartyState } from "./party-amendment-fixture";
/**
 * Fictional data for the Transfers and updated signatures check. Everything lives in memory,
 * uses the same pure rules as the real screens, and never reaches the real backend.
 */
import {
  cleanDetails, detailsProblem, EMPTY_DETAILS, holdingCents, partyName, signatureRequestProblem, signatureUpdateDisclosures, signatureUpdateProblem,
  SIGNATURE_UPDATE_DISCLOSURE_VERSION, transferAmounts, transferOutcome, transferProblem, type DetailMode, type PartyDetails, type TransferKind,
} from "@/lib/investor-changes-model";

import { templateProblem, templateFeeStatus, type TransferTemplate } from "@/lib/transfer-template";
import type { DateAmendment } from "@/lib/subscription-date-amendment";
import { paperworkProblem } from "@/lib/transfer-paperwork";

export const QA_INVESTOR_CHANGE_FNS = [
  "transferHolderChoicesFn", "readTransferPaperworkFn", "fundInvestorChangesFn", "investorSavedDetailsFn", "requestTransferFn", "decideTransferFn", "requestSignatureUpdateFn", "cancelSignatureUpdateFn",
  "investmentSignatureUpdatesFn", "signSignatureUpdateFn",
] as const;

export const QA_CHANGE_FUND_ID = "22222222-2222-4222-8222-222222222222";
export const QA_CHANGE_INVESTOR_ID = "33333333-3333-4333-8333-333333333331";
const SECOND = "33333333-3333-4333-8333-333333333332";
const DOC = "44444444-4444-4444-8444-444444444441";

type Investor = { verified: boolean; onboardingId: string; details: PartyDetails; commitmentCents: number | null; requestedCents: number | null; fundedCents: number };
type Transfer = { templateFee?: { cents: number; payer: string; status: string | null } | null; paperwork?: { documentId: string; fileName: string; requirements: { label: string; source: string; answer: string }[] } | null; id: string; fromOnboardingId: string; toOnboardingId: string; kind: TransferKind; commitmentCents: number; fundedCents: number; effectiveDate: string; reason: string; detailsMode: DetailMode | null; invitationSent: boolean | null; status: string; requestedAt: string; decidedAt: string | null };
type SignatureRequest = { id: string; onboardingId: string; documentId: string; documentTitle: string; reason: string; detailsMode: DetailMode; details: PartyDetails; status: string; requestedAt: string; signedAt: string | null; signerName: string | null; cancelledAt: string | null };
export type QaInvestorChanges = { partyState?: QaPartyState; amendments?: DateAmendment[]; investors: Investor[]; transfers: Transfer[]; requests: SignatureRequest[]; seq: number };

export function createQaInvestorChanges(): QaInvestorChanges {
  return {
    seq: 0, transfers: [], requests: [],
    investors: [
      { verified: true, onboardingId: QA_CHANGE_INVESTOR_ID, commitmentCents: 25_000_000, requestedCents: 25_000_000, fundedCents: 10_000_000, details: { ...EMPTY_DETAILS, type: "individual", legalName: "Jordan Example", firstName: "Jordan", lastName: "Example", email: "jordan@example.com", phone: "555-0100", addressLine1: "1 Sample Way", city: "Austin", region: "TX", postalCode: "78701", country: "US" } },
      { verified: true, onboardingId: SECOND, commitmentCents: 5_000_000, requestedCents: 5_000_000, fundedCents: 5_000_000, details: { ...EMPTY_DETAILS, type: "entity", legalName: "Sample Holdings LLC", firstName: "Riley", lastName: "Sample", email: "riley@example.com" } },
    ],
  };
}

const amounts = (i: Investor) => ({ commitmentCents: i.commitmentCents, requestedCents: i.requestedCents, fundedCents: i.fundedCents });
const nextId = (s: QaInvestorChanges, prefix: string) => `${prefix}0000000-0000-4000-8000-${String(++s.seq).padStart(12, "0")}`;

export function handleQaInvestorChangeCall(fnName: string, data: any, role: string, s: QaInvestorChanges): unknown {
  const investor = (id: string) => { const i = s.investors.find((x) => x.onboardingId === id); if (!i) throw new Error("That investor was not found."); return i; };
  const name = (id: string) => partyName(investor(id).details) || "Investor";
  const staffOnly = () => { if (role !== "staff" && role !== "manager") throw new Error("Only the fund manager or Harmonious can do this."); };
  switch (fnName) {
    case "readTransferPaperworkFn":
      staffOnly();
      return { fields: [{ key: "kind", value: "partial", source: "Page 1" }, { key: "commitment", value: "50000", source: "Page 1" }, { key: "effectiveDate", value: "2026-12-23", source: "Page 1" }, { key: "reason", value: "Transfer to Sample Holdings LLC", source: "Page 1" }], requirements: [{ label: "Receiving holder's signed consent", source: "Page 2", answer: "" }], warnings: ["Review the original for all signatures and attachments."] };
    case "fundInvestorChangesFn":
      staffOnly();
      return {
        fundName: "Fictional Example Fund", isStaff: role === "staff", userId: "qa-user",
        investors: s.investors.map((i) => ({ onboardingId: i.onboardingId, name: name(i.onboardingId), ...amounts(i), holdingCents: holdingCents(amounts(i)), isTestInvestor: false })),
        documents: [{ id: DOC, title: "Subscription Agreement", version: 2 }],
        transfers: s.transfers.map((t) => ({ ...t, fromName: name(t.fromOnboardingId), toName: name(t.toOnboardingId), requestedByMe: true, decisionNote: null, selfApproved: t.status === "completed", approvalProblem: investor(t.toOnboardingId).verified ? null : "The new holder's identity check and screening must be approved before this transfer can be approved." })),
        signatureRequests: s.requests.map((r) => ({ id: r.id, onboardingId: r.onboardingId, investorName: name(r.onboardingId), documentId: r.documentId, documentTitle: r.documentTitle, reason: r.reason, detailsMode: r.detailsMode, status: r.status, requestedAt: r.requestedAt, signedAt: r.signedAt, signerName: r.signerName, cancelledAt: r.cancelledAt })),
      };
    case "transferHolderChoicesFn": staffOnly(); return { holders: s.investors.map(i => ({ onboardingId: i.onboardingId, name: partyName(i.details) })) };
    case "investorSavedDetailsFn": {
      staffOnly();
      const i = investor(data.onboardingId);
      return { details: i.details, ...amounts(i), holdingCents: holdingCents(amounts(i)) };
    }
    case "requestTransferFn": {
      staffOnly();
      const feeIssue = templateProblem(data.paperworkSource, data.template as TransferTemplate); if (feeIssue) throw new Error(feeIssue);
      const issue = paperworkProblem(data.paperwork); if (issue) throw new Error(issue);
      const from = investor(data.fromOnboardingId);
      const move = transferAmounts({ kind: data.kind, from: amounts(from), commitmentCents: data.commitmentCents ?? null, fundedCents: data.fundedCents ?? null });
      const problem = transferProblem({ kind: data.kind, from: amounts(from), ...move, effectiveDate: data.effectiveDate, reason: data.reason, fromOnboardingId: from.onboardingId, toOnboardingId: data.toOnboardingId ?? null, openTransfer: s.transfers.some((t) => t.fromOnboardingId === from.onboardingId && t.status === "requested") });
      if (problem) throw new Error(problem);
      let toId = data.toOnboardingId as string | undefined; let invitationSent: boolean | null = null;
      if (!toId) {
        const mode = data.detailsMode as DetailMode;
        const entered = cleanDetails(data.details);
        const holder = data.holderOnboardingId ? investor(data.holderOnboardingId) : null;
        const details = mode === "saved" && holder ? holder.details : entered;
        const bad = detailsProblem(mode, "transfer", details, holder?.details);
        if (bad) throw new Error(bad);
        toId = nextId(s, "5");
        s.investors.push({ verified: false, onboardingId: toId, details, commitmentCents: null, requestedCents: null, fundedCents: 0 });
        if (mode === "restart") invitationSent = true;
      } else investor(toId);
      const id = nextId(s, "6");
      s.transfers.unshift({ templateFee: data.paperworkSource === "template" ? { cents: 150000, payer: data.template.payer, status: templateFeeStatus("template", "requested") } : null, paperwork: data.paperwork ? { documentId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", fileName: data.paperwork.file.fileName, requirements: data.paperwork.requirements } : null, id, fromOnboardingId: from.onboardingId, toOnboardingId: toId, kind: data.kind, ...move, effectiveDate: data.effectiveDate, reason: data.reason, detailsMode: data.toOnboardingId ? null : data.detailsMode, invitationSent, status: "requested", requestedAt: new Date().toISOString(), decidedAt: null });
      return { id, toOnboardingId: toId, invitationSent };
    }
    case "decideTransferFn": {
      staffOnly();
      const t = s.transfers.find((x) => x.id === data.id);
      if (!t || t.status !== "requested") throw new Error("This transfer is no longer waiting for approval.");
      if (data.decision === "cancel") { if (t.templateFee) t.templateFee.status = "not_due"; t.decidedAt = new Date().toISOString(); t.status = "cancelled"; return { status: "cancelled" }; }
      const from = investor(t.fromOnboardingId); const to = investor(t.toOnboardingId);
      if (!to.verified) throw new Error("The new holder's identity check and screening must be approved before this transfer can be approved.");
      const out = transferOutcome(amounts(from), amounts(to), t);
      from.commitmentCents = out.from.commitmentCents; from.fundedCents = out.from.fundedCents;
      to.commitmentCents = out.to.commitmentCents; to.fundedCents = out.to.fundedCents;
      t.decidedAt = new Date().toISOString();
      t.status = "completed"; if (t.templateFee) t.templateFee.status = "billing_review";
      return { status: "completed", outcome: out };
    }
    case "requestSignatureUpdateFn": {
      staffOnly();
      const i = investor(data.onboardingId);
      const mode = data.detailsMode as DetailMode;
      const details = mode === "saved" ? i.details : mode === "restart" ? EMPTY_DETAILS : { ...cleanDetails(data.details), type: i.details.type };
      const problem = signatureRequestProblem({ documentId: data.documentId, reason: data.reason, mode, details, openForDocument: s.requests.some((r) => r.onboardingId === i.onboardingId && r.documentId === data.documentId && r.status === "open") });
      if (problem) throw new Error(problem);
      const id = nextId(s, "7");
      s.requests.unshift({ id, onboardingId: i.onboardingId, documentId: data.documentId, documentTitle: "Subscription Agreement", reason: data.reason, detailsMode: mode, details, status: "open", requestedAt: new Date().toISOString(), signedAt: null, signerName: null, cancelledAt: null });
      return { id, emailed: true };
    }
    case "cancelSignatureUpdateFn": {
      staffOnly();
      const r = s.requests.find((x) => x.id === data.id);
      if (!r || r.status !== "open") throw new Error("This request is already signed or cancelled.");
      r.status = "cancelled"; r.cancelledAt = new Date().toISOString();
      return { ok: true };
    }
    case "investmentSignatureUpdatesFn": {
      const i = investor(data.onboardingId);
      return {
        // In the sandbox these two calls stand for Jordan's own investment page.
        canSign: true,
        requests: s.requests.filter((r) => r.onboardingId === i.onboardingId && r.status === "open").map((r) => ({
          id: r.id, documentId: r.documentId, documentTitle: r.documentTitle, reason: r.reason, detailsMode: r.detailsMode, requestedAt: r.requestedAt,
          details: r.detailsMode === "restart" ? { ...EMPTY_DETAILS, type: i.details.type } : r.details,
          disclosures: signatureUpdateDisclosures(r.documentTitle), disclosureVersion: SIGNATURE_UPDATE_DISCLOSURE_VERSION,
        })),
      };
    }
    case "signSignatureUpdateFn": {
      const r = s.requests.find((x) => x.id === data.id);
      if (!r || r.status !== "open") throw new Error("This request is already signed or cancelled.");
      const problem = signatureUpdateProblem(data);
      if (problem) throw new Error(problem);
      if (r.detailsMode === "restart") { const bad = detailsProblem("entered", "signature", cleanDetails(data.details)); if (bad) throw new Error(bad); }
      r.status = "signed"; r.signedAt = new Date().toISOString(); r.signerName = String(data.signerName).trim();
      return { ok: true, signedAt: r.signedAt, changesForReview: 0 };
    }
  }
  throw new Error("That fictional action is not available.");
}
