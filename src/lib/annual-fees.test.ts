import { describe, expect, it, vi } from "vitest";
import {
  annualFeeBatchSchema,
  annualFeeCompletedOn,
  annualFeeTitle,
  annualFeeTypeOf,
  annualFeeYearLabel,
  copyAnnualFeeToNextYear,
  defaultAnnualFeeYear,
} from "./annual-fees";
import { saveAnnualFeeBatch } from "./annual-fees.server";

const entry = {
  id: null,
  feeType: "franchise_tax" as const,
  feeYear: 2025,
  state: "DE",
  description: "Annual LLC franchise tax",
  amountCents: 30000,
  dueDate: "2026-06-01",
  filedOn: null,
  paidOn: null,
  confirmation: "",
  linkUrl: "",
};

describe("annual fee years and categories", () => {
  it("defaults franchise tax to the prior year and other annual charges to the due year", () => {
    expect(defaultAnnualFeeYear("franchise_tax", "2027-06-01")).toBe(2026);
    expect(defaultAnnualFeeYear("registered_agent", "2027-06-01")).toBe(2027);
    expect(defaultAnnualFeeYear("annual_report", "2027-05-01")).toBe(2027);
    expect(defaultAnnualFeeYear("registered_agent", null, "2026-12-15")).toBe(2026);
  });

  it("copies reusable details to the next year without completion or receipt details", () => {
    const copied = copyAnnualFeeToNextYear({
      ...entry,
      id: "11111111-1111-1111-1111-111111111111",
      key: "original",
      filedOn: "2026-06-01",
      paidOn: "2026-06-01",
      confirmation: "CONFIRMED",
      linkUrl: "https://example.com/receipt",
    });
    expect(copied).toMatchObject({
      id: null,
      feeYear: 2026,
      state: "DE",
      description: "Annual LLC franchise tax",
      amountCents: 30000,
      dueDate: null,
      filedOn: null,
      paidOn: null,
      confirmation: "",
      linkUrl: "",
    });
  });

  it("does not invent a year when copying a legacy entry without one", () => {
    expect(copyAnnualFeeToNextYear({ ...entry, feeYear: null }).feeYear).toBeNull();
  });

  it("labels each category and preserves an existing row with no year", () => {
    expect(annualFeeTitle({ state: "CA", fee_type: "registered_agent", fee_year: 2025 })).toBe(
      "CA Registered agent · 2025",
    );
    expect(annualFeeYearLabel(null)).toBe("Year not recorded");
    expect(annualFeeTypeOf("legacy")).toBe("other");
  });

  it("uses either a filing or payment date as completion", () => {
    expect(annualFeeCompletedOn({ filed_on: "2026-06-01", paid_on: null })).toBe("2026-06-01");
    expect(annualFeeCompletedOn({ filed_on: null, paid_on: "2026-05-15" })).toBe("2026-05-15");
    expect(annualFeeCompletedOn({ filed_on: null, paid_on: null })).toBeNull();
  });

  it("rejects an invalid year and an undescribed Other fee", () => {
    expect(
      annualFeeBatchSchema.safeParse({
        fundId: crypto.randomUUID(),
        entries: [{ ...entry, feeYear: 1999 }],
      }).success,
    ).toBe(false);
    expect(
      annualFeeBatchSchema.safeParse({
        fundId: crypto.randomUUID(),
        entries: [{ ...entry, feeType: "other", description: "" }],
      }).success,
    ).toBe(false);
  });
});

describe("annual fee batch saving", () => {
  it("passes all validated years to one atomic database call", async () => {
    const rpc = vi.fn().mockResolvedValue({ data: { count: 2 }, error: null });
    const fundId = crypto.randomUUID();
    const result = await saveAnnualFeeBatch({ rpc }, "actor", {
      fundId,
      entries: [entry, { ...entry, feeYear: 2026, dueDate: "2027-06-01" }],
    });
    expect(result).toEqual({ count: 2 });
    expect(rpc).toHaveBeenCalledTimes(1);
    expect(rpc.mock.calls[0]?.[1]._entries.map((x: { fee_year: number }) => x.fee_year)).toEqual([
      2025, 2026,
    ]);
  });

  it("does not start a database write when any row in a mixed batch is invalid", async () => {
    const rpc = vi.fn();
    await expect(
      saveAnnualFeeBatch({ rpc }, "actor", {
        fundId: crypto.randomUUID(),
        entries: [entry, { ...entry, feeYear: 1999 }],
      }),
    ).rejects.toThrow();
    expect(rpc).not.toHaveBeenCalled();
  });
});
