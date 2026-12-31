import { describe, expect, it } from "vitest";
import { recordableDatePayments } from "./distribution-payment-recording";

const ready = {
  lineId: "ready",
  netCents: 100_00,
  cashCents: 100_00,
  approvalState: "approved",
  destinationVerified: true,
  paymentState: "ready",
  actualSentDates: [],
};

describe("recordableDatePayments", () => {
  it("includes only approved, confirmed, unpaid cash rows", () => {
    const rows = [
      ready,
      { ...ready, lineId: "unapproved", approvalState: "draft" },
      { ...ready, lineId: "unconfirmed", destinationVerified: false },
      { ...ready, lineId: "submitted", paymentState: "submitted" },
      { ...ready, lineId: "sent", actualSentDates: ["2026-12-30"] },
      { ...ready, lineId: "no-cash", cashCents: 0 },
      { ...ready, lineId: "no-net", netCents: 0 },
    ];
    expect(recordableDatePayments(rows).map((row) => row.lineId)).toEqual(["ready"]);
  });
});
