import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Fictional records only. This exercises the real bank-file handler without network calls.
const state = vi.hoisted(() => ({
  batch: {} as Record<string, any>,
  lines: [] as Array<Record<string, any>>,
  instructions: [] as Array<Record<string, any>>,
  payments: [] as Array<Record<string, any>>,
  events: [] as Array<Record<string, any>>,
  inserts: [] as Array<{ table: string; row: Record<string, any> }>,
}));

vi.mock("@/integrations/supabase/client.server", () => ({ supabaseAdmin: { from: query } }));
vi.mock("@/lib/distributions.server", () => ({
  proposeDistribution: vi.fn(),
  distributionAuthority: vi.fn(async () => ({ role: "harmonious" })),
  distributionRole: vi.fn(async () => ({ role: "harmonious" })),
  destinationFromRow: (row: any) => row ?? {},
  distributionBatchRow: async () => state.batch,
  recordDistributionEvent: async (event: Record<string, any>) => { state.events.push(event); },
  syncOpenLineDestinations: async () => [],
}));

function query(table: string) {
  const source = table === "distribution_lines" ? state.lines
    : table === "investor_payment_instructions" ? state.instructions
      : table === "distribution_payments" ? state.payments : [];
  let rows = [...source];
  const q: any = {
    select: () => q,
    eq: (key: string, value: unknown) => { rows = rows.filter((row) => row[key] === value); return q; },
    in: (key: string, values: unknown[]) => { rows = rows.filter((row) => values.includes(row[key])); return q; },
    order: () => q,
    range: (from: number, to: number) => { rows = rows.slice(from, to + 1); return q; },
    insert: (row: Record<string, any>) => { state.inserts.push({ table, row }); return q; },
    then: (resolve: (value: unknown) => unknown) => Promise.resolve(resolve({ data: rows, error: null })),
  };
  return q;
}

import { distributionBankFile } from "./distributions-inkind.server";

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-12-30T12:00:00Z"));
  state.batch = { id: "batch", offering_id: "fund", status: "approved", distribution_kind: "cash", batch_number: 7, payout_timing: "as_ready", payout_dates: [] };
  state.lines = [
    { id: "a", batch_id: "batch", display_name: "Alice Example", net_cents: 10000, cash_cents: 10000, gross_cents: 10000, destination_verified: true, payment_instruction_id: "ia", payout_date_choice: "2027-01-05", payout_group: null, payment_state: "pending" },
    { id: "b", batch_id: "batch", display_name: "Bob Example", net_cents: 20000, cash_cents: 20000, gross_cents: 20000, destination_verified: false, payment_instruction_id: "ib", payout_date_choice: "2027-01-05", payout_group: null, payment_state: "pending" },
    { id: "c", batch_id: "batch", display_name: "Carol Example", net_cents: 40000, cash_cents: 40000, gross_cents: 40000, destination_verified: true, payment_instruction_id: "ic", payout_date_choice: "2027-01-06", payout_group: null, payment_state: "pending" },
  ];
  state.instructions = [
    { id: "ia", beneficiaryName: "Alice Example", bankName: "Fictional Bank", routingNumber: "111000025", accountNumber: "123456789", method: "wire" },
    { id: "ib", beneficiaryName: "Bob Example", bankName: "Fictional Bank", routingNumber: "111000025", accountNumber: "987654321", method: "wire" },
    { id: "ic", beneficiaryName: "Carol Example", bankName: "Fictional Bank", routingNumber: "111000025", accountNumber: "555555555", method: "wire" },
  ];
  state.payments = [];
  state.events = [];
  state.inserts = [];
});

afterEach(() => vi.useRealTimers());

describe("date-specific distribution bank files", () => {
  it("re-derives the requested date and includes only its confirmed instructions", async () => {
    const result = await distributionBankFile("staff", "batch", null, "2027-01-05");
    expect(result.count).toBe(1);
    expect(result.skipped).toBe(1);
    expect(result.filename).toBe("distribution-7-bank-file-2027-01-05.csv");
    expect(result.csv).toContain("Alice Example");
    expect(result.csv).not.toContain("Bob Example");
    expect(result.csv).not.toContain("Carol Example");
    expect(result.bankRows).toEqual([
      ["Beneficiary", "Bank", "Routing / SWIFT", "Account", "Method", "Amount (USD)", "Reference"],
      ["Alice Example", "Fictional Bank", "111000025", "123456789", "wire", "100.00", "DIST 7"],
    ]);
    expect(state.inserts).toContainEqual({ table: "distribution_file_access", row: { batch_id: "batch", file_kind: "bank_file", actor_user_id: "staff" } });
    expect(state.events[0]).toMatchObject({ event: "distribution_bank_file_date_downloaded", detail: { paymentDate: "2027-01-05", lineIds: ["a"], skipped: 1 } });
  });

  it("allows an approved date group while other investors remain unapproved", async () => {
    state.batch["status"] = "final_approval";
    state.lines[0]!['approval_state'] = "approved";
    state.lines[1]!['approval_state'] = "draft";
    state.lines[2]!['approval_state'] = "draft";
    const result = await distributionBankFile("staff", "batch", null, "2027-01-05");
    expect(result.count).toBe(1);
    expect(result.skipped).toBe(1);
    expect(result.unapproved).toBe(1);
    await expect(distributionBankFile("staff", "batch", null, "2027-01-06")).rejects.toThrow("has final approval yet");
    await expect(distributionBankFile("staff", "batch")).rejects.toThrow("whole distribution is not approved");
  });

  it("keeps an unpaid chosen date available after UTC rolls over", async () => {
    vi.setSystemTime(new Date("2026-12-31T00:03:00Z"));
    state.batch = {
      ...state.batch,
      status: "final_approval",
      payout_timing: "set_dates",
      payout_dates: ["2026-12-30", "2027-01-05"],
    };
    state.lines = [
      { ...state.lines[0]!, approval_state: "approved", payout_date_choice: "2026-12-30" },
      { ...state.lines[1]!, approval_state: "draft", destination_verified: true, payout_date_choice: "2026-12-30" },
      { ...state.lines[2]!, approval_state: "draft", payout_date_choice: "2027-01-05" },
    ];
    const result = await distributionBankFile("staff", "batch", null, "2026-12-30");
    expect(result).toMatchObject({ count: 1, skipped: 1, unapproved: 1 });
    expect(result.csv).toContain("Alice Example");
    expect(result.csv).not.toContain("Bob Example");
  });

  it("does not include an investor whose payment is already recorded", async () => {
    state.payments = [{ distribution_line_id: "a", batch_id: "batch", status: "confirmed" }];
    await expect(distributionBankFile("staff", "batch", null, "2027-01-06")).resolves.toMatchObject({ count: 1 });
    state.payments = [{ distribution_line_id: "c", batch_id: "batch", status: "confirmed" }];
    await expect(distributionBankFile("staff", "batch", null, "2027-01-06")).rejects.toThrow("No unpaid investors");
  });
});
