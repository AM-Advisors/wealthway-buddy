import { describe, expect, it, vi, beforeEach } from "vitest";
const state = vi.hoisted(() => ({ auth: vi.fn(), rpc: vi.fn(), read: vi.fn() }));
vi.mock("./fund-tabs.server", () => ({ assertFund: state.auth, db: async () => ({ rpc: state.rpc, from: () => { const q: any = { select: () => q, eq: () => q, maybeSingle: state.read }; return q; } }) }));
import { saveBankAssignment } from "./bank-line-assignment.server";
beforeEach(() => { vi.resetAllMocks(); state.read.mockResolvedValue({data:null,error:null}); state.rpc.mockResolvedValue({error:null}); });
describe("assignment service authorization", () => {
  it("checks the exact fund before reading or saving", async () => {
    state.auth.mockRejectedValue(new Error("Forbidden"));
    await expect(saveBankAssignment("caller","private-fund","tx",{ investor:null, asset:null, label:null, vendor:"Vendor" })).rejects.toThrow("Forbidden");
    expect(state.auth).toHaveBeenCalledWith("caller","private-fund"); expect(state.read).not.toHaveBeenCalled(); expect(state.rpc).not.toHaveBeenCalled();
  });
  it("passes the complete expected assignment to the atomic guard", async () => {
    const expected = { investor:null, asset:null, label:"Asset", vendor:null };
    await saveBankAssignment("caller","fund","tx",{ investor:null, asset:null, label:null, vendor:"Vendor" }, expected);
    expect(state.rpc).toHaveBeenCalledWith("save_bank_line_assignment",expect.objectContaining({ p_actor:"caller",p_fund:"fund",p_tx:"tx",p_expected:expected,p_label:null,p_asset:null,p_investor:null }));
  });
  it("rejects several assignments before the save", async () => {
    await expect(saveBankAssignment("caller","fund","tx",{ investor:"i",asset:null,label:null,vendor:"Vendor" })).rejects.toThrow(/Choose one/);
    expect(state.rpc).not.toHaveBeenCalled();
  });
});
