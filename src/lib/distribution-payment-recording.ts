/** Which rows on one payment date may have an already-sent bank wire recorded. */
export type DatePaymentCandidate = {
  lineId: string;
  netCents: number;
  cashCents: number;
  approvalState: string;
  destinationVerified: boolean;
  paymentState: string;
  actualSentDates: string[];
};

export function distributionPaymentRecorded(row: Pick<DatePaymentCandidate, "paymentState" | "actualSentDates">): boolean {
  return row.actualSentDates.length > 0 || ["submitted", "confirmed"].includes(row.paymentState);
}

export function recordableDatePayments<T extends DatePaymentCandidate>(rows: readonly T[]): T[] {
  return rows.filter((row) =>
    row.cashCents > 0
    && row.netCents > 0
    && row.approvalState === "approved"
    && row.destinationVerified
    && !distributionPaymentRecorded(row));
}
