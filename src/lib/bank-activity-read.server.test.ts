import { describe, expect, it } from "vitest";
import { readFundBankActivity } from "./bank-activity-read.server";

function fakeTable(rows: any[], calls: number[][]) {
  const query: any = {
    select: () => query,
    eq: () => query,
    order: () => query,
    range: (from: number, to: number) => {
      calls.push([from, to]);
      return Promise.resolve({ data: rows.slice(from, to + 1), error: null });
    },
  };
  return query;
}

describe("full-fund Bank activity reads", () => {
  it("pages past 300 lines and keeps categories, tags and counted investors", async () => {
    const txns = Array.from({ length: 1001 }, (_, index) => ({
      id: `tx-${index}`, posted_on: "2026-01-01", amount_cents: 100, name: `Line ${index}`,
      description: "", direction: "in", matched_invoice_id: null, matched_application_id: null,
    }));
    const calls: number[][] = [];
    const d = {
      from: (table: string) => {
        if (table === "bank_transactions") return fakeTable(txns, calls);
        if (table === "fund_transaction_tags") return fakeTable([{ bank_transaction_id: "tx-1", vendor_name: "Vendor" }], []);
        if (table === "fund_ledger_entries") return fakeTable([{ id: "entry-1", bank_transaction_id: "tx-0", category: "Capital contribution", voided_at: null }], []);
        return fakeTable([{ subject_id: "tx-2", onboarding_id: "onboarding-3" }], []);
      },
    };
    const result = await readFundBankActivity(d, "fund-1");
    expect(result.transactions).toHaveLength(1001);
    expect(calls).toEqual([[0, 999], [1000, 1999]]);
    expect(result.transactions[0]?.books?.category).toBe("Capital contribution");
    expect(result.transactions[1]?.tag?.vendor_name).toBe("Vendor");
    expect(result.transactions[2]?.countedOnboardingId).toBe("onboarding-3");
  });
});
