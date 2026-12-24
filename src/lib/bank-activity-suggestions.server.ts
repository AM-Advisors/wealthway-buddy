import { assignmentValues, bankAssignmentSuggestions, exactBankDescription, unfinishedBankMatches, suggestionFingerprint, validateSuggestionReview, type BankActivityRow, type BankSuggestionReview, type SuggestionApproval } from "./bank-activity-model";
import { bankTxDirection } from "./fund-accounting-model";
import { db, categorizeTransaction, setTransactionVendor, tagTransaction } from "./fund-tabs.server";

/** Small same-fund reads only. No page of the visible list is treated as complete matching history. */
async function decorate(fundId: string, rows: any[]): Promise<BankActivityRow[]> {
  if (!rows.length) return [];
  const d = await db();
  const ids = rows.map((row) => String(row.id));
  const [tags, entries, receipts] = await Promise.all([
    d.from("fund_transaction_tags").select("bank_transaction_id,onboarding_id,asset_label,vendor_name").eq("offering_id", fundId).in("bank_transaction_id", ids),
    d.from("fund_ledger_entries").select("bank_transaction_id,category").eq("offering_id", fundId).in("bank_transaction_id", ids).is("voided_at", null),
    d.from("investor_onboarding_events").select("subject_id,onboarding_id").eq("event", "bank_transaction_matched").in("subject_id", ids),
  ]);
  if (tags.error || entries.error || receipts.error) throw new Error("Couldn't load matching history. Try again.");
  return rows.map((row) => ({ ...row, direction: bankTxDirection(row), tag: tags.data?.find((tag: any) => tag.bank_transaction_id === row.id) ?? null, books: entries.data?.find((entry: any) => entry.bank_transaction_id === row.id) ?? null, countedOnboardingId: receipts.data?.find((receipt: any) => receipt.subject_id === row.id)?.onboarding_id ?? null }));
}
async function targets(fundId: string, ids: string[]) {
  const { data, error } = await (await db()).from("bank_transactions").select("id,posted_on,amount_cents,name,description,direction").eq("offering_id", fundId).in("id", ids);
  if (error) throw new Error("Couldn't read those bank lines. Try again.");
  if (data?.length !== ids.length) throw new Error("One of those bank lines is not in this fund.");
  return decorate(fundId, data);
}
async function matchingHistory(fundId: string, row: BankActivityRow) {
  // A literal first token narrows the query, full normalized text then decides eligibility.
  const token = exactBankDescription(row).match(/[\p{L}\p{N}]+/u)?.[0];
  if (!token) return [];
  const pattern = `%${token.replace(/[\\%_]/g, "\\$&").replace(/[,()]/g, "").slice(0, 200)}%`;
  const d = await db();
  const matches: BankActivityRow[] = [];
  let cursor: string | null = null;
  let scanned = 0;
  for (;;) {
    let query = d.from("bank_transactions").select("id,posted_on,amount_cents,name,description,direction").eq("offering_id", fundId).or(`name.ilike.${pattern},description.ilike.${pattern}`).order("id").limit(200);
    if (cursor) query = query.gt("id", cursor);
    const { data, error } = await query;
    if (error) throw new Error("Couldn't load matching history. Try again.");
    if (!data?.length) break;
    scanned += data.length;
    if (scanned > 2000) throw new Error("Too many possible matches to review safely. Assign this line individually.");
    const exact = data.filter((other: any) => exactBankDescription(other) === exactBankDescription(row) && bankTxDirection(other) === row.direction);
    matches.push(...await decorate(fundId, exact));
    cursor = String(data[data.length - 1].id);
  }
  return matches;
}
export async function bankCompletionMatches(fundId: string, sourceId: string) {
  const source = (await targets(fundId, [sourceId]))[0]!;
  const matches = unfinishedBankMatches(source, await matchingHistory(fundId, source));
  return { ids: matches.slice(0, 20).map((row) => row.id), total: matches.length };
}

export async function bankSuggestions(fundId: string, ids: string[]): Promise<BankSuggestionReview[]> {
  const rows = await targets(fundId, [...new Set(ids)]);
  const history = new Map<string, BankActivityRow[]>();
  const result: BankSuggestionReview[] = [];
  for (const row of rows) {
    const key = `${row.direction}|${exactBankDescription(row)}`;
    if (!history.has(key)) history.set(key, await matchingHistory(fundId, row));
    result.push({ row, fingerprint: suggestionFingerprint(row), suggestions: bankAssignmentSuggestions(row, history.get(key)!) });
  }
  const investorIds = [...new Set(result.flatMap((review) => review.suggestions.filter((item) => item.field === "investor").flatMap((item) => item.choices.map((choice) => choice.value))))];
  if (investorIds.length) {
    const { data, error } = await (await db()).from("investor_onboardings").select("id").eq("offering_id", fundId).in("id", investorIds).is("removed_at", null);
    if (error) throw new Error("Couldn't check suggested investors. Try again.");
    const active = new Set((data ?? []).map((item: any) => String(item.id)));
    for (const review of result) review.suggestions = review.suggestions.map((item) => item.field === "investor" ? { ...item, choices: item.choices.filter((choice) => active.has(choice.value)) } : item).filter((item) => item.choices.length);
  }
  return result;
}
export async function approveBankSuggestions(uid: string, fundId: string, approvals: SuggestionApproval[], bulk: boolean) {
  const ids = approvals.map((item) => item.id);
  if (new Set(ids).size !== ids.length || (!bulk && ids.length !== 1)) throw new Error("Review each bank line once.");
  const reviews = await bankSuggestions(fundId, ids);
  // Validate the entire requested selection before changing any line.
  const refused = new Map<string, string>();
  for (const approval of approvals) {
    const review = reviews.find((item) => item.row.id === approval.id)!;
    const problem = validateSuggestionReview(review, approval);
    // One line alone fails loudly. In a selection, a changed line is reported and left untouched while the rest save.
    if (problem && !bulk) throw new Error(problem);
    if (problem) refused.set(approval.id, problem);
  }
  const outcomes: { id: string; funding: string; note: string | null; saved: boolean }[] = [];
  for (const approval of approvals) {
    if (refused.has(approval.id)) { outcomes.push({ id: approval.id, funding: "unchanged", note: refused.get(approval.id)!, saved: false }); continue; }
    // Re-read immediately before each save. Never use the client's current assignments.
    const current = (await targets(fundId, [approval.id]))[0]!;
    if (suggestionFingerprint(current) !== approval.fingerprint) {
      outcomes.push({ id: approval.id, funding: "unchanged", note: "This line changed. Refresh suggestions before approving.", saved: false });
      continue;
    }
    try {
      const values = approval.values;
      let funding = "label_only";
      let note: string | null = null;
      const existing = assignmentValues(current);
      if (values.investor) {
        const out = await tagTransaction(uid, fundId, { bankTransactionId: current.id, onboardingId: values.investor ?? existing.investor, assetLabel: null });
        funding = out.funding; note = out.note;
      }
      if (values.asset && !values.investor) {
        await tagTransaction(uid, fundId, { bankTransactionId: current.id, onboardingId: null, assetLabel: values.asset });
      }
      if (values.vendor) await setTransactionVendor(uid, fundId, [current.id], values.vendor);
      if (values.category) await categorizeTransaction(uid, fundId, current.id, values.category);
      outcomes.push({ id: current.id, funding, note, saved: true });
    } catch {
      outcomes.push({ id: current.id, funding: "check_line", note: "Not all suggestions were saved. Check this line before trying again.", saved: false });
    }
  }
  return { outcomes };
}
