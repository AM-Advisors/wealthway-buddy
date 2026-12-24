// Server-only: one full-fund Bank activity read for the money screens.
// The caller must already have checked exact-fund access. Read-only; no funding or books writes.
import { bankTxDirection } from "./fund-accounting-model";
import { bankReceiptAllocations, legacyReceiptInvestor, singleReceiptInvestor, type BankReceiptAllocation } from "./bank-receipt-allocations";
import type { BankActivityRow } from "./bank-activity-model";

const PAGE = 1000;

type PageResult = { data: unknown[] | null; error: unknown };

async function everyRow(read: (from: number, to: number) => PromiseLike<PageResult>): Promise<any[]> {
  const rows: any[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await read(from, from + PAGE - 1);
    if (error) throw new Error("Couldn't load this fund's bank activity. Try again.");
    const page = (data ?? []) as any[];
    rows.push(...page);
    if (page.length < PAGE) return rows;
  }
}

export type FundBankActivityRead = {
  transactions: BankActivityRow[];
  entries: any[];
  tags: any[];
  countedByTx: ReadonlyMap<string, string>;
  countedAllocationsByTx: ReadonlyMap<string, BankReceiptAllocation[]>;
};

/** Read every bank line in pages, with the same live category and investor labels on every screen. */
export async function readFundBankActivity(d: any, fundId: string): Promise<FundBankActivityRead> {
  const [txns, tags, entries, counted] = await Promise.all([
    everyRow((from, to) => d.from("bank_transactions")
      .select("id, posted_on, amount_cents, name, description, direction, matched_invoice_id, matched_application_id")
      .eq("offering_id", fundId).order("posted_on", { ascending: false }).order("id", { ascending: false }).range(from, to)),
    everyRow((from, to) => d.from("fund_transaction_tags").select("*")
      .eq("offering_id", fundId).order("bank_transaction_id").range(from, to)),
    everyRow((from, to) => d.from("fund_ledger_entries").select("*")
      .eq("offering_id", fundId).order("entry_date", { ascending: false }).order("id", { ascending: false }).range(from, to)),
    everyRow((from, to) => d.from("investor_onboarding_events").select("subject_id, onboarding_id, detail")
      .eq("offering_id", fundId).eq("event", "bank_transaction_matched").order("id").range(from, to)),
  ]);
  const tagMap = new Map(tags.map((tag) => [String(tag.bank_transaction_id), tag]));
  const live = entries.filter((entry) => !entry.voided_at);
  const catByTx = new Map<string, { id: string; category: string }>();
  for (const entry of live) {
    if (entry.bank_transaction_id) catByTx.set(String(entry.bank_transaction_id), { id: String(entry.id), category: String(entry.category) });
  }
  const countedEventsByTx = new Map<string, any[]>();
  for (const event of counted) {
    if (!event.subject_id) continue;
    const key = String(event.subject_id);
    countedEventsByTx.set(key, [...(countedEventsByTx.get(key) ?? []), event]);
  }
  const countedByTx = new Map<string, string>();
  const countedAllocationsByTx = new Map<string, BankReceiptAllocation[]>();
  for (const [key, events] of countedEventsByTx) {
    const allocations = bankReceiptAllocations(events);
    countedAllocationsByTx.set(key, allocations);
    const single = singleReceiptInvestor(allocations) ?? (allocations.length === 0 ? legacyReceiptInvestor(events) : null);
    if (single) countedByTx.set(key, single);
  }
  const transactions = txns.map((tx) => ({
    ...tx,
    direction: bankTxDirection(tx),
    tag: tagMap.get(String(tx.id)) ?? null,
    books: catByTx.get(String(tx.id)) ?? null,
    countedOnboardingId: countedByTx.get(String(tx.id)) ?? null,
    countedAllocations: countedAllocationsByTx.get(String(tx.id)) ?? [],
  }));
  return { transactions, entries, tags, countedByTx, countedAllocationsByTx };
}
