import { beforeEach, describe, expect, it, vi } from "vitest";
const m = vi.hoisted(() => ({ from: vi.fn(), inserted: vi.fn(), allowed: true, status: "open", text: "Exact amendment", kyc: "approved", aml: "pending", expired: false, duplicate: false }));
vi.mock("@/integrations/supabase/client.server", () => ({ supabaseAdmin: { from: m.from } }));
vi.mock("./investor-onboarding.server", () => ({ assertOnboardingAccess: vi.fn(), investorDeskActor: vi.fn(), reconcileAfter: vi.fn() }));
import { signPartyAmendment } from "./subscription-party-amendment.server";
beforeEach(() => {
  vi.clearAllMocks(); m.allowed = true; m.status = "open"; m.text = "Exact amendment"; m.kyc = "approved"; m.aml = "pending"; m.expired = false; m.duplicate = false;
  m.from.mockImplementation((table: string) => {
    let selection = "";
    const c: any = { select: (s: string) => { selection = s; return c; }, eq: () => c, in: () => c,
      maybeSingle: async () => ({ data: { id: "a", status: m.status, amendment_text: m.text, signers: [{ key: "added", personId: "p", role: "added" }] } }),
      insert: (v: unknown) => { m.inserted(v); return Promise.resolve({ error: m.duplicate ? { code: "23505" } : null }); },
      then: (resolve: any) => resolve({ data: table === "persons" ? selection === "id" ? m.allowed ? [{ id: "p" }] : [] : [{ kyc_status: m.kyc, aml_status: m.aml, reverification_due_at: m.expired ? "2020-01-01" : null }] : [] }),
    }; return c;
  });
});
const input = { id: "a", signerKey: "added", name: "New Person", agreed: true, text: "Exact amendment" };
describe("exact party amendment signatures", () => {
  it("refuses someone else's signature, including staff", async () => { m.allowed = false; await expect(signPartyAmendment("staff", input)).rejects.toThrow(/designated person/); expect(m.inserted).not.toHaveBeenCalled(); });
  it("requires the pinned text", async () => { await expect(signPartyAmendment("user", { ...input, text: "Changed text" })).rejects.toThrow(/exact/); expect(m.inserted).not.toHaveBeenCalled(); });
  it("requires electronic consent", async () => { await expect(signPartyAmendment("user", { ...input, agreed: false })).rejects.toThrow(/consent/); expect(m.inserted).not.toHaveBeenCalled(); });
  it("refuses closed amendments", async () => { m.status = "effective"; await expect(signPartyAmendment("user", input)).rejects.toThrow(/open/); expect(m.inserted).not.toHaveBeenCalled(); });
  it("permits sign-only progress with approved identity and pending screening", async () => { await expect(signPartyAmendment("user", input)).resolves.toEqual({ ok: true }); expect(m.inserted).toHaveBeenCalledWith(expect.objectContaining({ person_id: "p", signed_text: "Exact amendment", actor_id: "user" })); });
  it("does not bypass failed screening", async () => { m.aml = "failed"; await expect(signPartyAmendment("user", input)).rejects.toThrow(/screening/); expect(m.inserted).not.toHaveBeenCalled(); });
  it("does not bypass missing identity verification", async () => { m.kyc = "pending"; await expect(signPartyAmendment("user", input)).rejects.toThrow(/identity/); expect(m.inserted).not.toHaveBeenCalled(); });
  it("rejects expired identity verification", async () => { m.expired = true; await expect(signPartyAmendment("user", input)).rejects.toThrow(/identity/); expect(m.inserted).not.toHaveBeenCalled(); });
  it("does not accept a duplicate signature", async () => { m.duplicate = true; await expect(signPartyAmendment("user", input)).rejects.toThrow(/already recorded/); });
});