/**
 * Removing a receipt that was recorded by hand by mistake. Pure rules: which
 * recorded receipts still count, which may be removed, and what the received
 * amount and funding status become. The original entry is never edited; a
 * separate "removed" entry points at it.
 */
import { deriveFundingStatus, manualReceiptStageUpdate, type FundingStatus } from "./investor-onboarding-model";

export const RECEIPT_EVENTS = ["manual_receipt_recorded", "manual_receipt_removed", "bank_transaction_matched"] as const;

export type MoneyEvent = { id: string; event: string; detail?: Record<string, any> | null; subject_id?: string | null; created_at?: string | null };

export type RecordedReceipt = {
  id: string; amountCents: number; receivedOn: string | null; reference: string | null; note: string | null;
  recordedAt: string | null; removed: boolean; removedReason: string | null;
  /** Why this receipt cannot be removed; null when it can. */
  blocked: string | null;
};

const removedIds = (events: MoneyEvent[]) =>
  new Map(events.filter((e) => e.event === "manual_receipt_removed" && e.subject_id).map((e) => [String(e.subject_id), e]));

/** Hand-recorded receipts that still count: removed ones never confirm a deposit or block a reference. */
export function liveManualReceipts<T extends MoneyEvent>(events: T[]): T[] {
  const gone = removedIds(events);
  return events.filter((e) => e.event === "manual_receipt_recorded" && !gone.has(String(e.id)));
}

export function recordedReceipts(events: MoneyEvent[]): RecordedReceipt[] {
  const gone = removedIds(events);
  const confirmed = new Set(events.filter((e) => e.event === "bank_transaction_matched" && e.detail?.["confirmsManualReceiptId"]).map((e) => String(e.detail?.["confirmsManualReceiptId"])));
  return events.filter((e) => e.event === "manual_receipt_recorded").map((e) => {
    const d = e.detail ?? {};
    const removal = gone.get(String(e.id));
    const blocked = removal ? "Already removed."
      : confirmed.has(String(e.id)) ? "A bank deposit confirmed this receipt, so it stays."
      : d["source"] === "wix_import" ? "This amount came from the earlier records import and needs a reviewed correction."
      : null;
    return {
      id: String(e.id), amountCents: Number(d["amountCents"] ?? 0), receivedOn: d["receivedOn"] ?? null, reference: d["reference"] ?? null,
      note: d["note"] ?? null, recordedAt: e.created_at ?? null, removed: Boolean(removal), removedReason: removal?.detail?.["reason"] ?? null, blocked,
    };
  });
}

/** Received total, funding status and stage after one mistaken receipt is taken out. */
export function receiptRemovalPlan(input: {
  amountCents: number; currentCents: number; expectedCents: number; stage: string | null | undefined; investorReportsSent?: boolean;
}): { totalCents: number; fundingStatus: FundingStatus; stage: string | null } {
  for (const value of [input.amountCents, input.currentCents, input.expectedCents]) {
    if (!Number.isSafeInteger(value) || value < 0) throw new Error("Review the received amount before removing this receipt.");
  }
  if (input.amountCents <= 0 || input.amountCents > input.currentCents) throw new Error("This receipt is larger than the amount currently recorded as received.");
  const totalCents = input.currentCents - input.amountCents;
  const fundingStatus = deriveFundingStatus({ acceptedAmountCents: input.expectedCents, reconciledCents: totalCents, investorReportsSent: Boolean(input.investorReportsSent) });
  // A fully funded stage steps back to waiting for money only when the money is no longer all there.
  const stage = fundingStatus === "funded" ? manualReceiptStageUpdate(input.stage, fundingStatus).stage ?? null
    : input.stage === "funded" ? "awaiting_funds" : null;
  return { totalCents, fundingStatus, stage };
}
