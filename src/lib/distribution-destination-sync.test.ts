import { describe, expect, it } from "vitest";
import {
  destinationSyncPlan,
  isConfirmedInstruction,
  type SyncInstruction,
  type SyncLine,
} from "./distribution-destination-sync";

const OFFERING = "11111111-1111-1111-1111-111111111111";
const OTHER_FUND = "22222222-2222-2222-2222-222222222222";
const BATCH = "33333333-3333-3333-3333-333333333333";
const USER = "44444444-4444-4444-4444-444444444444";
const OTHER_USER = "55555555-5555-5555-5555-555555555555";
const PROFILE = "66666666-6666-6666-6666-666666666666";
const OTHER_PROFILE = "77777777-7777-7777-7777-777777777777";

const line = (over: Partial<SyncLine> = {}): SyncLine => ({
  id: "line-1",
  batch_id: BATCH,
  offering_id: OFFERING,
  investor_user_id: USER,
  investment_profile_id: PROFILE,
  payment_instruction_id: null,
  payment_state: "not_started",
  ...over,
});

const instruction = (over: Partial<SyncInstruction> = {}): SyncInstruction => ({
  id: "instr-1",
  version: 1,
  method: "wire",
  status: "approved",
  verification_status: "verified",
  revoked_at: null,
  superseded_at: null,
  offering_id: OFFERING,
  investor_user_id: USER,
  investment_profile_id: null,
  ...over,
});

const statuses = (status: string) => new Map([[BATCH, status]]);

describe("a distribution line picking up the investor's confirmed bank details", () => {
  it("attaches the confirmed instruction the investor saved after the line was recorded", () => {
    const plan = destinationSyncPlan([line()], [instruction()], statuses("final_approval"));
    expect(plan).toHaveLength(1);
    expect(plan[0]).toMatchObject({ lineId: "line-1", instructionId: "instr-1", instructionVersion: 1, method: "wire" });
  });

  it("never changes a line that already has a destination", () => {
    const plan = destinationSyncPlan([line({ payment_instruction_id: "already" })], [instruction()], statuses("final_approval"));
    expect(plan).toEqual([]);
  });

  it("never changes a line whose money has already gone out", () => {
    expect(destinationSyncPlan([line({ payment_state: "submitted" })], [instruction()], statuses("final_approval"))).toEqual([]);
    expect(destinationSyncPlan([line({ payment_state: "confirmed" })], [instruction()], statuses("final_approval"))).toEqual([]);
  });

  it("never changes a line in a distribution that is frozen", () => {
    for (const status of ["approved", "executing", "completed", "superseded", "cancelled"]) {
      expect(destinationSyncPlan([line()], [instruction()], statuses(status))).toEqual([]);
    }
  });

  it("never attaches details the investor saved for a different fund", () => {
    const plan = destinationSyncPlan([line()], [instruction({ offering_id: OTHER_FUND })], statuses("final_approval"));
    expect(plan).toEqual([]);
  });

  it("attaches fund-less details the investor saved on their own screen", () => {
    const plan = destinationSyncPlan([line()], [instruction({ offering_id: null })], statuses("final_approval"));
    expect(plan).toHaveLength(1);
  });

  it("refuses an instruction that is not confirmed and current", () => {
    expect(isConfirmedInstruction(instruction({ status: "pending_review" }))).toBe(false);
    expect(isConfirmedInstruction(instruction({ verification_status: "pending" }))).toBe(false);
    expect(isConfirmedInstruction(instruction({ revoked_at: "2026-12-30T00:00:00.000Z" }))).toBe(false);
    expect(isConfirmedInstruction(instruction({ superseded_at: "2026-12-30T00:00:00.000Z" }))).toBe(false);
    expect(destinationSyncPlan([line()], [instruction({ status: "pending_review" })], statuses("final_approval"))).toEqual([]);
  });

  it("keeps one account's bank details off the same person's other account", () => {
    const lines = [
      line({ id: "line-a", investment_profile_id: PROFILE }),
      line({ id: "line-b", investment_profile_id: OTHER_PROFILE, investor_user_id: OTHER_USER }),
    ];
    const plan = destinationSyncPlan(lines, [instruction({ investment_profile_id: PROFILE })], statuses("final_approval"));
    expect(plan.map((b) => b.lineId)).toEqual(["line-a"]);
  });

  it("uses the newest confirmed set of details", () => {
    const plan = destinationSyncPlan(
      [line()],
      [instruction({ id: "old", version: 1 }), instruction({ id: "new", version: 3, method: "ach" })],
      statuses("final_approval"),
    );
    expect(plan).toHaveLength(1);
    expect(plan[0]).toMatchObject({ instructionId: "new", instructionVersion: 3, method: "ach" });
  });

  it("leaves a line alone when the investor has no confirmed details yet", () => {
    expect(destinationSyncPlan([line()], [], statuses("final_approval"))).toEqual([]);
  });
});
