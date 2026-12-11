import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  outstanding: 0, blocking: 0,
  authorize: vi.fn(async (_user: string, _id: string) => undefined),
  close: vi.fn(async (_user: string, _input: { onboardingId: string }) => ({ closed: true, positionId: "position" })),
}));
vi.mock("@/lib/investor-onboarding.server", () => ({
  readinessBlockers: async () => ({ outstanding: state.outstanding, blocking: state.blocking }),
  assertAdmitter: state.authorize,
  closeInvestment: state.close,
}));
vi.mock("@/lib/drive.server", () => ({ onInvestmentAccepted: async () => undefined }));
import { acceptAfterCountersign } from "./fund-countersign-complete.server";

function fixture(overrides: Record<string, unknown> = {}, signerOverrides: Record<string, unknown> = {}) {
  const onboarding: Record<string, unknown> = { id: "investment", offering_id: "fund", application_id: "application", stage: "funded", funding_status: "funded", accepted_at: null, removed_at: null, investor_user_id: "investor", approved_to_fund_at: null, accepted_amount_cents: null, commitment_amount_cents: 10000000, ...overrides };
  const signer = { offering_id: "fund", application_id: "application", role_key: "fund_manager", status: "signed", signer_user_id: "manager", signer_name: "Recorded Manager", signed_at: "2026-12-10T12:00:00Z", ...signerOverrides };
  const events: Record<string, unknown>[] = [];
  const db = { from: (table: string) => {
    const filters: Array<(row: Record<string, unknown>) => boolean> = [];
    let update: Record<string, unknown> | null = null;
    const rows: Record<string, unknown>[] = table === "investor_onboardings" ? [onboarding] : table === "document_signature_signers" ? [signer] : events;
    const result = () => {
      const selected = rows.filter(row => filters.every(filter => filter(row)));
      if (update) selected.forEach(row => Object.assign(row, update));
      return { data: selected[0] ?? null, error: null };
    };
    const q: any = {
      select: (_columns?: string) => q,
      eq: (key: string, value: unknown) => { filters.push(row => row[key] === value); return q; },
      is: (key: string, value: unknown) => { filters.push(row => (row[key] ?? null) === value); return q; },
      not: (key: string, _operator: string, value: unknown) => { filters.push(row => (row[key] ?? null) !== value); return q; },
      order: (_key: string, _options: unknown) => q,
      limit: (_count: number) => q,
      update: (value: Record<string, unknown>) => { update = value; return q; },
      insert: (value: Record<string, unknown>) => { events.push(value); return Promise.resolve({ error: null }); },
      maybeSingle: async () => result(),
    };
    return q;
  } };
  return { db, onboarding, events };
}

beforeEach(() => { state.outstanding = 0; state.blocking = 0; state.authorize.mockReset(); state.close.mockReset(); state.authorize.mockResolvedValue(undefined); state.close.mockResolvedValue({ closed: true, positionId: "position" }); });
describe("automatic acceptance delegates to canonical admission", () => {
  it("uses the recorded same-fund signer and calls the existing close gate without manual fields", async () => {
    const f = fixture();
    expect(await acceptAfterCountersign(f.db, "investment")).toMatchObject({ accepted: true, closed: true });
    expect(f.onboarding['accepted_by']).toBe("manager");
    expect(f.onboarding['accepted_amount_cents']).toBe(10000000);
    expect(state.authorize).toHaveBeenCalledWith("manager", "investment");
    expect(state.close).toHaveBeenCalledWith("manager", { onboardingId: "investment" });
    expect(f.events).toHaveLength(1);
  });
  it("requires an actual signed record, not merely the fund manager's name", async () => {
    const f = fixture({}, { status: "pending" });
    expect(await acceptAfterCountersign(f.db, "investment")).toEqual({ accepted: false });
    expect(f.onboarding['accepted_at']).toBeNull();
    expect(state.close).not.toHaveBeenCalled();
  });
  it("rejects a signer from another fund", async () => {
    const f = fixture({}, { offering_id: "other-fund" });
    expect(await acceptAfterCountersign(f.db, "investment")).toEqual({ accepted: false });
    expect(state.close).not.toHaveBeenCalled();
  });
  it("rechecks current authority before recording acceptance", async () => {
    const f = fixture(); state.authorize.mockRejectedValueOnce(new Error("Forbidden: No longer authorized"));
    expect(await acceptAfterCountersign(f.db, "investment")).toEqual({ accepted: false, reason: "fund_manager_confirmation_required" });
    expect(f.onboarding['accepted_at']).toBeNull();
    expect(state.close).not.toHaveBeenCalled();
  });
  it("leaves email-only countersignatures for an authorized manager to confirm", async () => {
    const f = fixture({}, { signer_user_id: null });
    expect(await acceptAfterCountersign(f.db, "investment")).toEqual({ accepted: false, reason: "fund_manager_confirmation_required" });
    expect(f.onboarding['accepted_at']).toBeNull();
    expect(state.authorize).not.toHaveBeenCalled();
    expect(state.close).not.toHaveBeenCalled();
  });
  it("does not hide authority read failures as a missing manager confirmation", async () => {
    const f = fixture(); state.authorize.mockRejectedValueOnce(new Error("Fund access could not be checked"));
    await expect(acceptAfterCountersign(f.db, "investment")).rejects.toThrow("Fund access could not be checked");
    expect(f.onboarding['accepted_at']).toBeNull();
  });
  it("does not accept with an outstanding verification or document requirement", async () => {
    state.outstanding = 1; const f = fixture();
    expect(await acceptAfterCountersign(f.db, "investment")).toEqual({ accepted: false });
    expect(f.onboarding['accepted_at']).toBeNull(); expect(state.close).not.toHaveBeenCalled();
  });
  it("does not accept with an open blocking issue", async () => {
    state.blocking = 1; const f = fixture();
    expect(await acceptAfterCountersign(f.db, "investment")).toEqual({ accepted: false });
    expect(state.close).not.toHaveBeenCalled();
  });
  it("does not accept an investor-reported payment", async () => {
    const f = fixture({ funding_status: "investor_reports_sent" });
    expect(await acceptAfterCountersign(f.db, "investment")).toEqual({ accepted: false });
    expect(state.close).not.toHaveBeenCalled();
  });
  it("retains the own-investment prohibition", async () => {
    const f = fixture({}, { signer_user_id: "investor" });
    expect(await acceptAfterCountersign(f.db, "investment")).toEqual({ accepted: false });
    expect(state.authorize).not.toHaveBeenCalled();
  });
  it("retries a blocked close without creating a second acceptance event", async () => {
    const f = fixture(); state.close.mockRejectedValueOnce(new Error("Minimum waiver missing"));
    await expect(acceptAfterCountersign(f.db, "investment")).rejects.toThrow("Minimum waiver missing");
    expect(await acceptAfterCountersign(f.db, "investment")).toMatchObject({ closed: true });
    expect(f.events).toHaveLength(1); expect(state.close).toHaveBeenCalledTimes(2);
  });
  it("does not close an already closed investment again", async () => {
    const f = fixture({ stage: "closed", accepted_at: "2026-12-10" });
    expect(await acceptAfterCountersign(f.db, "investment")).toEqual({ accepted: true, closed: true });
    expect(state.close).not.toHaveBeenCalled();
  });
});