import { bankTxDirection } from "./fund-accounting-model";
// Server-only: bank statement ingestion, asset marks, and books-derived figures for one fund.
// Records history only - never moves money, never files anything.
import { assertFund, db, isStaff } from "@/lib/fund-tabs.server";
import { assertFundBankingRead } from "@/lib/fund-team-read.server";
import { STATEMENT_CATEGORIES, statementCopyOf, type StatementCopyIdentity, statementLineBooksAction, statementLineError, balanceTie, dedupeKey, fundLineKey, statementLineKeys, ruleCategory, statementWireFeeDefaults, type Entry } from "@/lib/fund-books-model";
import { statementAccountKey, statementAccountLabel, statementPage, type StatementListItem, type StatementListOptions } from "@/lib/statement-list-model";
import { bankActivitySummary } from "./bank-activity-model";
import { readFundBankActivity } from "./bank-activity-read.server";
import { bankReceiptAllocations, legacyReceiptInvestor, singleReceiptInvestor } from "./bank-receipt-allocations";

import { blanksToFill, withActivity, type ActivityRecord } from "@/lib/statement-activity-link";

const BUCKET = "manager-uploads";
const MODEL = "google/gemini-2.5-flash";

/** Live books entries with the investor each bank line was tagged to. */
export async function bookEntries(fundId: string): Promise<Entry[]> {
  const d = await db();
  const [{ data: entries }, { data: tags }] = await Promise.all([
    d.from("fund_ledger_entries").select("entry_date, category, direction, amount_cents, bank_transaction_id").eq("offering_id", fundId).is("voided_at", null),
    d.from("fund_transaction_tags").select("bank_transaction_id, onboarding_id").eq("offering_id", fundId),
  ]);
  const tag = new Map(((tags ?? []) as any[]).map((t) => [String(t.bank_transaction_id), t.onboarding_id ?? null]));
  return ((entries ?? []) as any[]).map((e) => ({ entry_date: String(e.entry_date), category: String(e.category), direction: e.direction, amount_cents: Number(e.amount_cents), onboarding_id: e.bank_transaction_id ? tag.get(String(e.bank_transaction_id)) ?? null : null }));
}

type Parsed = { bank_name?: string | null; account_mask?: string | null; period_start?: string | null; period_end?: string | null; opening_balance?: number | null; closing_balance?: number | null;
  transactions: { date: string; description: string; amount: number; direction: "in" | "out"; category?: string | null; investor_name?: string | null }[] };

async function readWithAi(fileName: string, contentType: string, base64: string, investors: string[]): Promise<Parsed> {
  const apiKey = process.env["LOVABLE_API_KEY"];
  if (!apiKey) throw new Error("The statement reader isn't available right now.");
  const isText = /csv|text/.test(contentType) || /\.(csv|txt)$/i.test(fileName);
  const doc = isText
    ? { type: "text", text: `Statement file ${fileName}:\n${Buffer.from(base64, "base64").toString("utf8").slice(0, 300_000)}` }
    : { type: "file", file: { filename: fileName, file_data: `data:${contentType || "application/pdf"};base64,${base64}` } };
  const res = await fetch("https://ai.gateway.lovable.dev/v1/chat/completions", {
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      model: MODEL,
      messages: [
        { role: "system", content: "You read bank statements for an investment fund. Extract every transaction exactly as printed. Amounts are positive dollars; direction 'in' for deposits/credits, 'out' for withdrawals/debits. Dates as YYYY-MM-DD. Suggest a category from the allowed list and, when a deposit looks like an investor wire, the investor's name from the provided list. Never invent transactions." },
        { role: "user", content: [{ type: "text", text: `Allowed categories: ${STATEMENT_CATEGORIES.join("; ")}\nKnown investors: ${investors.join("; ") || "none"}` }, doc] },
      ],
      tools: [{ type: "function", function: { name: "report_statement", description: "Report the statement.", parameters: { type: "object", properties: {
        bank_name: { type: ["string", "null"] }, account_mask: { type: ["string", "null"], description: "last 4 digits only" },
        period_start: { type: ["string", "null"] }, period_end: { type: ["string", "null"] },
        opening_balance: { type: ["number", "null"] }, closing_balance: { type: ["number", "null"] },
        transactions: { type: "array", items: { type: "object", properties: {
          date: { type: "string" }, description: { type: "string" }, amount: { type: "number" }, direction: { type: "string", enum: ["in", "out"] },
          category: { type: ["string", "null"], enum: [...STATEMENT_CATEGORIES, null] }, investor_name: { type: ["string", "null"] },
        }, required: ["date", "description", "amount", "direction"] } },
      }, required: ["transactions"] } } }],
      tool_choice: { type: "function", function: { name: "report_statement" } },
    }),
  });
  if (res.status === 429) throw new Error("The statement reader is busy. Please try again in a minute.");
  if (res.status === 402) throw new Error("The statement reader is out of credits. Please contact Harmonious.");
  if (!res.ok) { console.error("statement read failed", res.status, await res.text().catch(() => "")); throw new Error("Couldn't read that statement. Try a clearer PDF or a CSV export."); }
  const json: any = await res.json();
  const args = json?.choices?.[0]?.message?.tool_calls?.[0]?.function?.arguments;
  const parsed = typeof args === "string" ? JSON.parse(args) : args;
  if (!parsed || !Array.isArray(parsed.transactions)) throw new Error("Couldn't find transactions in that statement.");
  return parsed as Parsed;
}

const cents = (n: unknown) => (typeof n === "number" && Number.isFinite(n) ? Math.round(n * 100) : null);
const isDate = (s: unknown): s is string => typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s);

export async function uploadStatement(uid: string, fundId: string, f: { fileName: string; contentType: string; base64: string }) {
  await assertFund(uid, fundId);
  const bytes = Buffer.from(f.base64, "base64");
  if (bytes.byteLength > 20 * 1024 * 1024) throw new Error("Statements must be 20 MB or smaller.");
  const d = await db();
  const path = `bank-statements/${fundId}/${crypto.randomUUID()}/${f.fileName.replace(/[^a-zA-Z0-9._-]+/g, "_")}`;
  const up = await d.storage.from(BUCKET).upload(path, bytes, { contentType: f.contentType || "application/octet-stream", upsert: false });
  if (up.error) throw new Error("Upload failed. Please try again.");
  const { data: obs } = await d.from("investor_onboardings").select("id, persons(legal_first_name, legal_last_name, preferred_name), investment_profiles(legal_name)").eq("offering_id", fundId).is("removed_at", null);
  const people = ((obs ?? []) as any[]).map((o) => {
    const p = o.persons ?? {}; const names = [o.investment_profiles?.legal_name, p.preferred_name, [p.legal_first_name, p.legal_last_name].filter(Boolean).join(" ")].filter(Boolean) as string[];
    return { id: String(o.id), names };
  });
  const parsed = await readWithAi(f.fileName, f.contentType, f.base64, people.flatMap((p) => p.names));
  const { data: upload, error } = await d.from("bank_statement_uploads").insert({
    offering_id: fundId, file_name: f.fileName, storage_path: path, status: "parsed",
    bank_name: parsed.bank_name ?? null, account_mask: parsed.account_mask ? String(parsed.account_mask).replace(/\D/g, "").slice(-4) || null : null,
    period_start: isDate(parsed.period_start) ? parsed.period_start : null, period_end: isDate(parsed.period_end) ? parsed.period_end : null,
    opening_balance_cents: cents(parsed.opening_balance), closing_balance_cents: cents(parsed.closing_balance), uploaded_by: uid,
  }).select("id").single();
  if (error) throw new Error("Couldn't save the statement.");
  // Existing bank lines for duplicate detection (Plaid or earlier statements).
  const { data: existing } = await d.from("bank_transactions").select("id, posted_on, amount_cents, direction, name").eq("offering_id", fundId).limit(5000);
  const seen = new Map(((existing ?? []) as any[]).map((t) => {
    const dir = bankTxDirection(t);
    return [dedupeKey(String(t.posted_on), Math.abs(Number(t.amount_cents)), dir, String(t.name ?? "")), String(t.id)];
  }));
  const seenLoose = new Map(((existing ?? []) as any[]).map((t) => [`${t.posted_on}|${Math.abs(Number(t.amount_cents))}`, String(t.id)]));
  const rows = parsed.transactions.map((t, i) => {
    const amt = Math.abs(cents(t.amount) ?? 0);
    const dir = t.direction === "in" ? "in" : "out";
    if (!isDate(t.date) || amt <= 0) return null;
    const desc = String(t.description ?? "").slice(0, 500) || "Bank transaction";
    const wireFee = statementWireFeeDefaults(desc, parsed.bank_name);
    const cat = ruleCategory(desc, dir) ?? (t.category && STATEMENT_CATEGORIES.includes(t.category) ? t.category : null);
    const who = !wireFee && t.investor_name ? people.find((p) => p.names.some((n) => n.toLowerCase() === String(t.investor_name).toLowerCase())) : null;
    const dup = seen.get(dedupeKey(t.date, amt, dir, desc)) ?? seenLoose.get(`${t.date}|${amt}`) ?? null;
    return { upload_id: upload.id, offering_id: fundId, line_no: i + 1, posted_on: t.date, description: desc, amount_cents: amt, direction: dir,
      suggested_category: who && dir === "in" ? "Capital contribution" : cat, confirmed_category: null, matched_onboarding_id: who?.id ?? null, matched_vendor: wireFee?.vendor ?? null, duplicate_of: dup, skip: !!dup };
  }).filter(Boolean);
  if (rows.length) { const ins = await d.from("bank_statement_lines").insert(rows as any[]); if (ins.error) throw new Error("Couldn't save the statement lines."); }
  return { id: String(upload.id), lines: rows.length };
}

export async function listStatements(uid: string, fundId: string, rawOptions: StatementListOptions = {}) {
  await assertFundBankingRead(await db(), uid, fundId);
  const d = await db();
  const uploads: any[] = [];
  // Stable database pages keep growing histories reachable without sending them to the browser.
  for (let offset = 0;;) {
    const { data: page, error } = await d.from("bank_statement_uploads")
      .select("id, file_name, status, account_mask, bank_name, period_start, period_end, opening_balance_cents, closing_balance_cents, created_at, entered_manually")
      .eq("offering_id", fundId).order("id").range(offset, offset + 499);
    if (error) throw new Error("Couldn't load bank statements. Try again.");
    if (!page?.length) break;
    uploads.push(...page);
    offset += page.length;
  }

  // Only balance and count fields leave the database for the all-record summary; full lines load on demand below.
  const reviewLines: any[] = [];
  for (let offset = 0;;) {
    const { data: page, error } = await d.from("bank_statement_lines")
      .select("upload_id, direction, amount_cents, skip")
      .eq("offering_id", fundId).order("upload_id").order("line_no").range(offset, offset + 999);
    if (error) throw new Error("Couldn't summarize statement review. Try again.");
    if (!page?.length) break;
    reviewLines.push(...page);
    offset += page.length;
  }

  const linesByUpload = new Map<string, any[]>();
  for (const line of reviewLines) {
    const id = String(line.upload_id);
    linesByUpload.set(id, [...linesByUpload.get(id) ?? [], line]);
  }
  const applied = uploads.filter((upload) => upload.status === "applied") as StatementCopyIdentity[];
  const rows: StatementListItem[] = uploads.map((upload) => {
    const lines = linesByUpload.get(String(upload.id)) ?? [];
    return {
      ...upload,
      copyOf: statementCopyOf(upload, applied),
      tie: balanceTie(upload.opening_balance_cents == null ? null : Number(upload.opening_balance_cents), upload.closing_balance_cents == null ? null : Number(upload.closing_balance_cents), lines.map((line) => ({ amount_cents: Number(line.amount_cents), direction: line.direction }))),
      lineCount: lines.length,
    };
  });
  const accounts = [...new Map(rows.map((row) => [statementAccountKey(row), { value: statementAccountKey(row), label: statementAccountLabel(row) }])).values()]
    .sort((left, right) => left.label.localeCompare(right.label));
  return { ...statementPage(rows, rawOptions), accounts };
}

/** What Bank activity holds now for these bank records of one fund: books category, labels and the investor a wire counts toward. */
async function activityRecords(fundId: string, txIds: string[]): Promise<Map<string, ActivityRecord>> {
  const out = new Map<string, ActivityRecord>();
  const ids = [...new Set(txIds.filter(Boolean))];
  const d = await db();
  for (let start = 0; start < ids.length; start += 200) {
    const part = ids.slice(start, start + 200);
    const [txs, entries, tags, counted] = await Promise.all([
      d.from("bank_transactions").select("id").eq("offering_id", fundId).in("id", part),
      d.from("fund_ledger_entries").select("bank_transaction_id, category").eq("offering_id", fundId).is("voided_at", null).in("bank_transaction_id", part),
      d.from("fund_transaction_tags").select("bank_transaction_id, onboarding_id, portfolio_asset_id, asset_label, vendor_name").eq("offering_id", fundId).in("bank_transaction_id", part),
      d.from("investor_onboarding_events").select("subject_id, onboarding_id, detail").eq("event", "bank_transaction_matched").in("subject_id", part),
    ]);
    if (txs.error || entries.error || tags.error || counted.error) throw new Error("Couldn't load Bank activity for this statement. Try again.");
    for (const tx of (txs.data ?? []) as any[]) out.set(String(tx.id), { bankTransactionId: String(tx.id), category: null, onboardingId: null, assetId: null, assetLabel: null, vendor: null, countedOnboardingId: null });
    for (const e of (entries.data ?? []) as any[]) { const r = out.get(String(e.bank_transaction_id)); if (r) r.category = String(e.category); }
    for (const t of (tags.data ?? []) as any[]) { const r = out.get(String(t.bank_transaction_id)); if (r) { r.onboardingId = t.onboarding_id ?? null; r.assetId = t.portfolio_asset_id ?? null; r.assetLabel = t.asset_label ?? null; r.vendor = t.vendor_name ?? null; } }
    const countedByTx = new Map<string, any[]>();
    for (const c of (counted.data ?? []) as any[]) {
      if (!c.subject_id) continue;
      const key = String(c.subject_id);
      countedByTx.set(key, [...(countedByTx.get(key) ?? []), c]);
    }
    for (const [key, events] of countedByTx) {
      const r = out.get(key);
      if (!r) continue;
      const allocations = bankReceiptAllocations(events);
      r.countedAllocations = allocations;
      r.countedOnboardingId = singleReceiptInvestor(allocations) ?? (allocations.length === 0 ? legacyReceiptInvestor(events) : null);
    }
  }
  const open = [...out.values()].filter((r) => r.onboardingId && !r.countedOnboardingId && !(r.countedAllocations?.length));
  if (open.length) {
    const held = await (await import("@/lib/fund-tabs.server")).earlierReceiptCheck(open.map((r) => String(r.onboardingId)));
    const { data: amounts } = await d.from("bank_transactions").select("id, amount_cents").eq("offering_id", fundId).in("id", open.map((r) => r.bankTransactionId).slice(0, 500));
    const cents = new Map(((amounts ?? []) as any[]).map((a) => [String(a.id), Number(a.amount_cents)]));
    for (const r of open) r.earlierImportedReceipt = (cents.get(r.bankTransactionId) ?? 0) > 0 && held(r.onboardingId, cents.get(r.bankTransactionId) ?? 0);
  }
  return out;
}

/** Bank records this fund already has for lines not yet applied, by the same identity Apply uses. */
async function recordedTransactions(fundId: string, lines: any[]): Promise<Map<string, string>> {
  const keys = statementLineKeys(fundId, lines.map((l) => ({ id: String(l.id), line_no: Number(l.line_no), posted_on: String(l.posted_on), amount_cents: Number(l.amount_cents), direction: String(l.direction), description: String(l.description ?? "") })));
  const open = lines.filter((l) => !l.applied_tx_id && !l.skip);
  const wanted = [...new Set(open.flatMap((l) => { const k = keys.get(String(l.id)); return k ? [k.key, ...(k.legacyKey ? [k.legacyKey] : [])] : []; }))];
  const byKey = new Map<string, string>();
  const d = await db();
  for (let start = 0; start < wanted.length; start += 100) {
    const { data, error } = await d.from("bank_transactions").select("id, dedupe_key").eq("offering_id", fundId).in("dedupe_key", wanted.slice(start, start + 100));
    if (error) throw new Error("Couldn't check Bank activity for this statement. Try again.");
    for (const tx of (data ?? []) as any[]) byKey.set(String(tx.dedupe_key), String(tx.id));
  }
  const out = new Map<string, string>();
  for (const l of open) {
    const k = keys.get(String(l.id));
    const tx = k ? byKey.get(k.key) ?? (k.legacyKey ? byKey.get(k.legacyKey) : undefined) : undefined;
    if (tx) out.set(String(l.id), tx);
  }
  return out;
}

export async function statementDetail(uid: string, fundId: string, uploadId: string) {
  await assertFundBankingRead(await db(), uid, fundId);
  const d = await db();
  const { data: upload, error } = await d.from("bank_statement_uploads").select("*").eq("offering_id", fundId).eq("id", uploadId).maybeSingle();
  if (error) throw new Error("Couldn't open that statement. Try again.");
  if (!upload) throw new Error("Statement not found.");
  const { data: lineRows, error: lineError } = await d.from("bank_statement_lines").select("*").eq("offering_id", fundId).eq("upload_id", uploadId).order("line_no").order("id");
  if (lineError) throw new Error("Couldn't load statement lines. Try again.");
  // The same vendor, fund manager and asset names Bank activity and the books use.
  const names = await (await import("./fund-money-names.server")).fundMoneyNames(fundId);
  const storedLines = (lineRows ?? []) as any[];
  // One record, two screens: applied lines show what Bank activity holds now, and lines Bank activity already has are marked.
  const recordedByLine = await recordedTransactions(fundId, storedLines);
  const activity = await activityRecords(fundId, [...storedLines.map((line) => String(line.applied_tx_id ?? "")), ...recordedByLine.values()]);
  const lines = storedLines.map((line) => withActivity(line, line.applied_tx_id ? activity.get(String(line.applied_tx_id)) : undefined, activity.get(recordedByLine.get(String(line.id)) ?? "")));
  const appliedRows: StatementCopyIdentity[] = [];
  if ((upload as any).period_start) {
    for (let offset = 0;;) {
      const { data: page, error: appliedError } = await d.from("bank_statement_uploads")
        .select("id, file_name, status, account_mask, period_start, period_end, opening_balance_cents, closing_balance_cents")
        .eq("offering_id", fundId).eq("status", "applied").eq("period_start", (upload as any).period_start).order("id").range(offset, offset + 499);
      if (appliedError) throw new Error("Couldn't check for statements already applied. Try again.");
      if (!page?.length) break;
      appliedRows.push(...page as StatementCopyIdentity[]);
      offset += page.length;
    }
  }
  return {
    ...(upload as any),
    managerName: names.managerName,
    managers: names.managers,
    copyOf: statementCopyOf(upload as StatementCopyIdentity, (appliedRows ?? []) as StatementCopyIdentity[]),
    lines,
    canCountFunding: await (await import("@/lib/fund-tabs.server")).canCountFunding(uid, fundId),
    viewerIsStaff: await (await import("@/lib/fund-tabs.server")).isStaff(uid),
    investments: names.assets,
    vendors: names.vendors,
    tie: balanceTie((upload as any).opening_balance_cents == null ? null : Number((upload as any).opening_balance_cents), (upload as any).closing_balance_cents == null ? null : Number((upload as any).closing_balance_cents), storedLines.map((line) => ({ amount_cents: Number(line.amount_cents), direction: line.direction }))),
  };
}

export async function updateLine(uid: string, fundId: string, i: { lineId: string; category: string | null; onboardingId: string | null; assetId?: string | null | undefined; vendor?: string | null | undefined; assignmentChanged?: boolean | undefined; expectedAssignment?: { investor: string | null; asset: string | null; vendor: string | null } | undefined; skip: boolean }) {
  await assertFund(uid, fundId);
  const d = await db();
  if (i.category && !STATEMENT_CATEGORIES.includes(i.category)) throw new Error("Pick a category from the list.");
  if (i.onboardingId) { const { data } = await d.from("investor_onboardings").select("id").eq("id", i.onboardingId).eq("offering_id", fundId).maybeSingle(); if (!data) throw new Error("That investor is not in this fund."); }
  const assetId = i.onboardingId ? null : (i.assetId ?? null);
  // A typed name reuses the spelling the fund already has on any money screen.
  const vendor = i.onboardingId || assetId || !i.vendor?.trim() ? null : (await import("./fund-money-names")).resolveMoneyName(i.vendor, await (await import("./fund-money-names.server")).fundMoneyNames(fundId));
  if (assetId) { const { data } = await d.from("portfolio_assets").select("id").eq("id", assetId).eq("offering_id", fundId).maybeSingle(); if (!data) throw new Error("That investment is not in this fund."); }
  const { data: l } = await d.from("bank_statement_lines").select("*").eq("id", i.lineId).eq("offering_id", fundId).maybeSingle();
  if (!l) throw new Error("Line not found.");
  if ((l as any).applied_tx_id) throw new Error("This line is already in Bank activity. Change it there and it will show here too.");
  const current = { investor: l.matched_onboarding_id ?? null, asset: l.matched_asset_id ?? null, vendor: l.matched_vendor ?? null };
  if (i.assignmentChanged && [i.onboardingId, i.assetId, i.vendor].filter(Boolean).length > 1) throw new Error("Choose one vendor, investor or asset.");
  if (i.assignmentChanged && i.expectedAssignment && JSON.stringify(current) !== JSON.stringify(i.expectedAssignment)) throw new Error("This line changed. Refresh before saving.");
  const next = i.assignmentChanged ? { matched_onboarding_id: i.onboardingId, matched_asset_id: assetId, matched_vendor: vendor } : {};
  let query = d.from("bank_statement_lines").update({ confirmed_category: i.category, ...next, skip: i.skip }).eq("id", i.lineId).eq("offering_id", fundId).is("applied_tx_id", null);
  for (const key of ["matched_onboarding_id", "matched_asset_id", "matched_vendor"]) query = l[key] == null ? query.is(key, null) : query.eq(key, l[key]);
  const result = await query.select("id").maybeSingle();
  if (result.error || !result.data) throw new Error("This line changed. Refresh before saving.");
  return { ok: true };
}

/** Several reviewed lines in one action. Each goes through updateLine's own checks and reports its own result; one failure never hides or undoes another line. */
export async function updateLines(uid: string, fundId: string, items: Parameters<typeof updateLine>[2][]) {
  await assertFund(uid, fundId);
  if (new Set(items.map((item) => item.lineId)).size !== items.length) throw new Error("Review each statement line once.");
  const outcomes: { lineId: string; saved: boolean; note: string | null }[] = [];
  for (const item of items) {
    try { await updateLine(uid, fundId, item); outcomes.push({ lineId: item.lineId, saved: true, note: null }); }
    catch (error) { outcomes.push({ lineId: item.lineId, saved: false, note: error instanceof Error ? error.message : "This line was not saved. Check it before trying again." }); }
  }
  return { outcomes };
}

/** Apply confirmed lines: bank transaction + investor tag + books entry. Requires the balance tie and a category on every line not skipped. */
export async function applyStatement(uid: string, fundId: string, uploadId: string) {
  await assertFund(uid, fundId);
  const d = await db();
  const { data: u } = await d.from("bank_statement_uploads").select("*").eq("id", uploadId).eq("offering_id", fundId).maybeSingle();
  if (!u) throw new Error("Statement not found.");
  if ((u as any).status === "applied") throw new Error("This statement is already applied.");
  const { data: ls } = await d.from("bank_statement_lines").select("*").eq("upload_id", uploadId).order("line_no");
  const lines = (ls ?? []) as any[];
  const tie = balanceTie((u as any).opening_balance_cents == null ? null : Number((u as any).opening_balance_cents), (u as any).closing_balance_cents == null ? null : Number((u as any).closing_balance_cents), lines.map((l) => ({ amount_cents: Number(l.amount_cents), direction: l.direction })));
  if (!tie.ties) throw new Error(`The statement doesn't balance: it's off by $${(Math.abs(tie.gapCents) / 100).toFixed(2)}. Check the lines before applying.`);
  const todo = lines.filter((l) => !l.skip && !l.applied_tx_id);
  if (todo.some((l) => [l.matched_onboarding_id, l.matched_asset_id, l.matched_vendor].filter(Boolean).length > 1)) throw new Error("Review the conflicting assignments and choose one per line before applying.");
  // Lines Bank activity already has are connected to that record, never added a second time.
  const recordedByLine = await recordedTransactions(fundId, lines);
  const recordedActivity = await activityRecords(fundId, [...recordedByLine.values()]);
  const missing = todo.filter((l) => !recordedByLine.has(String(l.id)) && !(l.confirmed_category ?? l.suggested_category));
  if (missing.length) throw new Error(`${missing.length} line(s) still need a category.`);
  const assetIds = [...new Set(todo.map((l) => l.matched_asset_id).filter(Boolean))];
  const { data: an } = assetIds.length ? await d.from("portfolio_assets").select("id, issuer_name, asset_name").in("id", assetIds) : { data: [] };
  const assetNames = new Map(((an ?? []) as any[]).map((a) => [a.id, String(a.asset_name || a.issuer_name || "Investment")]));
  let applied = 0;
  let connected = 0;
  const receiptNotes: string[] = [];
  // Identical lines on one statement (two wire fees on the same day) each get their own identity; a repeat of an already recorded line is still refused.
  const lineKeys = statementLineKeys(fundId, lines.map((l) => ({ id: String(l.id), line_no: Number(l.line_no), posted_on: String(l.posted_on), amount_cents: Number(l.amount_cents), direction: String(l.direction), description: String(l.description ?? "") })));
  for (const l of todo) {
    const existing = recordedActivity.get(recordedByLine.get(String(l.id)) ?? "");
    if (existing) {
      // Bank activity's answers stay; the review only fills what was left blank there, through Bank activity's own saves.
      const fill = blanksToFill(l, existing);
      const tabs = await import("@/lib/fund-tabs.server");
      if (fill.category && fill.category !== "Transfer (not income)") await tabs.categorizeTransaction(uid, fundId, existing.bankTransactionId, fill.category);
      if (fill.vendor) await tabs.setTransactionVendor(uid, fundId, [existing.bankTransactionId], fill.vendor);
      if (fill.assetId) {
        await (await import("./bank-line-assignment.server")).saveBankAssignment(uid, fundId, existing.bankTransactionId, { investor: null, asset: fill.assetId, label: assetNames.get(fill.assetId) ?? null, vendor: null });
      }
      if (fill.onboardingId) {
        const picked = await tabs.tagTransaction(uid, fundId, { bankTransactionId: existing.bankTransactionId, onboardingId: String(fill.onboardingId), assetLabel: null });
        if (picked.note) receiptNotes.push(`${l.description}: ${picked.note}`);
      }
      const linked = await d.from("bank_statement_lines").update({ applied_tx_id: existing.bankTransactionId, confirmed_category: existing.category ?? fill.category ?? l.confirmed_category ?? null }).eq("id", l.id);
      if (linked.error) throw new Error(statementLineError(l, "bank", linked.error.message));
      connected++;
      continue;
    }
    const category = l.confirmed_category ?? l.suggested_category;
    const ids = lineKeys.get(String(l.id));
    if (!ids) throw new Error(statementLineError(l, "bank", "The statement line identity could not be created. Upload the statement again."));
    const already = `"${String(l.description).slice(0, 80)}" on ${l.posted_on} is already in the books. Mark that line as Skip, then apply again.`;
    const { data: recorded } = await d.from("bank_transactions").select("id").eq("offering_id", fundId).in("dedupe_key", [ids.key, ...(ids.legacyKey ? [ids.legacyKey] : [])]).limit(1);
    if ((recorded ?? []).length) throw new Error(already);
    const { data: tx, error } = await d.from("bank_transactions").insert({
      offering_id: fundId, plaid_transaction_id: `stmt:${l.id}`, posted_on: l.posted_on, amount_cents: l.direction === "in" ? Math.abs(Number(l.amount_cents)) : -Math.abs(Number(l.amount_cents)), // platform convention: inflow positive
      name: l.description, description: `From statement ${(u as any).file_name}`, direction: l.direction, currency: "USD",
      dedupe_key: ids.key, reference: `statement:${uploadId}`,
    }).select("id").single();
    if (error || !tx) throw new Error(error?.code === "23505" ? already : statementLineError(l, "bank", error?.message));
    if (l.matched_onboarding_id || l.matched_asset_id || l.matched_vendor) {
      const assetName = l.matched_asset_id ? assetNames.get(l.matched_asset_id) ?? null : null;
      if ([l.matched_onboarding_id, l.matched_asset_id, l.matched_vendor].filter(Boolean).length > 1) throw new Error("Review this line and choose one vendor, investor or asset before applying.");
      await (await import("./bank-line-assignment.server")).saveBankAssignment(uid, fundId, tx.id, { investor: l.matched_onboarding_id ?? null, asset: l.matched_asset_id ?? null, vendor: l.matched_vendor ?? null, label: assetName });
    }
    const { data: linkedRows } = await d.from("fund_expense_records").select("id").eq("bank_line_id", l.id).neq("status", "rejected").limit(1);
    const { data: linkedInv } = await d.from("fund_investment_transactions").select("id").eq("bank_line_id", l.id).neq("status", "rejected").limit(1);
    const { data: linkedSet } = await d.from("fund_payable_settlements").select("id").eq("bank_line_id", l.id).neq("status", "rejected").limit(1);
    const alreadyBooked = [...(linkedRows ?? []), ...(linkedInv ?? []), ...(linkedSet ?? [])].length > 0;
    if (statementLineBooksAction({ category, alreadyBooked }) === "ledger") {
      const e = await d.from("fund_ledger_entries").insert({ offering_id: fundId, entry_date: l.posted_on, description: l.description, category, direction: l.direction, amount_cents: Number(l.amount_cents), bank_transaction_id: tx.id, created_by: uid });
      if (e.error) throw new Error(statementLineError(l, "ledger", e.error.message));
    }
    await d.from("bank_statement_lines").update({ applied_tx_id: tx.id, confirmed_category: category }).eq("id", l.id);
    // Investor deposits on a statement connect into Banking the same way a bank-feed match does.
    // Harmonious or the fund's own listed manager counts money toward an investor; anyone else leaves the deposit
    // tagged but unmatched so it stays in the review queue. The match is marked only after the receipt is counted.
    if (l.matched_onboarding_id && l.direction === "in") {
      const counted = await (await import("@/lib/fund-tabs.server")).countLabelledDeposit(uid, fundId, String(tx.id), String(l.matched_onboarding_id), "statement_applied");
      if (counted.note) receiptNotes.push(`${l.description}: ${counted.note}`);
    }
    applied++;
  }
  await d.from("bank_statement_uploads").update({ status: "applied", applied_by: uid, applied_at: new Date().toISOString() }).eq("id", uploadId);
  return { applied, connected, receiptNotes };
}

// ---------------------------------------------------------------- assets and marks

const ASSET_CLASSES = ["private_common", "private_preferred", "safe", "convertible_note", "debt", "fund_interest", "spv_interest", "real_estate", "digital_security", "cash_equivalent", "other"] as const;
export type AssetClass = (typeof ASSET_CLASSES)[number];

export async function bookFor(uid: string, fundId: string) {
  const d = await db();
  const { data: b } = await d.from("ledger_books").select("id").eq("offering_id", fundId).eq("domain", "fund_accounting").maybeSingle();
  if (b) return String((b as any).id);
  const { data: off } = await d.from("offerings").select("name, client_id").eq("id", fundId).maybeSingle();
  const { data: nb, error } = await d.from("ledger_books").insert({ name: `${(off as any)?.name ?? "Fund"} · fund accounting`, offering_id: fundId, client_id: (off as any)?.client_id ?? null, domain: "fund_accounting", created_by: uid }).select("id").single();
  if (error) throw new Error("Couldn't open the fund's books.");
  const { seedChartOfAccounts } = await import("@/lib/accounting.server");
  await seedChartOfAccounts(String(nb.id));
  return String(nb.id);
}

export async function addAsset(uid: string, fundId: string, a: { issuerName: string; assetName: string; assetClass: AssetClass; instrument: string | null; acquisitionDate: string | null; costCents: number; ownershipPct?: number | null | undefined; note?: string | null | undefined; statementLineId?: string | null | undefined }) {
  await assertFund(uid, fundId);
  const d = await db();
  const book = await bookFor(uid, fundId);
  const { data, error } = await d.from("portfolio_assets").insert({
    book_id: book, offering_id: fundId, issuer_name: a.issuerName, asset_name: a.assetName, asset_class: a.assetClass, instrument: a.instrument,
    acquisition_date: a.acquisitionDate, cost_basis_cents: a.costCents, created_by: uid,
    ownership_pct: a.ownershipPct ?? null, note: a.note?.trim() || null,
    original_transaction_table: a.statementLineId ? "bank_statement_lines" : null, original_transaction_id: a.statementLineId ?? null,
  }).select("id").single();
  if (error) throw new Error("Couldn't add the asset.");
  return { id: String(data.id) };
}

/** Staff marks are effective at once; a manager's mark waits for a Harmonious person (not the preparer) to approve. */
export async function recordMark(uid: string, fundId: string, m: { assetId: string; valueCents: number; date: string; method: string; note: string | null; documentIds?: string[] | undefined }) {
  const a = await assertFund(uid, fundId);
  const d = await db();
  const { data: asset } = await d.from("portfolio_assets").select("id, book_id, cost_basis_cents, quantity").eq("id", m.assetId).eq("offering_id", fundId).maybeSingle();
  if (!asset) throw new Error("That asset isn't in this fund.");
  const { data: cur } = await d.from("portfolio_valuations").select("id, value_cents, version").eq("asset_id", m.assetId).order("version", { ascending: false }).limit(1).maybeSingle();
  const { data: eff } = await d.from("portfolio_valuations").select("id, value_cents").eq("asset_id", m.assetId).eq("status", "effective").order("effective_date", { ascending: false }).limit(1).maybeSingle();
  const prior = eff ? Number((eff as any).value_cents) : null;
  const now = new Date().toISOString();
  const status = a.staff ? "effective" : "review";
  // Chosen supporting documents are checked first and linked while the value is still open; a completed value's documents are fixed.
  const docs = await (await import("@/lib/asset-documents.server")).supportingDocuments(d, fundId, m.assetId, m.documentIds ?? []);
  const direct = a.staff && docs.length === 0;
  const { data: v, error } = await d.from("portfolio_valuations").insert({
    asset_id: m.assetId, book_id: (asset as any).book_id, offering_id: fundId, version: Number((cur as any)?.version ?? 0) + 1, status: direct ? "effective" : "review",
    valuation_date: m.date, effective_date: m.date, value_cents: m.valueCents, quantity: (asset as any).quantity, cost_basis_cents: (asset as any).cost_basis_cents,
    methodology: m.method, source_type: a.staff ? "internal_model" : "manager_mark", prior_valuation_id: (eff as any)?.id ?? null,
    change_cents: prior == null ? 0 : m.valueCents - prior, change_pct: prior ? Math.round(((m.valueCents - prior) / prior) * 10000) / 100 : null,
    prepared_by: uid, prepared_by_role: a.staff ? "harmonious" : "fund_manager", note: m.note,
    ...(direct ? { approved_by: uid, approved_at: now, effective_at: now } : {}),
  }).select("id").single();
  if (error) throw new Error("Couldn't save the value.");
  if (docs.length > 0) {
    const { error: linkError } = await d.from("valuation_evidence").insert(docs.map((doc: any) => ({
      valuation_id: v.id, asset_id: m.assetId, offering_id: fundId, kind: doc.kind, title: doc.title, storage_bucket: doc.storage_bucket, storage_path: doc.storage_path,
      content_hash: doc.content_hash, asset_document_id: doc.id, uploaded_by: uid,
    })));
    if (linkError) {
      await d.from("portfolio_valuations").delete().eq("id", v.id);
      throw new Error("The supporting documents couldn't be linked, so the value was not saved. Please try again.");
    }
    if (a.staff) {
      const { error: effectiveError } = await d.from("portfolio_valuations").update({ status: "effective", approved_by: uid, approved_at: now, effective_at: now }).eq("id", v.id).eq("status", "review");
      if (effectiveError) throw new Error("The value was saved for review but couldn't be made current. Approve it from the asset's page.");
    }
  }
  if (a.staff && eff) await d.from("portfolio_valuations").update({ status: "superseded", superseded_by_id: v.id }).eq("id", (eff as any).id);
  return { ok: true, status };
}

export async function decideMark(uid: string, fundId: string, valuationId: string, approve: boolean, note: string | null) {
  if (!(await isStaff(uid))) throw new Error("Only Harmonious can approve values.");
  const d = await db();
  const { data: v } = await d.from("portfolio_valuations").select("id, asset_id, status, prepared_by").eq("id", valuationId).eq("offering_id", fundId).maybeSingle();
  if (!v || (v as any).status !== "review") throw new Error("This value isn't waiting for approval.");
  if ((v as any).prepared_by === uid && !(await (await import("@/lib/self-approval.server")).selfApprove(uid, "valuation", [valuationId]))) throw new Error("A different person must approve a value you entered.");
  const now = new Date().toISOString();
  if (!approve) { await d.from("portfolio_valuations").update({ status: "returned", reviewed_by: uid, reviewed_at: now, decision_reason: note }).eq("id", valuationId); return { ok: true }; }
  const { data: eff } = await d.from("portfolio_valuations").select("id").eq("asset_id", (v as any).asset_id).eq("status", "effective");
  for (const e of (eff ?? []) as any[]) await d.from("portfolio_valuations").update({ status: "superseded", superseded_by_id: valuationId }).eq("id", e.id);
  await d.from("portfolio_valuations").update({ status: "effective", reviewed_by: uid, reviewed_at: now, approved_by: uid, approved_at: now, effective_at: now, decision_reason: note }).eq("id", valuationId);
  return { ok: true };
}

/** Assets with latest effective value (or a pending manager mark, flagged). */
export async function assetsWithMarks(fundId: string) {
  const d = await db();
  const [{ data: assets }, { data: vals }, { data: legacy }] = await Promise.all([
    d.from("portfolio_assets").select("id, issuer_name, asset_name, asset_class, instrument, acquisition_date, cost_basis_cents, ownership_pct, quantity, status").eq("offering_id", fundId).order("acquisition_date", { ascending: false }),
    d.from("portfolio_valuations").select("id, asset_id, value_cents, valuation_date, status, prepared_by_role, version").eq("offering_id", fundId).in("status", ["effective", "review"]).order("version", { ascending: false }),
    d.from("asset_valuations").select("asset_name, value_cents, valuation_date").eq("offering_id", fundId).eq("status", "approved").order("valuation_date", { ascending: false }),
  ]);
  const eff = new Map<string, any>(); const pend = new Map<string, any>();
  for (const v of (vals ?? []) as any[]) { const m = v.status === "effective" ? eff : pend; if (!m.has(v.asset_id)) m.set(v.asset_id, v); }
  const old = new Map<string, any>(); for (const v of (legacy ?? []) as any[]) if (!old.has(v.asset_name)) old.set(v.asset_name, v);
  return ((assets ?? []) as any[]).map((a) => {
    const e = eff.get(a.id) ?? null; const p = pend.get(a.id) ?? null; const l = old.get(a.asset_name) ?? null;
    return { ...a, latestValueCents: e ? Number(e.value_cents) : l ? Number(l.value_cents) : null, latestValueDate: e?.valuation_date ?? l?.valuation_date ?? null,
      pendingMark: p ? { id: String(p.id), valueCents: Number(p.value_cents), date: String(p.valuation_date) } : null };
  });
}

// ---------------------------------------------------------------- books-derived figures

export async function booksFigures(uid: string, fundId: string, i: { start: string; end: string; taxYear: number }) {
  await assertFundBankingRead(await db(), uid, fundId);
  const { deriveK1Totals, investorBasis, investorDistributions, cashThrough, buildStatements, liabilitiesAt, balanceSeries } = await import("@/lib/fund-books-model");
  const entries = await bookEntries(fundId);
  const liabs = await liabilityRows(fundId);
  const liabCents = liabilitiesAt(liabs, i.end);
  const assets = await assetsWithMarks(fundId);
  const marked = assets.filter((a) => a.status !== "realized").map((a) => ({ costCents: Number(a.cost_basis_cents ?? 0), valueCents: Number(a.latestValueCents ?? a.cost_basis_cents ?? 0) }));
  const period = entries.filter((e) => e.entry_date >= i.start && e.entry_date <= i.end);
  const sumCat = (cats: string[], dir: "in" | "out") => period.filter((e) => cats.includes(e.category)).reduce((t, e) => t + (e.direction === dir ? e.amount_cents : -e.amount_cents), 0);
  const sumWhere = (match: (c: string) => boolean, dir: "in" | "out") => period.filter((e) => match(e.category)).reduce((t, e) => t + (e.direction === dir ? e.amount_cents : -e.amount_cents), 0);
  const { isExpenseCategory, isIncomeCategory } = await import("@/lib/fund-books-model");
  const { booksStatus } = await import("@/lib/fund-ledger-model");
  const nav = {
    cash: cashThrough(entries, i.end),
    investments_fv: marked.reduce((t, a) => t + a.valueCents, 0),
    investments_cost: marked.reduce((t, a) => t + a.costCents, 0),
    liabilities: liabCents,
    contributions: sumCat(["Capital contribution"], "in"),
    distributions: sumCat(["Distribution"], "out"),
    // Same income and expense rule as the statements and the general ledger, so the three always agree.
    income: sumWhere(isIncomeCategory, "in"),
    management_fee: sumCat(["Management fee"], "out"),
    fund_expenses: sumWhere((c) => isExpenseCategory(c) && c !== "Management fee", "out"),
  };
  const summary = await accountingSummary(uid, fundId);
  const status = booksStatus({
    statementsInReview: summary.draftStatements, unmatchedLines: summary.unmatchedLines,
    assets: assets.filter((a) => a.status !== "realized").map((a) => ({ valued: a.latestValueCents != null, valueDate: (a.latestValueDate as string | null) ?? null })),
    booksCashAtStatementCents: summary.statementAsOf ? cashThrough(entries, String(summary.statementAsOf)) : null,
    statementCashCents: summary.statementCashCents, statementAsOf: summary.statementAsOf ? String(summary.statementAsOf) : null, today: new Date().toISOString().slice(0, 10),
  });
  return {
    status, readAt: new Date().toISOString(),
    fundName: await (async () => { const { data } = await (await db()).from("offerings").select("name, legal_entity_name").eq("id", fundId).maybeSingle(); return String(data?.legal_entity_name || data?.name || "Fund"); })(),
    entryCount: entries.length + liabs.length + assets.length,
    assets: assets.map((a: any) => ({ name: String(a.asset_name), assetClass: String(a.asset_class ?? "other"), costCents: Number(a.cost_basis_cents ?? 0), valueCents: Number(a.latestValueCents ?? a.cost_basis_cents ?? 0) })),
    series: balanceSeries(entries, liabs, marked.reduce((t, a) => t + a.valueCents, 0), i.end),
    nav,
    k1: deriveK1Totals(entries, i.taxYear),
    basis: Object.fromEntries(investorBasis(entries, i.taxYear)),
    distributionsByInvestor: Object.fromEntries(investorDistributions(entries, i.taxYear)),
    statements: buildStatements(entries, i.start, i.end, marked, liabCents),
    // Laid out for reading: sections, category lines and the earlier period beside each figure.
    view: await (async () => {
      const { statementView, priorPeriod } = await import("@/lib/fund-statements-model");
      return statementView({ entries, start: i.start, end: i.end, assets: marked, liabilitiesCents: liabCents, priorLiabilitiesCents: liabilitiesAt(liabs, priorPeriod(i.start, i.end)?.end ?? i.end) });
    })(),
  };
}

/** Per-investor K-1 readiness: tax form, address, sign-in. Last-four only. */
export async function k1Readiness(uid: string, fundId: string) {
  await assertFund(uid, fundId);
  const d = await db();
  const { data: obs } = await d.from("investor_onboardings").select("id, investor_user_id, investment_profile_id, persons(legal_first_name, legal_last_name, preferred_name)").eq("offering_id", fundId).is("removed_at", null);
  const rows = (obs ?? []) as any[];
  const pids = rows.map((o) => o.investment_profile_id).filter(Boolean);
  const [{ data: profs }, { data: forms }] = await Promise.all([
    pids.length ? d.from("investment_profiles").select("*").in("id", pids) : Promise.resolve({ data: [] }),
    pids.length ? d.from("tax_document_records").select("investment_profile_id, form_type").in("investment_profile_id", pids) : Promise.resolve({ data: [] }),
  ]);
  const pm = new Map(((profs ?? []) as any[]).map((p) => [String(p.id), p]));
  const fm = new Set(((forms ?? []) as any[]).map((f) => String(f.investment_profile_id)));
  return rows.map((o) => {
    const p: any = o.investment_profile_id ? pm.get(String(o.investment_profile_id)) : null;
    const per = o.persons ?? {};
    const addr = p ? [p.address_line1 ?? p.street ?? p.address, p.city, p.state ?? p.region, p.postal_code].filter(Boolean).join(", ") : "";
    const last4 = p?.tax_id_last4 ?? p?.tin_last4 ?? null;
    const missing: string[] = [];
    if (!o.investor_user_id) missing.push("Not signed in yet");
    if (!p) missing.push("No investing entity");
    if (p && !addr) missing.push("No address");
    if (p && !last4) missing.push("No tax ID");
    if (p && !fm.has(String(p.id))) missing.push("No W-9/W-8 on file");
    return { onboardingId: String(o.id), name: per.preferred_name || [per.legal_first_name, per.legal_last_name].filter(Boolean).join(" ") || "Investor",
      entity: p?.legal_name ?? null, address: addr || null, taxIdLast4: last4, missing };
  });
}

/* ---------------- Liabilities ---------------- */

async function liabilityRows(fundId: string) {
  const d = await db();
  const { data } = await d.from("fund_liabilities").select("amount_cents, incurred_on, settled_on").eq("offering_id", fundId);
  return ((data ?? []) as any[]).map((l) => ({ amount_cents: Number(l.amount_cents), incurred_on: String(l.incurred_on), settled_on: l.settled_on ? String(l.settled_on) : null }));
}

export async function listLiabilities(uid: string, fundId: string) {
  await assertFundBankingRead(await db(), uid, fundId);
  const d = await db();
  const { data } = await d.from("fund_liabilities").select("id, description, kind, amount_cents, incurred_on, settled_on, note").eq("offering_id", fundId).order("incurred_on", { ascending: false });
  return (data ?? []) as any[];
}

export async function addLiability(uid: string, fundId: string, l: { description: string; kind: string; amountCents: number; incurredOn: string; note: string | null }) {
  await assertFund(uid, fundId);
  const d = await db();
  const { error } = await d.from("fund_liabilities").insert({ offering_id: fundId, description: l.description, kind: l.kind, amount_cents: l.amountCents, incurred_on: l.incurredOn, note: l.note, created_by: uid });
  if (error) throw new Error("Couldn't add the liability.");
  return { ok: true };
}

/** Mark paid off on a date; the row stays so earlier balance sheets still show it. */
export async function settleLiability(uid: string, fundId: string, id: string, settledOn: string) {
  await assertFund(uid, fundId);
  const d = await db();
  const { data: row } = await d.from("fund_liabilities").select("incurred_on, settled_on").eq("id", id).eq("offering_id", fundId).maybeSingle();
  if (!row) throw new Error("That liability isn't in this fund.");
  if ((row as any).settled_on) throw new Error("Already marked paid.");
  if (settledOn < String((row as any).incurred_on)) throw new Error("Paid date can't be before it was incurred.");
  const { error } = await d.from("fund_liabilities").update({ settled_on: settledOn, settled_by: uid }).eq("id", id).is("settled_on", null);
  if (error) throw new Error("Couldn't update the liability.");
  return { ok: true };
}

// ---------------------------------------------------------------- hand entry (Harmonious and the fund's managers)

/** Hand entry belongs to whoever manages the fund's books; auditors and other read-only people are refused by assertFund. */
async function assertBooksEntry(uid: string, fundId: string) {
  return assertFund(uid, fundId);
}
async function assertStaffFund(uid: string, fundId: string) {
  await assertFund(uid, fundId);
  if (!(await isStaff(uid))) throw new Error("Only Harmonious staff can attach a bill copy.");
}
const todayIso = () => new Date().toISOString().slice(0, 10);

/** Start a hand-typed statement (draft until applied with the same tie-out check as uploads). */
export async function createManualStatement(uid: string, fundId: string, s: { bankName: string | null; accountMask: string | null; periodStart: string; periodEnd: string; openingCents: number; closingCents: number }) {
  await assertBooksEntry(uid, fundId);
  const { pastDateError } = await import("@/lib/fund-books-model");
  const e = pastDateError(s.periodEnd, todayIso(), "The period end");
  if (e) throw new Error(e);
  if (s.periodStart > s.periodEnd) throw new Error("The period start must be on or before the period end.");
  const d = await db();
  const { data, error } = await d.from("bank_statement_uploads").insert({
    offering_id: fundId, file_name: `Typed statement ${s.periodStart} to ${s.periodEnd}`, storage_path: `manual/${fundId}/${crypto.randomUUID()}`, status: "parsed",
    bank_name: s.bankName, account_mask: s.accountMask ? s.accountMask.replace(/\D/g, "").slice(-4) || null : null,
    period_start: s.periodStart, period_end: s.periodEnd, opening_balance_cents: s.openingCents, closing_balance_cents: s.closingCents,
    uploaded_by: uid, entered_manually: true, entered_by: uid,
  }).select("id").single();
  if (error) throw new Error("Couldn't save the statement.");
  return { id: String(data.id) };
}

async function draftStatement(fundId: string, uploadId: string) {
  const d = await db();
  const { data: u } = await d.from("bank_statement_uploads").select("*").eq("id", uploadId).eq("offering_id", fundId).maybeSingle();
  if (!u) throw new Error("Statement not found.");
  if ((u as any).status === "applied") throw new Error("This statement is already applied. Corrections are made with reversing entries.");
  return u as any;
}

export async function addManualLine(uid: string, fundId: string, l: { uploadId: string; postedOn: string; description: string; amountCents: number; direction: "in" | "out"; category: string | null; onboardingId?: string | null | undefined; assetId?: string | null | undefined; vendor?: string | null | undefined }) {
  await assertBooksEntry(uid, fundId);
  const u = await draftStatement(fundId, l.uploadId);
  if ([l.onboardingId, l.assetId, l.vendor?.trim()].filter(Boolean).length > 1) throw new Error("Choose one vendor, investor or asset.");
  const { manualLineError } = await import("@/lib/fund-books-model");
  const e = manualLineError(l, { start: u.period_start, end: u.period_end }, todayIso());
  if (e) throw new Error(e);
  if (l.category && !STATEMENT_CATEGORIES.includes(l.category)) throw new Error("Pick a category from the list.");
  const d = await db();
  if (l.onboardingId) { const { data } = await d.from("investor_onboardings").select("id").eq("id", l.onboardingId).eq("offering_id", fundId).maybeSingle(); if (!data) throw new Error("That investor is not in this fund."); }
  if (l.assetId) { const { data } = await d.from("portfolio_assets").select("id").eq("id", l.assetId).eq("offering_id", fundId).maybeSingle(); if (!data) throw new Error("That investment is not in this fund."); }
  const wireFee = statementWireFeeDefaults(l.description, u.bank_name);
  if (wireFee && (l.onboardingId || l.assetId)) throw new Error("Wire fees belong to the statement’s bank, not an investor or asset. Choose the bank under Related to.");
  if (wireFee?.vendor && l.vendor?.trim() && l.vendor.trim().toLowerCase() !== wireFee.vendor.toLowerCase()) throw new Error("For a wire fee, choose the bank named on this statement.");
  const lineVendor = l.vendor?.trim() ? (await import("./fund-money-names")).resolveMoneyName(l.vendor, await (await import("./fund-money-names.server")).fundMoneyNames(fundId)) : !l.onboardingId && !l.assetId ? wireFee?.vendor ?? null : null;
  const { data: last } = await d.from("bank_statement_lines").select("line_no").eq("upload_id", l.uploadId).order("line_no", { ascending: false }).limit(1);
  const { data: existing } = await d.from("bank_transactions").select("id, posted_on, amount_cents, direction, name").eq("offering_id", fundId).eq("posted_on", l.postedOn);
  const key = dedupeKey(l.postedOn, l.amountCents, l.direction, l.description);
  const dup = ((existing ?? []) as any[]).find((t) => dedupeKey(String(t.posted_on), Math.abs(Number(t.amount_cents)), bankTxDirection(t), String(t.name ?? "")) === key);
  const { error } = await d.from("bank_statement_lines").insert({
    upload_id: l.uploadId, offering_id: fundId, line_no: Number(((last ?? [])[0] as any)?.line_no ?? 0) + 1, posted_on: l.postedOn, description: l.description.trim().slice(0, 500),
    amount_cents: l.amountCents, direction: l.direction, suggested_category: wireFee?.category ?? l.category ?? ruleCategory(l.description, l.direction), confirmed_category: wireFee ? null : l.category, duplicate_of: dup?.id ?? null, skip: !!dup,
    matched_onboarding_id: l.onboardingId ?? null, matched_asset_id: l.assetId ?? null, matched_vendor: lineVendor,
  });
  if (error) throw new Error("Couldn't save the line.");
  return { ok: true, duplicate: !!dup };
}

export async function removeManualLine(uid: string, fundId: string, lineId: string) {
  await assertBooksEntry(uid, fundId);
  const d = await db();
  const { data: l } = await d.from("bank_statement_lines").select("id, upload_id, applied_tx_id").eq("id", lineId).eq("offering_id", fundId).maybeSingle();
  if (!l) throw new Error("Line not found.");
  if ((l as any).applied_tx_id) throw new Error("This line is already applied.");
  const u = await draftStatement(fundId, (l as any).upload_id);
  if (!u.entered_manually) throw new Error("Lines read from an uploaded statement are skipped, not removed.");
  await d.from("bank_statement_lines").delete().eq("id", lineId);
  return { ok: true };
}

/** One-off bank line not on a statement yet. Record only - nothing is moved. */
export async function addManualTransaction(uid: string, fundId: string, t: { postedOn: string; description: string; amountCents: number; direction: "in" | "out"; reference: string | null; category: string | null; onboardingId: string | null; vendor?: string | null | undefined; assetLabel?: string | null | undefined }) {
  const who = await assertBooksEntry(uid, fundId);
  if ([t.onboardingId, t.vendor?.trim(), t.assetLabel?.trim()].filter(Boolean).length > 1) throw new Error("Choose one vendor, investor or asset.");
  const { manualLineError } = await import("@/lib/fund-books-model");
  const e = manualLineError(t, { start: null, end: null }, todayIso());
  if (e) throw new Error(e);
  if (t.category && !STATEMENT_CATEGORIES.includes(t.category)) throw new Error("Pick a category from the list.");
  const d = await db();
  if (t.onboardingId) { const { data } = await d.from("investor_onboardings").select("id").eq("id", t.onboardingId).eq("offering_id", fundId).maybeSingle(); if (!data) throw new Error("That investor is not in this fund."); }
  const legacyKey = dedupeKey(t.postedOn, t.amountCents, t.direction, t.description);
  const key = fundLineKey(fundId, legacyKey); // fund-scoped, so the same fee in two funds never collides
  const { data: dups } = await d.from("bank_transactions").select("id").eq("offering_id", fundId).in("dedupe_key", [key, legacyKey]).limit(1);
  if ((dups ?? []).length) throw new Error("DUPLICATE - REVIEW REQUIRED: this bank line is already recorded.");
  const { data: tx, error } = await d.from("bank_transactions").insert({
    offering_id: fundId, plaid_transaction_id: `manual:${crypto.randomUUID()}`, posted_on: t.postedOn,
    amount_cents: t.direction === "in" ? t.amountCents : -t.amountCents, name: t.description.trim().slice(0, 500), description: who.staff ? "Entered by Harmonious" : "Entered by the fund manager",
    direction: t.direction, currency: "USD", dedupe_key: key, reference: t.reference || "manual",
  }).select("id").single();
  if (error) throw new Error(error.code === "23505" ? "DUPLICATE - REVIEW REQUIRED: this bank line is already recorded." : "Couldn't record the bank line.");
  if (t.onboardingId) await (await import("./bank-line-assignment.server")).saveBankAssignment(uid, fundId, tx.id, { investor: t.onboardingId, asset: null, label: null, vendor: null });
  // A vendor or asset on a hand-entered line is saved through Bank activity's own saves, so the names stay shared.
  if (t.vendor?.trim()) await (await import("@/lib/fund-tabs.server")).setTransactionVendor(uid, fundId, [String(tx.id)], t.vendor);
  if (t.assetLabel?.trim()) await (await import("@/lib/fund-tabs.server")).tagTransaction(uid, fundId, { bankTransactionId: String(tx.id), onboardingId: null, assetLabel: t.assetLabel.trim() });
  // A hand-entered deposit with an investor goes through the same counting step as an imported line.
  const counted = t.onboardingId && t.direction === "in" ? await (await import("@/lib/fund-tabs.server")).countLabelledDeposit(uid, fundId, String(tx.id), t.onboardingId, "manual_bank_line") : null;
  if (t.category && statementLineBooksAction({ category: t.category, alreadyBooked: false }) === "ledger") {
    await d.from("fund_ledger_entries").insert({ offering_id: fundId, entry_date: t.postedOn, description: t.description, category: t.category, direction: t.direction, amount_cents: t.amountCents, bank_transaction_id: tx.id, created_by: uid });
  }
  return { id: String(tx.id), funding: counted?.funding ?? null, note: counted?.note ?? null };
}

/** Attach a copy of a fund bill (private storage). Replacing is refused once one is attached. */
export async function uploadBillCopy(uid: string, fundId: string, f: { expenseId: string; fileName: string; contentType: string; base64: string }) {
  await assertStaffFund(uid, fundId);
  const d = await db();
  const { data: e } = await d.from("fund_expense_records").select("id, bill_copy_path").eq("id", f.expenseId).eq("offering_id", fundId).maybeSingle();
  if (!e) throw new Error("Bill not found.");
  if ((e as any).bill_copy_path) throw new Error("A copy is already attached to this bill.");
  const bytes = Buffer.from(f.base64, "base64");
  if (bytes.byteLength > 20 * 1024 * 1024) throw new Error("Files must be 20 MB or smaller.");
  // The stored type comes from the file's own bytes, never the caller's claim.
  const { validateUpload, DOCUMENT_KINDS } = await import("@/lib/upload-validation");
  const { contentType } = validateUpload(new Uint8Array(bytes), f.fileName, { allowed: [...DOCUMENT_KINDS, "webp"], maxBytes: 20 * 1024 * 1024 });
  const path = `fund-bills/${fundId}/${f.expenseId}/${f.fileName.replace(/[^a-zA-Z0-9._-]+/g, "_")}`;
  const up = await d.storage.from(BUCKET).upload(path, bytes, { contentType, upsert: false });
  if (up.error) throw new Error("Upload failed. Please try again.");
  await d.from("fund_expense_records").update({ bill_copy_path: path }).eq("id", f.expenseId);
  await d.from("fund_accounting_events").insert({ offering_id: fundId, record_table: "fund_expense_records", record_id: f.expenseId, action: "bill copy attached", actor_user_id: uid } as any);
  return { ok: true };
}

export async function openBillCopy(uid: string, fundId: string, expenseId: string) {
  await assertFund(uid, fundId);
  const d = await db();
  const { data: e } = await d.from("fund_expense_records").select("bill_copy_path").eq("id", expenseId).eq("offering_id", fundId).maybeSingle();
  if (!(e as any)?.bill_copy_path) throw new Error("No copy attached.");
  const { data, error } = await d.storage.from(BUCKET).createSignedUrl((e as any).bill_copy_path, 120);
  if (error || !data) throw new Error("Couldn't open the copy.");
  await d.from("fund_accounting_events").insert({ offering_id: fundId, record_table: "fund_expense_records", record_id: expenseId, action: "bill copy opened", actor_user_id: uid } as any);
  return { url: data.signedUrl };
}

/** Read-only summary of the entered records. */
export async function accountingSummary(uid: string, fundId: string) {
  const d = await db();
  const { staff } = await assertFundBankingRead(d, uid, fundId);
  // Use the same full-fund rows and Related to rule as Bank activity.
  const activity = await readFundBankActivity(d, fundId);
  const [ups, exps, sets, invs] = await Promise.all([
    d.from("bank_statement_uploads").select("status, period_end, closing_balance_cents").eq("offering_id", fundId),
    d.from("fund_expense_records").select("id, amount_cents, payment_mode, status, bank_transaction_id").eq("offering_id", fundId),
    d.from("fund_payable_settlements").select("expense_id, amount_cents, status, bank_transaction_id").eq("offering_id", fundId),
    staff ? d.from("invoices").select("status, total_cents").eq("offering_id", fundId) : Promise.resolve({ data: [] as any[] }),
  ]);
  const applied = ((ups.data ?? []) as any[]).filter((u) => u.status === "applied" && u.closing_balance_cents != null).sort((a, b) => String(b.period_end).localeCompare(String(a.period_end)));
  const tx = activity.transactions;
  const summary = bankActivitySummary(tx);
  const settled = new Map<string, number>();
  for (const s of (sets.data ?? []) as any[]) if (s.expense_id && s.status !== "rejected") settled.set(s.expense_id, (settled.get(s.expense_id) ?? 0) + Number(s.amount_cents));
  const unpaid = ((exps.data ?? []) as any[]).filter((e) => e.payment_mode === "accrued" && e.status !== "rejected" && (settled.get(e.id) ?? 0) < Number(e.amount_cents));
  const open = ((invs.data ?? []) as any[]).filter((i) => i.status === "issued");
  return {
    statementCashCents: applied[0] ? Number(applied[0].closing_balance_cents) : null, statementAsOf: applied[0]?.period_end ?? null,
    bankLinesCashCents: tx.reduce((s, t) => s + Number(t.amount_cents), 0), bankLines: tx.length,
    // Keep the old key for booksStatus, but make its meaning match Bank activity.
    unmatchedLines: summary.needVendor,
    notAssignedLines: summary.needVendor,
    uncategorizedLines: summary.needCategory,
    draftStatements: ((ups.data ?? []) as any[]).filter((u) => u.status !== "applied").length,
    unpaidBills: unpaid.length, unpaidBillsCents: unpaid.reduce((s, e) => s + Number(e.amount_cents) - (settled.get(e.id) ?? 0), 0),
    openInvoices: staff ? open.length : null, openInvoicesCents: staff ? open.reduce((s, i) => s + Number(i.total_cents), 0) : null, staff,
  };
}

/**
 * Harmonious staff or the fund's managers remove a wrongly uploaded statement. Only statements with nothing in the
 * books: refused once any line was applied or is linked to an expense, investment or payable.
 */
export async function removeStatement(uid: string, fundId: string, uploadId: string) {
  await assertFund(uid, fundId);
  const d = await db();
  const { data: u } = await d.from("bank_statement_uploads").select("id, status, applied_at, storage_path, file_name").eq("id", uploadId).eq("offering_id", fundId).maybeSingle();
  if (!u) throw new Error("That statement is no longer on this fund.");
  if (u.status === "applied" || u.applied_at) throw new Error("This statement was applied to the books, so it can't be deleted.");
  const { data: lines } = await d.from("bank_statement_lines").select("id, applied_tx_id").eq("upload_id", uploadId);
  const ids = ((lines ?? []) as any[]).map((l) => String(l.id));
  if (((lines ?? []) as any[]).some((l) => l.applied_tx_id)) throw new Error("Some lines from this statement are in the books, so it can't be deleted.");
  if (ids.length) {
    for (const t of ["fund_expense_records", "fund_investment_transactions", "fund_payable_settlements"]) {
      const { count } = await d.from(t).select("id", { count: "exact", head: true }).in("bank_line_id", ids);
      if (count) throw new Error("Lines from this statement are linked to other records, so it can't be deleted.");
    }
    const del = await d.from("bank_statement_lines").delete().eq("upload_id", uploadId);
    if (del.error) throw new Error("Couldn't delete the statement lines.");
  }
  const { error } = await d.from("bank_statement_uploads").delete().eq("id", uploadId).eq("offering_id", fundId);
  if (error) throw new Error("Couldn't delete the statement.");
  if (u.storage_path) await d.storage.from(BUCKET).remove([String(u.storage_path)]);
  console.info("[bank-statement-removed]", { fundId, uploadId, by: uid, lines: ids.length });
  return { removed: true, fileName: String(u.file_name ?? "") };
}

/** Read-only general ledger for a period, built from the fund's bookkeeping entries, asset list and liabilities. */
export async function fundLedger(uid: string, fundId: string, i: { start: string; end: string }) {
  await assertFundBankingRead(await db(), uid, fundId);
  if (i.end < i.start) throw new Error("The period end must be on or after the start.");
  const d = await db();
  const names = await (await import("./fund-money-names.server")).fundMoneyNames(fundId);
  const rows: any[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await d.from("fund_ledger_entries").select("id, entry_date, description, category, direction, amount_cents, bank_transaction_id, voided_at, void_reason")
      .eq("offering_id", fundId).lte("entry_date", i.end).order("entry_date").order("id").range(from, from + 999);
    if (error) throw new Error("The fund's bookkeeping couldn't be read. Please try again.");
    rows.push(...((data ?? []) as any[]));
    if ((data ?? []).length < 1000) break;
  }
  const { buildLedger } = await import("@/lib/fund-ledger-model");
  const { liabilitiesAt } = await import("@/lib/fund-books-model");
  const ledger = buildLedger(rows.map((r) => ({
    id: String(r.id), entry_date: String(r.entry_date), description: String(r.description ?? ""), category: String(r.category), direction: r.direction === "in" ? "in" as const : "out" as const,
    amount_cents: Number(r.amount_cents), bank_transaction_id: r.bank_transaction_id ? String(r.bank_transaction_id) : null, voided: Boolean(r.voided_at), void_reason: (r.void_reason as string | null) ?? null,
    vendor: r.bank_transaction_id ? names.vendorByTx.get(String(r.bank_transaction_id)) ?? null : null,
  })), i.start, i.end, names.managerName, names.managers);
  // Each entry points back to its bank line and statement, so the ledger connects to Bank activity and Statement review.
  const links = await (await import("./books-links.server")).bookEntryLinks(fundId, rows.map((r) => String(r.bank_transaction_id ?? "")));
  const [assets, { data: liabs, error: liabError }] = await Promise.all([
    assetsWithMarks(fundId),
    d.from("fund_liabilities").select("id, description, kind, amount_cents, incurred_on, settled_on").eq("offering_id", fundId).order("incurred_on"),
  ]);
  if (liabError) throw new Error("The fund's liabilities couldn't be read. Please try again.");
  const held = assets.filter((a) => a.status !== "realized" && (!a.acquisition_date || String(a.acquisition_date) <= i.end));
  const liabilityRowsAll = ((liabs ?? []) as any[]).map((l) => ({ id: String(l.id), description: String(l.description ?? ""), kind: String(l.kind ?? "other"), amount_cents: Number(l.amount_cents), incurred_on: String(l.incurred_on), settled_on: l.settled_on ? String(l.settled_on) : null }));
  const openLiabilities = liabilityRowsAll.filter((l) => l.incurred_on <= i.end && (!l.settled_on || l.settled_on > i.end));
  const costCents = held.reduce((t, a) => t + Number(a.cost_basis_cents ?? 0), 0);
  const valueCents = held.reduce((t, a) => t + Number(a.latestValueCents ?? a.cost_basis_cents ?? 0), 0);
  const liabilitiesCents = liabilitiesAt(liabilityRowsAll, i.end);
  const cash = ledger.accounts.find((a) => a.key === "cash")?.closingCents ?? 0;
  const booksInvestments = ledger.accounts.find((a) => a.key === "investments")?.closingCents ?? 0;
  return {
    ...ledger, links, start: i.start, end: i.end,
    fundName: await (async () => { const { data } = await d.from("offerings").select("name, legal_entity_name").eq("id", fundId).maybeSingle(); return String(data?.legal_entity_name || data?.name || "Fund"); })(),
    register: {
      assets: held.map((a) => ({ id: String(a.id), name: String(a.asset_name), costCents: Number(a.cost_basis_cents ?? 0), valueCents: a.latestValueCents == null ? null : Number(a.latestValueCents), valueDate: (a.latestValueDate as string | null) ?? null })),
      liabilities: openLiabilities.map((l) => ({ id: l.id, description: l.description, amountCents: l.amount_cents, incurredOn: l.incurred_on })),
      investmentsCostCents: costCents, investmentsValueCents: valueCents, changeInValueCents: valueCents - costCents, liabilitiesCents,
      netAssetsCents: cash + valueCents - liabilitiesCents, purchasesVsAssetListCents: booksInvestments - costCents,
    },
  };
}

/** The fund's shared vendor, fund manager and asset names, for screens that only need the lists. Names only. */
export async function moneyNames(uid: string, fundId: string) {
  await assertFundBankingRead(await db(), uid, fundId);
  const names = await (await import("./fund-money-names.server")).fundMoneyNames(fundId);
  return { vendors: names.vendors, managers: names.managers, managerName: names.managerName, assets: names.assets, assetNames: names.assetNames };
}
