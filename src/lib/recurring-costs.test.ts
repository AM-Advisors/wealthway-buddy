import { describe, expect, it } from "vitest";
import { findRepeatCosts } from "./recurring-costs";

const t = (id: string, d: string, c: number, name: string, direction: "in" | "out" = "out") => ({ id, posted_on: d, amount_cents: c, name, direction });

describe("findRepeatCosts", () => {
  it("groups repeat wire fees despite reference numbers and finds a monthly cadence", () => {
    const r = findRepeatCosts([t("a", "2026-01-05", 2500, "OUTGOING WIRE FEE 1234"), t("b", "2026-02-04", 2500, "OUTGOING WIRE FEE 9876"), t("c", "2026-03-06", 2500, "OUTGOING WIRE FEE 5555")]);
    expect(r).toHaveLength(1);
    expect(r[0]!.count).toBe(3);
    expect(r[0]!.cadence).toBe("Monthly");
    expect(r[0]!.category).toBe("Wire transfer fee");
    expect(r[0]!.nextExpected).toBe("2026-04-05");
  });
  it("recognizes Harmonious and insurance and yearly cadence", () => {
    const r = findRepeatCosts([t("a", "2025-03-01", 100000, "Harmonious invoice"), t("b", "2026-03-01", 100000, "Harmonious invoice"), t("c", "2025-06-01", 50000, "D&O insurance premium"), t("d", "2025-09-01", 50000, "D&O insurance premium")]);
    expect(r.find((x) => x.category === "Harmonious fees")?.cadence).toBe("Yearly");
    expect(r.find((x) => x.category === "Insurance")?.cadence).toBe("Quarterly");
  });
  it("ignores single payments and incoming money", () => {
    expect(findRepeatCosts([t("a", "2026-01-01", 100, "Legal"), t("b", "2026-01-01", 100, "Wire in", "in"), t("c", "2026-02-01", 100, "Wire in", "in")])).toEqual([]);
  });
});
