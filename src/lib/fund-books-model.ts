// Pure helpers for statement ingestion, books-derived K-1 totals, NAV pre-fill and simple statements. No I/O.
import { LEDGER_CATEGORIES } from "@/lib/fund-doc-templates";

export const EXTRA_CATEGORIES = ["Dividend income", "Investment sale", "Short-term gain", "Long-term gain", "Section 1231 gain", "Transfer (not income)", "Return of Capital"] as const;
export const STATEMENT_CATEGORIES = [...LEDGER_CATEGORIES, ...EXTRA_CATEGORIES] as string[];

const EXPENSES = new Set(["Management fee", "Legal fees", "Accounting & tax", "Bank fees", "Formation & filing", "Broker/Dealer fee", "Other expense", "Wire transfer fee", "Administration fee", "Harmonious fees", "Insurance", "Software & subscriptions", "Taxes & franchise fees", "Registered agent", "Audit fees", "Travel & meetings"]);
const NOT_PNL = new Set(["Capital contribution", "Investment purchase", "Investment sale", "Distribution", "Transfer (not income)", "Carried interest", "Return of Capital"]);

export const TRANSFER_CATEGORY = "Transfer (not income)";
/** One rule for what counts as an expense or as income, shared by statements, reports and the general ledger. */
export const isExpenseCategory = (c: string) => EXPENSES.has(c);
export const isIncomeCategory = (c: string) => !NOT_PNL.has(c) && !EXPENSES.has(c);

export type Entry = { entry_date: string; category: string; direction: "in" | "out"; amount_cents: number; onboarding_id?: string | null };

export const normDesc = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim().slice(0, 40);
export const dedupeKey = (date: string, cents: number, dir: string, desc: string) => `${date}|${cents}|${dir}|${normDesc(desc)}`;

/** Saved identity of a bank line: scoped to its fund, and numbered when the same line legitimately repeats (two identical wire fees on one day). */
export const fundLineKey = (fundId: string, base: string, occurrence = 1) => `${fundId}|${base}${occurrence > 1 ? `|#${occurrence}` : ""}`;
export type StatementLineIdentity = { id: string; line_no: number; posted_on: string; amount_cents: number; direction: string; description: string };
/**
 * One key per statement line. Identical lines on the same statement are counted in statement order, so each
 * saves separately, while the same statement applied twice produces the same keys and is still refused.
 * `legacyKey` is the unscoped key older records carry; only the first occurrence can match one.
 */
export function statementLineKeys(fundId: string, lines: StatementLineIdentity[]) {
  const counts = new Map<string, number>();
  const out = new Map<string, { key: string; legacyKey: string | null }>();
  for (const l of [...lines].sort((a, b) => a.line_no - b.line_no)) {
    const base = dedupeKey(l.posted_on, Math.abs(Number(l.amount_cents)), l.direction, l.description);
    const n = (counts.get(base) ?? 0) + 1;
    counts.set(base, n);
    out.set(l.id, { key: fundLineKey(fundId, base, n), legacyKey: n === 1 ? base : null });
  }
  return out;
}

export type StatementCopyIdentity = {
  id: string; file_name: string; status: string; account_mask: string | null;
  period_start: string | null; period_end: string | null;
  opening_balance_cents: number | string | null; closing_balance_cents: number | string | null;
};

/** Dates alone are a warning, never proof that an unchecked upload is safe to discard. */
export function statementCopyOf(upload: StatementCopyIdentity, applied: StatementCopyIdentity[]): { kind: "exact" | "same_period"; fileName: string } | null {
  if (upload.status === "applied" || !upload.period_start || !upload.period_end) return null;
  const matches = applied.filter((a) => a.id !== upload.id && a.status === "applied"
    && a.period_start === upload.period_start && a.period_end === upload.period_end
    && !(a.account_mask && upload.account_mask && a.account_mask !== upload.account_mask));
  const exact = matches.find((a) => a.account_mask && upload.account_mask
    && a.opening_balance_cents != null && upload.opening_balance_cents != null
    && a.closing_balance_cents != null && upload.closing_balance_cents != null
    && Number(a.opening_balance_cents) === Number(upload.opening_balance_cents)
    && Number(a.closing_balance_cents) === Number(upload.closing_balance_cents));
  const match = exact ?? matches[0];
  return match ? { kind: exact ? "exact" : "same_period", fileName: match.file_name } : null;
}

/** A statement save failure names the exact line and the reason returned by the database. */
export function statementLineError(
  line: { line_no: number; posted_on: string; description: string },
  step: "bank" | "ledger",
  reason: string | null | undefined,
) {
  const description = line.description.replace(/\s+/g, " ").trim().slice(0, 80) || "No description";
  const detail = reason?.trim() || "The database returned no error description.";
  return `Couldn't record line ${line.line_no} ("${description}" on ${line.posted_on}) in ${step === "bank" ? "Banking" : "Bookkeeping"}: ${detail}`;
}

/** Wire fees are expenses for either wire direction; a principal wire is never a fee. */
export function isWireTransferFee(description: string): boolean {
  const normalized = description.toLowerCase().replace(/[^a-z0-9]+/g, " ");
  return /\bwire(?: (?:transfer|in|out|incoming|outgoing)){0,2} fees?\b/.test(normalized);
}

/** Use only the source statement's bank, never another vendor guessed from its description. */
export function statementWireFeeDefaults(description: string, bankName: string | null | undefined) {
  return isWireTransferFee(description) ? { category: "Wire transfer fee", vendor: bankName?.replace(/\s+/g, " ").trim() || null } : null;
}

/** Simple rules first; the AI suggestion fills in when no rule fires. */
export function ruleCategory(desc: string, dir: "in" | "out"): string | null {
  const d = desc.toLowerCase();
  if (isWireTransferFee(desc)) return "Wire transfer fee";
  if (/interest/.test(d)) return dir === "in" ? "Interest income" : "Bank fees";
  if (/dividend/.test(d)) return "Dividend income";
  if (/carried interest|carry (payment|distribution)/.test(d)) return "Carried interest";
  if (/admin(istration|istrative)? fee/.test(d)) return "Administration fee";
  if (/harmonious/.test(d)) return "Harmonious fees";
  if (/insurance|insur\b|d ?& ?o\b|e ?& ?o\b|premium/.test(d)) return "Insurance";
  if (/registered agent|\bcsc\b|ct corporation|northwest registered/.test(d)) return "Registered agent";
  if (/franchise tax|franchise fee|annual report|secretary of state|state tax|\birs\b|comptroller/.test(d)) return "Taxes & franchise fees";
  if (/\baudit\b/.test(d)) return "Audit fees";
  if (/subscription|software|saas/.test(d)) return "Software & subscriptions";
  if (/refund|reversal/.test(d)) return dir === "in" ? "Refund" : null;
  if (/(service|monthly|account) fee/.test(d)) return "Bank fees";
  if (/management fee/.test(d)) return "Management fee";
  if (/distribution/.test(d)) return "Distribution";
  return null;
}

/** Statement must tie: opening + in - out = closing (when both balances known). Every printed line counts, including ones set aside
 *  as already in the books, so the list, the open statement and Apply must all call this without `skip`. */
export function balanceTie(opening: number | null, closing: number | null, lines: { amount_cents: number; direction: string; skip?: boolean }[]) {
  if (opening == null || closing == null) return { known: false, ties: true, gapCents: 0 };
  const net = lines.filter((l) => !l.skip).reduce((t, l) => t + (l.direction === "in" ? l.amount_cents : -l.amount_cents), 0);
  const gap = closing - (opening + net);
  return { known: true, ties: gap === 0, gapCents: gap };
}

const inYear = (e: Entry, y: number) => e.entry_date >= `${y}-01-01` && e.entry_date <= `${y}-12-31`;
const signed = (e: Entry, positiveDir: "in" | "out") => (e.direction === positiveDir ? e.amount_cents : -e.amount_cents);

/** Fund-level K-1 totals for a tax year from books entries. */
export function deriveK1Totals(entries: Entry[], year: number) {
  const t = { ordinary_income: 0, interest: 0, dividends: 0, st_gain: 0, lt_gain: 0, sec1231: 0, deductions: 0, distributions: 0 };
  for (const e of entries.filter((x) => inYear(x, year))) {
    switch (e.category) {
      case "Interest income": t.interest += signed(e, "in"); break;
      case "Dividend income": t.dividends += signed(e, "in"); break;
      case "Short-term gain": t.st_gain += signed(e, "in"); break;
      case "Long-term gain": t.lt_gain += signed(e, "in"); break;
      case "Section 1231 gain": t.sec1231 += signed(e, "in"); break;
      case "Other income": t.ordinary_income += signed(e, "in"); break;
      case "Distribution": t.distributions += signed(e, "out"); break;
      default: if (EXPENSES.has(e.category)) t.deductions += signed(e, "out");
    }
  }
  return t;
}

/** Each investor's money in (contributions tagged to them) through year end, net of nothing else. */
export function investorBasis(entries: Entry[], year: number) {
  const m = new Map<string, number>();
  for (const e of entries) if (e.category === "Capital contribution" && e.onboarding_id && e.entry_date <= `${year}-12-31`) m.set(e.onboarding_id, (m.get(e.onboarding_id) ?? 0) + signed(e, "in"));
  return m;
}

/** Distributions paid to each investor in the year (box 19 directly, not pro rata). */
export function investorDistributions(entries: Entry[], year: number) {
  const m = new Map<string, number>();
  for (const e of entries) if (e.category === "Distribution" && e.onboarding_id && inYear(e, year)) m.set(e.onboarding_id, (m.get(e.onboarding_id) ?? 0) + signed(e, "out"));
  return m;
}

export function cashThrough(entries: Entry[], date: string) {
  return entries.filter((e) => e.entry_date <= date && e.category !== "Transfer (not income)").reduce((t, e) => t + (e.direction === "in" ? e.amount_cents : -e.amount_cents), 0);
}

/** Simple statements for a period from books entries plus the asset marks. */
export type Liability = { amount_cents: number; incurred_on: string; settled_on: string | null };
/** Liabilities still open at a date (incurred on/before, not settled by then). */
export function liabilitiesAt(ls: Liability[], date: string) {
  return ls.filter((l) => l.incurred_on <= date && (!l.settled_on || l.settled_on > date)).reduce((t, l) => t + l.amount_cents, 0);
}

/** Month-end balance sheet series for charts: cash, investments (current marks), liabilities, net assets. */
export function balanceSeries(entries: Entry[], ls: Liability[], investmentsCents: number, end: string, months = 12) {
  const out: { label: string; cash: number; investments: number; liabilities: number; netAssets: number }[] = [];
  const first = [...entries.map((e) => e.entry_date), ...ls.map((l) => l.incurred_on)].sort()[0];
  if (!first) return out;
  const e = new Date(`${end}T00:00:00Z`);
  for (let i = months - 1; i >= 0; i--) {
    const d = new Date(Date.UTC(e.getUTCFullYear(), e.getUTCMonth() - i + 1, 0));
    const iso = (i === 0 ? end : d.toISOString().slice(0, 10));
    if (iso < first.slice(0, 7) + "-01") continue;
    const cash = cashThrough(entries, iso), liab = liabilitiesAt(ls, iso), inv = investmentsCents;
    out.push({ label: iso.slice(0, 7), cash, investments: inv, liabilities: liab, netAssets: cash + inv - liab });
  }
  return out;
}

export function buildStatements(entries: Entry[], start: string, end: string, assets: { costCents: number; valueCents: number }[], liabilitiesCents = 0) {
  const period = entries.filter((e) => e.entry_date >= start && e.entry_date <= end);
  const prior = entries.filter((e) => e.entry_date < start);
  const sum = (es: Entry[], cat: (c: string) => boolean, dir: "in" | "out") => es.filter((e) => cat(e.category)).reduce((t, e) => t + signed(e, dir), 0);
  const income = sum(period, (c) => !NOT_PNL.has(c) && !EXPENSES.has(c), "in");
  const expenses = sum(period, (c) => EXPENSES.has(c), "out");
  const investmentsCost = assets.reduce((t, a) => t + a.costCents, 0);
  const investmentsValue = assets.reduce((t, a) => t + a.valueCents, 0);
  const unrealized = investmentsValue - investmentsCost;
  const cash = cashThrough(entries, end);
  const contributions = sum(period, (c) => c === "Capital contribution", "in");
  const distributions = sum(period, (c) => c === "Distribution", "out");
  const openingCapital = sum(prior, (c) => c === "Capital contribution", "in") - sum(prior, (c) => c === "Distribution", "out")
    + sum(prior, (c) => !NOT_PNL.has(c) && !EXPENSES.has(c), "in") - sum(prior, (c) => EXPENSES.has(c), "out");
  const netIncome = income - expenses;
  return {
    balanceSheet: { cashCents: cash, investmentsCents: investmentsValue, totalAssetsCents: cash + investmentsValue, liabilitiesCents, partnersCapitalCents: cash + investmentsValue - liabilitiesCents },
    incomeStatement: { incomeCents: income, expensesCents: expenses, netIncomeCents: netIncome, unrealizedGainCents: unrealized, totalReturnCents: netIncome + unrealized },
    changesInCapital: { openingCents: openingCapital, contributionsCents: contributions, distributionsCents: distributions, netIncomeCents: netIncome, unrealizedCents: unrealized, closingCents: openingCapital + contributions - distributions + netIncome + unrealized },
  };
}

/** A statement line already carried by a fund accounting record must not book a second (simplified-ledger) entry. */
export function statementLineBooksAction(i: { category: string; alreadyBooked: boolean }): "ledger" | "skip" {
  if (i.alreadyBooked) return "skip";
  return i.category === "Transfer (not income)" ? "skip" : "ledger";
}

/** A past-dated record (paid on / posted on) must be a real date and not in the future. */
export function pastDateError(dateStr: string | null | undefined, today: string, label = "The date"): string | null {
  if (!dateStr || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return `${label} is required.`;
  if (dateStr > today) return `${label} can't be in the future.`;
  return null;
}

/** Validate a hand-entered statement line before saving it. */
export function manualLineError(l: { postedOn: string; description: string; amountCents: number; direction: string }, period: { start: string | null; end: string | null }, today: string): string | null {
  const d = pastDateError(l.postedOn, today, "The line date");
  if (d) return d;
  if (period.start && l.postedOn < period.start) return "The line date is before the statement period.";
  if (period.end && l.postedOn > period.end) return "The line date is after the statement period.";
  if (!l.description.trim()) return "Add a description.";
  if (!Number.isInteger(l.amountCents) || l.amountCents <= 0) return "Enter an amount above zero.";
  if (l.direction !== "in" && l.direction !== "out") return "Choose money in or money out.";
  return null;
}
