import { beforeEach, describe, expect, it, vi } from "vitest";
const state = vi.hoisted(() => ({ tables: {} as Record<string, any[]>, calls: [] as { table: string; filters: [string, string, any][] }[], fail: "", category: vi.fn(), vendor: vi.fn(), tag: vi.fn(), upsert: vi.fn() }));
vi.mock("./fund-tabs.server", () => ({
  db: async () => ({ from: (table: string) => {
    const filters: [string, string, any][] = []; let limit = 1000; let sort = ""; let inserted: any = null;
    const builder: any = {
      select: () => builder,
      eq: (field: string, value: any) => { filters.push([field, "eq", value]); return builder; },
      is: (field: string, value: any) => { filters.push([field, "eq", value]); return builder; },
      in: (field: string, value: any[]) => { filters.push([field, "in", value]); return builder; },
      gt: (field: string, value: any) => { filters.push([field, "gt", value]); return builder; },
      or: () => builder,
      order: (field: string) => { sort = field; return builder; },
      limit: (value: number) => { limit = value; return builder; },
      upsert: (value: any) => { inserted = value; state.upsert(value); return builder; },
      then: (resolve: any) => {
        state.calls.push({ table, filters });
        let rows = (state.tables[table] ?? []).filter((row) => filters.every(([field, op, value]) => op === "in" ? value.includes(row[field]) : op === "gt" ? row[field] > value : row[field] === value));
        if (sort) rows = [...rows].sort((a, b) => String(a[sort]).localeCompare(String(b[sort])));
        return Promise.resolve({ data: inserted ? [] : rows.slice(0, limit), error: state.fail === table ? { message: "failure" } : null }).then(resolve);
      },
    }; return builder;
  } }),
  categorizeTransaction: state.category, setTransactionVendor: state.vendor, tagTransaction: state.tag,
}));
import { bankSuggestions, bankCompletionMatches, approveBankSuggestions } from "./bank-activity-suggestions.server";
const fund = "fund";
const tx = (id: string, offering_id = fund, name = "SAME DESCRIPTION") => ({ id, offering_id, name, description: null, direction: "out", amount_cents: -1000, posted_on: "2026-01-01" });
beforeEach(() => {
  vi.clearAllMocks(); state.calls = []; state.fail = "";
  state.tables = { bank_transactions: [tx("target"), tx("source"), tx("other-fund", "private")], fund_transaction_tags: [{ offering_id: fund, bank_transaction_id: "source", vendor_name: "Saved Vendor", asset_label: "Saved Asset" }, { offering_id: "private", bank_transaction_id: "other-fund", vendor_name: "Wrong Vendor" }], fund_ledger_entries: [], investor_onboarding_events: [], investor_onboardings: [{ id: "investor", offering_id: fund, removed_at: null }] };
  state.tag.mockResolvedValue({ funding: "label_only", note: null });
});
describe("same-fund server suggestion readers and approvals", () => {
  it("discovers unfinished same-fund matches without writes or replacing assigned lines", async () => {
    state.tables['fund_transaction_tags'] = [{ offering_id: fund, bank_transaction_id: "source", vendor_name: "Saved Vendor" }];
    state.tables['bank_transactions']!.push(tx("assigned"), tx("counted"), tx("different", fund, "DIFFERENT"));
    state.tables['fund_transaction_tags']!.push({ offering_id: fund, bank_transaction_id: "assigned", vendor_name: "Keep Vendor" });
    state.tables['investor_onboarding_events']!.push({ event: "bank_transaction_matched", subject_id: "counted", onboarding_id: "investor" });
    expect(await bankCompletionMatches(fund, "source")).toEqual({ ids: ["target"], total: 1 });
    expect(state.vendor).not.toHaveBeenCalled(); expect(state.tag).not.toHaveBeenCalled();
  });
  it("refuses completion discovery for a source outside the fund", async () => {
    await expect(bankCompletionMatches(fund, "other-fund")).rejects.toThrow(/not in this fund/);
  });
  it("caps review at 20 while reporting all discovered matches", async () => {
    state.tables['fund_transaction_tags'] = [{ offering_id: fund, bank_transaction_id: "source", vendor_name: "Saved Vendor" }];
    state.tables['bank_transactions'] = [tx("source"), ...Array.from({ length: 25 }, (_, i) => tx(`target-${i}`))];
    const result = await bankCompletionMatches(fund, "source");
    expect(result.total).toBe(25); expect(result.ids).toHaveLength(20);
  });
  it("reads only source records from the authorized fund", async () => {
    const [review] = await bankSuggestions(fund, ["target"]);
    expect(review?.suggestions.find((item) => item.field === "vendor")?.choices.map((choice) => choice.value)).toEqual(["Saved Vendor"]);
    expect(state.calls.filter((call) => call.table === "bank_transactions").every((call) => call.filters.some(([field, op, value]) => field === "offering_id" && op === "eq" && value === fund))).toBe(true);
  });
  it("refuses a target outside the fund", async () => expect(bankSuggestions(fund, ["other-fund"])).rejects.toThrow(/not in this fund/));
  it("continues matching reads when the service returns short pages", async () => {
    state.tables['bank_transactions'] = Array.from({ length: 250 }, (_, i) => tx(`source-${String(i).padStart(3, "0")}`)); state.tables['bank_transactions'].push(tx("target"));
    state.tables['fund_transaction_tags']!.push({ offering_id: fund, bank_transaction_id: "source-249", vendor_name: "Later Vendor" });
    expect((await bankSuggestions(fund, ["target"]))[0]?.suggestions.find((item) => item.field === "vendor")?.choices[0]?.value).toBe("Later Vendor");
  });
  it("fails visibly instead of treating unreadable history as no match", async () => { state.fail = "fund_transaction_tags"; await expect(bankSuggestions(fund, ["target"])).rejects.toThrow(/matching history/); });
  it("validates stale approval before any write", async () => {
    const review = (await bankSuggestions(fund, ["target"]))[0]!;
    state.tables['fund_transaction_tags']!.push({ offering_id: fund, bank_transaction_id: "target", vendor_name: "Someone changed it" });
    await expect(approveBankSuggestions("staff", fund, [{ id: "target", fingerprint: review.fingerprint, values: { vendor: "Saved Vendor" } }], false)).rejects.toThrow(/line changed/);
    expect(state.vendor).not.toHaveBeenCalled();
  });
  it("revalidates source assignments instead of trusting proposed values", async () => {
    const review = (await bankSuggestions(fund, ["target"]))[0]!;
    await expect(approveBankSuggestions("staff", fund, [{ id: "target", fingerprint: review.fingerprint, values: { vendor: "Not recorded" } }], false)).rejects.toThrow(/match changed/);
    expect(state.vendor).not.toHaveBeenCalled();
  });
  it("saves several selected investor matches through the canonical match engine, one result per line", async () => {
    state.tables['bank_transactions'] = [tx("target"), tx("second"), tx("source")].map((row) => ({ ...row, direction: "in", amount_cents: 1000 }));
    state.tables['fund_transaction_tags'] = [{ offering_id: fund, bank_transaction_id: "source", onboarding_id: "investor" }];
    state.tag.mockResolvedValueOnce({ funding: "counted", note: null }).mockResolvedValueOnce({ funding: "already_counted", note: "Earlier receipt found" });
    const reviews = await bankSuggestions(fund, ["target", "second"]);
    const result = await approveBankSuggestions("staff", fund, reviews.map((review) => ({ id: review.row.id, fingerprint: review.fingerprint, values: { investor: "investor" } })), true);
    expect(result.outcomes).toEqual([{ id: "target", saved: true, funding: "counted", note: null }, { id: "second", saved: true, funding: "already_counted", note: "Earlier receipt found" }]);
    expect(state.tag).toHaveBeenCalledTimes(2);
  });
  it("leaves a changed line untouched and still saves the other selected lines", async () => {
    state.tables['bank_transactions']!.push(tx("second"));
    const reviews = await bankSuggestions(fund, ["target", "second"]);
    state.tables['fund_transaction_tags']!.push({ offering_id: fund, bank_transaction_id: "target", vendor_name: "Someone changed it" });
    const result = await approveBankSuggestions("staff", fund, reviews.map((review) => ({ id: review.row.id, fingerprint: review.fingerprint, values: { vendor: "Saved Vendor" } })), true);
    expect(result.outcomes).toMatchObject([{ id: "target", saved: false, funding: "unchanged" }, { id: "second", saved: true }]);
    expect(state.vendor).toHaveBeenCalledTimes(1); expect(state.vendor).toHaveBeenCalledWith("staff", fund, ["second"], "Saved Vendor");
  });
  it("reports a failed save on one line without claiming it and without stopping the rest", async () => {
    state.tables['bank_transactions']!.push(tx("second"));
    state.tag.mockRejectedValueOnce(new Error("no"));
    const reviews = await bankSuggestions(fund, ["target", "second"]);
    const result = await approveBankSuggestions("staff", fund, reviews.map((review) => ({ id: review.row.id, fingerprint: review.fingerprint, values: { asset: "Saved Asset" } })), true);
    expect(result.outcomes).toMatchObject([{ id: "target", saved: false, funding: "check_line" }, { id: "second", saved: true }]);
  });
  it("refuses the same line twice in one selection", async () => {
    const review = (await bankSuggestions(fund, ["target"]))[0]!;
    const one = { id: "target", fingerprint: review.fingerprint, values: { vendor: "Saved Vendor" } };
    await expect(approveBankSuggestions("staff", fund, [one, one], true)).rejects.toThrow(/once/);
    expect(state.vendor).not.toHaveBeenCalled();
  });
  it("asset-only approvals do not invoke the funding match engine", async () => {
    const review = (await bankSuggestions(fund, ["target"]))[0]!;
    expect(await approveBankSuggestions("staff", fund, [{ id: "target", fingerprint: review.fingerprint, values: { asset: "Saved Asset" } }], false)).toMatchObject({ outcomes: [{ saved: true, funding: "label_only" }] });
    expect(state.tag).toHaveBeenCalledWith("staff", fund, { bankTransactionId: "target", onboardingId: null, assetLabel: "Saved Asset" }); expect(state.upsert).not.toHaveBeenCalled();
  });
  it("individual investor approval reuses the canonical match outcome", async () => {
    state.tables['bank_transactions'] = [tx("target"), tx("source")].map((row) => ({ ...row, direction: "in", amount_cents: 1000 }));
    state.tables['fund_transaction_tags']![0].onboarding_id = "investor"; state.tag.mockResolvedValue({ funding: "not_counted", note: "Receipt needs review" });
    const review = (await bankSuggestions(fund, ["target"]))[0]!;
    expect(await approveBankSuggestions("staff", fund, [{ id: "target", fingerprint: review.fingerprint, values: { investor: "investor" } }], false)).toMatchObject({ outcomes: [{ saved: true, funding: "not_counted", note: "Receipt needs review" }] });
    expect(state.tag).toHaveBeenCalledWith("staff", fund, { bankTransactionId: "target", onboardingId: "investor", assetLabel: null });
  });
});
