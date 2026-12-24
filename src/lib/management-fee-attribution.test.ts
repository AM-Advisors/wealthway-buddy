import { describe, expect, it } from "vitest";
import { fundFeeManagerNames, managementFeeChoices, managementFeeRecipient } from "./management-fee-attribution";
import { buildLedger, ledgerCsv, type LedgerEntry } from "./fund-ledger-model";

describe("management fees belong to the fund manager", () => {
  it("combines the document manager with only current exact-fund team names", () => {
    expect(fundFeeManagerNames("fund-a", "Example GP LLC", [
      { offering_id: "fund-a", full_name: "Casey Manager", team_role: "gp" },
      { offering_id: "fund-a", full_name: " casey  manager ", team_role: "manager" },
      { offering_id: "fund-b", full_name: "Other Fund Manager", team_role: "gp" },
      { offering_id: "fund-a", full_name: "Former Manager", team_role: "manager", removed_at: "2026-01-01" },
      { offering_id: "fund-a", full_name: "Auditor", team_role: "auditor" },
    ], [{ offering_id: "fund-a", name: "Signed-in Manager" }, { offering_id: "fund-b", name: "Other Account" }])).toEqual(["Example GP LLC", "Casey Manager", "Auditor", "Signed-in Manager"]);
    expect(fundFeeManagerNames("fund-a", null, [])).toEqual([]);
  });
  it("offers the separate manager section only for Management fee", () => {
    expect(managementFeeChoices("Management fee", ["Example GP LLC"])).toEqual(["Example GP LLC"]);
    for (const category of [null, "Harmonious fees", "Administration fee", "Return of Capital"]) expect(managementFeeChoices(category, ["Example GP LLC"])).toEqual([]);
  });
  it("offers other team members and deduplicates explicitly saved fee names without changing team roles", () => {
    const team = [{ offering_id: "1836", full_name: "Christopher Smith", team_role: "member" }, { offering_id: "1836", full_name: "Alexander Canetti", team_role: "member" }];
    const names = fundFeeManagerNames("1836", null, team);
    expect(names).toEqual(["Christopher Smith", "Alexander Canetti"]);
    expect(managementFeeChoices("Management fee", names, [" christopher  smith ", "Additional Person"])).toEqual(["Christopher Smith", "Alexander Canetti", "Additional Person"]);
    expect(managementFeeChoices("Return of Capital", names, ["Additional Person"])).toEqual([]);
    expect(team.map((member) => member.team_role)).toEqual(["member", "member"]);
  });
  it("uses the recorded manager, never Harmonious charges or an inferred person", () => {
    expect(managementFeeRecipient("Management fee", " Example GP LLC ")).toBe("Fund manager: Example GP LLC");
    expect(managementFeeRecipient("Management fee", null)).toBe("Fund manager: name not recorded");
    expect(managementFeeRecipient("Harmonious fees", "Example GP LLC")).toBeNull();
    expect(managementFeeRecipient("Administration fee", "Example GP LLC")).toBeNull();
  });
  it("associates fee lines without changing amounts, descriptions, balances or retained corrections", () => {
    const entry: LedgerEntry = { id: "fee", entry_date: "2026-12-01", description: "Original fee", category: "Management fee", direction: "out", amount_cents: 150000, bank_transaction_id: "bank", voided: false, void_reason: null };
    const entries = [entry, { ...entry, id: "old", voided: true, void_reason: "Corrected" }];
    const ledger = buildLedger(entries, "2026-01-01", "2026-12-31", "Example GP LLC");
    const fee = ledger.accounts.find((a) => a.key === "Management fee")!;
    expect(fee.closingCents).toBe(150000);
    expect(ledger.agrees).toBe(true);
    expect(fee.lines.map((l) => l.attributedTo)).toEqual(["Fund manager: Example GP LLC", "Fund manager: Example GP LLC"]);
    expect(fee.lines[0]?.description).toBe("Original fee");
    expect(entries[0]).toEqual(entry);
    expect(ledgerCsv(ledger.accounts)).toContain("Fund manager: Example GP LLC");
  });
});