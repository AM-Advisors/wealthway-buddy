import { describe, expect, it } from "vitest";
import { selectFinalApprovalLines, type FinalApprovalCandidate } from "./distribution-final-approval";
import { executionBlockers, operationsStage, type ExecutionFacts } from "./distributions-model";

const line = (id: string, over: Partial<FinalApprovalCandidate> = {}): FinalApprovalCandidate => ({
  id,
  netCents: 100_00,
  bankReady: true,
  paid: false,
  choice: "2026-12-30",
  group: null,
  approved: false,
  ...over,
});

const baseExecution = (over: Partial<ExecutionFacts> = {}): ExecutionFacts => ({
  batchStatus: "final_approval",
  batchBalances: true,
  economicAllocationApproved: true,
  managerApprovalRequired: true,
  managerApprovedBy: "manager",
  finalApprovedBy: "approver",
  lineFinalApproved: true,
  investorConfirmationRequired: false,
  investorConfirmedAt: null,
  destinationStatus: "approved",
  destinationVerified: true,
  destinationCoolingOffUntil: null,
  availableCashCents: 100_000,
  netPaymentCents: 100_00,
  activeHolds: [],
  nowIso: "2026-12-30T12:00:00.000Z",
  ...over,
});

describe("final approval by payment date", () => {
  it("approves only confirmed investors on the date and reports the others as skipped", () => {
    const result = selectFinalApprovalLines({
      timing: "set_dates",
      dates: ["2026-12-30"],
      today: "2026-12-30T12:00:00.000Z",
      paymentDate: "2026-12-30",
      lines: [
        line("ready-1"),
        line("ready-2"),
        line("waiting", { bankReady: false }),
        line("other-date", { choice: "2027-01-05" }),
      ],
    });
    expect(result.lines.map((l) => l.id)).toEqual(["ready-1", "ready-2"]);
    expect(result.skipped.map((l) => l.id)).toEqual(["waiting"]);
    expect(result.alreadyApproved).toEqual([]);
  });

  it("does not approve the same investor twice or an investor from another batch selection", () => {
    const lines = [line("approved", { approved: true }), line("open")];
    const result = selectFinalApprovalLines({ timing: "set_dates", dates: [], today: "2026-12-30", lines, lineIds: ["approved", "open", "missing"] });
    expect(result.lines.map((l) => l.id)).toEqual(["open"]);
    expect(result.alreadyApproved.map((l) => l.id)).toEqual(["approved"]);
    expect(result.missingIds).toEqual(["missing"]);
  });

  it("lets an individually approved line reach payment while the rest of the batch stays open", () => {
    expect(executionBlockers(baseExecution())).not.toContain("The distribution has not reached final approval.");
    expect(executionBlockers(baseExecution({ lineFinalApproved: false }))).toContain("The distribution has not reached final approval.");
    expect(operationsStage({
      batchStatus: "final_approval",
      lineApproved: true,
      paymentStatus: null,
      bankTransactionLinked: false,
      reconciliationApproved: false,
      journalPosted: false,
      reviewed: true,
    })).toBe("approved_for_payment");
  });
});
