import { beforeEach, describe, expect, it, vi } from "vitest";
const fake = vi.hoisted(() => ({ actor: vi.fn(), one: vi.fn(), rpc: vi.fn(), from: vi.fn() }));
vi.mock("@/integrations/supabase/client.server", () => ({ supabaseAdmin: { from: fake.from, rpc: fake.rpc } }));
vi.mock("@/lib/investor-onboarding.server", () => ({ investorDeskActor: fake.actor, onboardingActor: vi.fn(), reconcileAfter: vi.fn() }));
import { requestTransfer, decideTransfer, readMembershipPaperwork } from "./investor-changes.server";
beforeEach(() => {
  vi.clearAllMocks();
  fake.actor.mockResolvedValue({ viaTeam: false, isStaff: true, userId: "reviewer" });
  const chain = { select: () => chain, eq: () => chain, maybeSingle: fake.one };
  fake.from.mockReturnValue(chain);
  fake.one.mockResolvedValue({ error: null, data: { id: "source", offering_id: "fund", stage: "closed", status: "requested", recipient_details: { paperwork: { reviewed: true, requirements: [{ label: "Consent", source: "Page 2", answer: "" }] } } } });
});
describe("paperwork server safeguards", () => {
  it("refuses incomplete paperwork before creating a holder, uploading or saving", async () => {
    await expect(requestTransfer("reviewer", { fromOnboardingId: "source", kind: "full", effectiveDate: "2026-12-23", reason: "Transfer", paperwork: { file: { fileName: "transfer.txt", contentType: "text/plain", base64: "WA==" }, reviewed: true, requirements: [{ label: "Consent", source: "Page 2", answer: "" }] } })).rejects.toThrow("Complete the paperwork requirement: Consent");
    expect(fake.from).toHaveBeenCalledTimes(1); expect(fake.rpc).not.toHaveBeenCalled();
  });
  it("rechecks incomplete stored paperwork before final approval", async () => {
    await expect(decideTransfer("reviewer", { id: "transfer", decision: "approve" })).rejects.toThrow("Complete the paperwork requirement: Consent");
    expect(fake.rpc).not.toHaveBeenCalled();
  });
  it("does not let listed team access call the reader", async () => {
    fake.actor.mockResolvedValue({ viaTeam: true });
    await expect(readMembershipPaperwork("team", { onboardingId: "source", file: { fileName: "transfer.txt", contentType: "text/plain", base64: "WA==" } })).rejects.toThrow("Only the fund manager or Harmonious");
  });
});
