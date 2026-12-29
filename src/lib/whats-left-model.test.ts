import { describe, expect, it } from "vitest";
import { whatsLeft } from "./whats-left-model";

const row = (id: string, items: any[], extra: any = {}) => ({ onboardingId: id, readiness: { items }, ...extra });

describe("what's left on a fund", () => {
  it("groups open steps across investors, most common first, and names who each waits on", () => {
    const out = whatsLeft([
      row("a", [{ key: "tax_documentation", status: "needs_investor", owner: "investor" }, { key: "exceptions", status: "blocked", owner: "harmonious" }]),
      row("b", [{ key: "tax_documentation", status: "needs_investor", owner: "investor" }, { key: "identity_verification", status: "complete" }]),
    ]);
    expect(out.map((g) => [g.key, g.count, g.waitingOn])).toEqual([["tax_documentation", 2, "Investor"], ["exceptions", 1, "Fund manager or Harmonious"]]);
    expect(out[0]!.onboardingIds).toEqual(["a", "b"]);
    expect(out[0]!.investorStep).toBe(true);
  });
  it("leaves out finished, closed and test investments and steps not yet started", () => {
    expect(whatsLeft([
      row("a", [{ key: "signature", status: "needs_investor", owner: "investor" }], { closeReady: true }),
      row("b", [{ key: "signature", status: "needs_investor", owner: "investor" }], { isTestInvestor: true }),
      row("c", [{ key: "acceptance", status: "not_started" }]),
    ])).toEqual([]);
  });
});
