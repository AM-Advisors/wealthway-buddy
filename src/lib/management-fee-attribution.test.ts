import { describe, expect, it } from "vitest";
import { managementFeeRecipient } from "./management-fee-attribution";
import { buildLedger, ledgerCsv, type LedgerEntry } from "./fund-ledger-model";

describe("management fees belong to the fund manager", () => {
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