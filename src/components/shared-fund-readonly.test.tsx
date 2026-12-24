// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  documents: [
    { key: "fund_file:1", source: "fund_file", id: "1", title: "Operating Agreement", detail: "oa.pdf", status: "signed", date: null, current: true },
  ] as any[],
}));

vi.mock("@tanstack/react-start", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@tanstack/react-start")>();
  return { ...actual, useServerFn: () => vi.fn() };
});
vi.mock("@tanstack/react-query", () => ({
  useQueryClient: () => ({ invalidateQueries: vi.fn() }),
  useMutation: () => ({ mutate: vi.fn(), isPending: false }),
  useQuery: () => ({ data: { documents: state.documents }, isPending: false, error: null }),
  useInfiniteQuery: () => ({ data: { pages: [] }, isPending: false, isLoading: false, error: null, hasNextPage: false, fetchNextPage: vi.fn() }),
}));
vi.mock("@/lib/fund-tabs.functions", async (importOriginal) => {
  // Every export is replaced with an inert stand-in, so a newly added function never breaks this read-only check.
  const actual = await importOriginal<Record<string, unknown>>();
  return Object.fromEntries(Object.keys(actual).map((name) => [name, {}]));
});
vi.mock("@/lib/fund-books.functions", () => ({
  addLiabilityFn: {}, applyStatementFn: {}, booksFiguresFn: {}, listLiabilitiesFn: {}, listStatementsFn: {}, removeStatementFn: {}, saveStatementDraftFn: {}, settleLiabilityFn: {}, statementDetailFn: {}, updateStatementLineFn: {}, uploadStatementFn: {},
}));
vi.mock("@/lib/shared-fund-records.functions", () => ({
  listSharedFundDocumentsFn: {}, openSharedFundDocumentFn: {}, openSharedFundStatementFn: {}, sharedFundBankingFn: {},
}));

import { Ledger, Transactions } from "./fund-tabs/banking-tab";
import { SharedFundDocuments } from "./shared-fund-records";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root;
let host: HTMLDivElement;

beforeEach(() => {
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
});

const books = {
  transactions: [{ id: "t1", posted_on: "2026-12-01", name: "Audit fee", amount_cents: 250000, direction: "out", books: { category: "Audit fees" }, tag: { onboarding_id: "i1", asset_label: null } },
    // One Related to choice per line: the asset sits on its own line.
    { id: "t2", posted_on: "2026-12-02", name: "Purchase", amount_cents: 100000, direction: "out", books: { category: "Investment purchase" }, tag: { onboarding_id: null, asset_label: "Example Asset" } }],
  investors: [{ id: "i1", name: "Example Investor" }],
  assets: ["Example Asset"],
  entries: [{ id: "e1", entry_date: "2026-12-01", description: "Audit fee", category: "Audit fees", direction: "out", amount_cents: 250000, voided_at: null },
    { id: "e2", entry_date: "2026-12-02", description: "Purchase", category: "Investment purchase", direction: "out", amount_cents: 100000, voided_at: null, bank_transaction_id: "t2" }],
  entryLinks: { t2: { bankTransactionId: "t2", statementId: "s1", statementName: "December.pdf", relatedTo: "Example Asset", relatedKind: "asset" } },
  report: { income: 0, expense: 250000, net: -250000, byCategory: [{ category: "Audit fees", inCents: 0, outCents: 250000 }] },
};

describe("auditor read-only presentation", () => {
  it("shows transaction and ledger records without editing actions", async () => {
    await act(async () => root.render(<><Transactions fundId="f1" d={books} readOnly /><Ledger fundId="f1" d={books} readOnly /></>));
    expect(document.body.textContent).toContain("Audit fees");
    expect(document.body.textContent).toContain("Example Investor");
    expect(document.body.textContent).toContain("Example Asset");
    expect(document.body.textContent).toContain("Recorded income and expenses");
    expect(document.body.textContent).not.toContain("Use suggested:");
    expect(document.body.querySelectorAll('table [role="combobox"], [role="checkbox"]').length).toBe(0);
    // Each books entry says where it came from, as plain text for a read-only viewer.
    expect(document.body.textContent).toContain("Entered in Bookkeeping");
    expect(document.body.textContent).toContain("Statement: December.pdf");
    expect(document.body.textContent).toContain("Asset: Example Asset");
    expect(host.querySelectorAll("a").length).toBe(0);
    expect(document.body.textContent).not.toContain("not in the books");
    expect(document.body.textContent).not.toContain("Add entry");
    expect(document.body.textContent).not.toContain("Void");
  });

  it("uses the full-fund summary even when the visible list is shorter", async () => {
    await act(async () => root.render(<Transactions fundId="f1" d={{ ...books, summary: { inCents: 0, outCents: 0, needCategory: 0, needVendor: 28 } }} readOnly />));
    expect(host.textContent).toContain("Not assigned");
    expect(host.textContent).toContain("28");
  });

  it("opens the bank line a books entry points to, and clears the link when it closes", async () => {
    const done = vi.fn();
    await act(async () => root.render(<Transactions fundId="f1" d={books} readOnly focusId="t2" onFocusDone={done} />));
    const sheet = document.body.querySelector('[role="dialog"]');
    expect(sheet?.textContent).toContain("Purchase");
    expect(sheet?.textContent).toContain("In the books under Investment purchase.");
    await act(async () => { document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })); });
    expect(done).toHaveBeenCalledTimes(1);
  });

  it("lists documents with Open only, never upload, delete or approval actions", async () => {
    await act(async () => root.render(<SharedFundDocuments fundId="f1" />));
    expect(document.body.textContent).toContain("Operating Agreement");
    expect(document.body.textContent).toContain("Open");
    expect(Array.from(document.querySelectorAll("button")).map((button) => button.textContent)).toEqual(["Open"]);
  });
});
