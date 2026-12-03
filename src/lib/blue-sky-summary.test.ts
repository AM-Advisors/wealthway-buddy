import { describe, expect, it } from "vitest";
import { blueSkySummary, MISSING_STATE } from "./blue-sky-summary";
const inv = (id: string, region: string | null, amountCents: number, joinedOn: string, closedOn: string | null = null) => ({ id, name: id, region, amountCents, joinedOn, closedOn });
describe("blue sky summary", () => {
  const r = blueSkySummary(
    [inv("a", "TX", 5000000, "2026-05-01", "2026-06-01"), inv("b", "Texas", 2500000, "2026-07-01"), inv("c", null, 100, "2026-05-02"), inv("d", "CA", 1000, "2026-05-03")],
    [{ state: "TX", status: "filed", filedOn: "2026-06-10", confirmation: "X1" }],
  );
  it("groups investors by state with counts and amounts", () => {
    const tx = r.states.find((s) => s.state === "TX")!;
    expect(tx.investors).toBe(2); expect(tx.amountCents).toBe(7500000); expect(tx.firstJoinedOn).toBe("2026-05-01"); expect(tx.closeDates).toEqual(["2026-06-01"]);
  });
  it("totals every investor including missing state", () => { expect(r.totalInvestors).toBe(4); expect(r.totalCents).toBe(7501100); expect(r.states.at(-1)!.state).toBe(MISSING_STATE); });
  it("flags investors who joined after the state was filed", () => {
    const tx = r.states.find((s) => s.state === "TX")!;
    expect(tx.rows.find((x) => x.id === "b")!.joinedAfterFiling).toBe(true); expect(tx.rows.find((x) => x.id === "a")!.joinedAfterFiling).toBe(false);
  });
  it("marks unfiled states as needed", () => { expect(r.states.find((s) => s.state === "CA")!.filing).toBe("needed"); expect(r.states.find((s) => s.state === "TX")!.filing).toBe("filed"); });
});
