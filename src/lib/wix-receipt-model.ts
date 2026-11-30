import { deriveFundingStatus, manualReceiptStageUpdate } from "./investor-onboarding-model";

/** Source received is a cumulative total, never an additional deposit. */
export function wixReceiptPlan(input: {
  receivedCents: number; currentCents: number; expectedCents: number;
  stage: string | null; fundingStatus: string | null; previousSourceCents?: number;
}) {
  for (const value of [input.receivedCents, input.currentCents, input.expectedCents]) {
    if (!Number.isSafeInteger(value) || value < 0) throw new Error("Review the received amount before importing.");
  }
  if (input.previousSourceCents !== undefined && input.previousSourceCents !== input.receivedCents) {
    throw new Error("The source received amount changed after it was recorded. Request a reviewed correction.");
  }
  if (input.receivedCents <= input.currentCents || input.previousSourceCents !== undefined) {
    return { amountCents: 0, totalCents: input.currentCents, fundingStatus: input.fundingStatus, stage: null };
  }
  if (["returned", "failed", "funding_exception", "exception", "cancelled"].includes(input.fundingStatus ?? "")) {
    throw new Error("Resolve the existing funding issue before importing received amounts.");
  }
  const fundingStatus = deriveFundingStatus({ acceptedAmountCents: input.expectedCents, reconciledCents: input.receivedCents });
  return {
    amountCents: input.receivedCents - input.currentCents, totalCents: input.receivedCents, fundingStatus,
    stage: manualReceiptStageUpdate(input.stage, fundingStatus).stage ?? null,
  };
}