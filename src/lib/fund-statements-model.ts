// Pure layout for readable financial statements and a grouped general ledger, plus the
// fixed copy that is shared. Figures come only from buildStatements and buildLedger. No I/O.
import {
  buildStatements,
  isExpenseCategory,
  isIncomeCategory,
  type Entry,
} from "@/lib/fund-books-model";
import type { LedgerAccount, LedgerAccountKind, LedgerLine } from "@/lib/fund-ledger-model";

const DAY = 86_400_000;
const iso = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const at = (d: string) => Date.parse(`${d}T00:00:00Z`);
const shortDate = (d: string) =>
  new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });

/** A period start before any fund was created: the general ledger's "All time" choice. */
export const ALL_TIME_START = "0001-01-01";

/** True when a period covers every entry the fund has ever recorded. */
export function isAllTime(start: string): boolean {
  return start === ALL_TIME_START;
}

/** How a period is written to a person: "All time", or "Jan 1, 2026 to Dec 17, 2026". */
export function periodLabel(start: string, end: string): string {
  return isAllTime(start) ? "All time" : `${shortDate(start)} to ${shortDate(end)}`;
}

/** The period to compare with: the year before for a full calendar year, the same whole months before for whole months, otherwise the same number of days just before. Null for an all-time period, which has nothing before it. */
export function priorPeriod(start: string, end: string): { start: string; end: string } | null {
  if (isAllTime(start)) return null;
  if (
    start.slice(5) === "01-01" &&
    end.slice(5) === "12-31" &&
    start.slice(0, 4) === end.slice(0, 4)
  ) {
    const y = Number(start.slice(0, 4)) - 1;
    return { start: `${y}-01-01`, end: `${y}-12-31` };
  }
  // Whole months (a quarter, a half year) compare with the same number of whole months before.
  const first = new Date(at(start));
  const last = new Date(at(end));
  const endsMonth = new Date(at(end) + DAY).getUTCDate() === 1;
  if (first.getUTCDate() === 1 && endsMonth) {
    const months =
      (last.getUTCFullYear() - first.getUTCFullYear()) * 12 +
      last.getUTCMonth() -
      first.getUTCMonth() +
      1;
    return {
      start: iso(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() - months, 1)),
      end: iso(Date.UTC(first.getUTCFullYear(), first.getUTCMonth(), 0)),
    };
  }
  const days = Math.round((at(end) - at(start)) / DAY) + 1;
  const priorEnd = at(start) - DAY;
  return { start: iso(priorEnd - (days - 1) * DAY), end: iso(priorEnd) };
}

export type StatementRow = {
  key: string;
  label: string;
  /** Null for a heading. */
  cents: number | null;
  /** Null when there is no earlier figure to compare with. */
  priorCents: number | null;
  style: "heading" | "line" | "subtotal" | "total";
  /** Bookkeeping category behind this line, when it has one. */
  category?: string;
};

export type StatementView = {
  start: string;
  end: string;
  /** Null for an all-time period, which has no earlier period to compare with. */
  prior: { start: string; end: string } | null;
  balanceSheet: StatementRow[];
  incomeStatement: StatementRow[];
  changesInCapital: StatementRow[];
  /** Partners' capital on the balance sheet less the capital roll-forward. */
  capitalDifferenceCents: number;
};

const heading = (key: string, label: string): StatementRow => ({
  key,
  label,
  cents: null,
  priorCents: null,
  style: "heading",
});
const row = (
  key: string,
  label: string,
  cents: number,
  priorCents: number | null,
  style: StatementRow["style"] = "line",
  category?: string,
): StatementRow => ({ key, label, cents, priorCents, style, ...(category ? { category } : {}) });

function byCategory(
  entries: Entry[],
  start: string,
  end: string,
  match: (c: string) => boolean,
  dir: "in" | "out",
) {
  const out = new Map<string, number>();
  for (const e of entries) {
    if (e.entry_date < start || e.entry_date > end || !match(e.category)) continue;
    out.set(
      e.category,
      (out.get(e.category) ?? 0) + (e.direction === dir ? e.amount_cents : -e.amount_cents),
    );
  }
  return out;
}

/**
 * Statements laid out as sections, lines, subtotals and totals, with the earlier period beside
 * each figure. Investment values are kept as of today only, so earlier investment figures and
 * the totals that depend on them have no comparison.
 */
export function statementView(i: {
  entries: Entry[];
  start: string;
  end: string;
  assets: { costCents: number; valueCents: number }[];
  liabilitiesCents: number;
  priorLiabilitiesCents: number;
}): StatementView {
  const prior = priorPeriod(i.start, i.end);
  const now = buildStatements(i.entries, i.start, i.end, i.assets, i.liabilitiesCents);
  // An all-time period has nothing before it. The earlier period is then built from no entries and
  // every comparison cell is blanked below.
  const before = prior
    ? buildStatements(i.entries, prior.start, prior.end, i.assets, i.priorLiabilitiesCents)
    : buildStatements([], i.start, i.end, [], 0);
  const lines = (match: (c: string) => boolean, dir: "in" | "out", prefix: string) => {
    const cur = byCategory(i.entries, i.start, i.end, match, dir);
    const old = prior
      ? byCategory(i.entries, prior.start, prior.end, match, dir)
      : new Map<string, number>();
    return [...new Set([...cur.keys(), ...old.keys()])]
      .sort((a, b) => a.localeCompare(b))
      .map((c) => row(`${prefix}:${c}`, c, cur.get(c) ?? 0, old.get(c) ?? 0, "line", c));
  };
  const bs = now.balanceSheet;
  const is = now.incomeStatement;
  const cc = now.changesInCapital;
  const view: StatementView = {
    start: i.start,
    end: i.end,
    prior,
    balanceSheet: [
      heading("assets", "Assets"),
      row("cash", "Cash", bs.cashCents, before.balanceSheet.cashCents),
      row("investments", "Investments at value", bs.investmentsCents, null),
      row("total_assets", "Total assets", bs.totalAssetsCents, null, "subtotal"),
      heading("liabilities", "Liabilities"),
      row(
        "liabilities_total",
        "Total liabilities",
        bs.liabilitiesCents,
        before.balanceSheet.liabilitiesCents,
        "subtotal",
      ),
      heading("capital", "Partners' capital"),
      row("partners_capital", "Total partners' capital", bs.partnersCapitalCents, null, "total"),
    ],
    incomeStatement: [
      heading("income", "Income"),
      ...lines(isIncomeCategory, "in", "income"),
      row(
        "income_total",
        "Total income",
        is.incomeCents,
        before.incomeStatement.incomeCents,
        "subtotal",
      ),
      heading("expenses", "Expenses"),
      ...lines(isExpenseCategory, "out", "expense"),
      row(
        "expenses_total",
        "Total expenses",
        is.expensesCents,
        before.incomeStatement.expensesCents,
        "subtotal",
      ),
      row(
        "net_income",
        "Net income",
        is.netIncomeCents,
        before.incomeStatement.netIncomeCents,
        "subtotal",
      ),
      row("unrealized", "Change in value of investments", is.unrealizedGainCents, null),
      row("total_return", "Total return", is.totalReturnCents, null, "total"),
    ],
    changesInCapital: [
      row("opening", "Opening capital", cc.openingCents, before.changesInCapital.openingCents),
      row(
        "contributions",
        "Contributions",
        cc.contributionsCents,
        before.changesInCapital.contributionsCents,
        "line",
        "Capital contribution",
      ),
      row(
        "distributions",
        "Distributions",
        -cc.distributionsCents,
        -before.changesInCapital.distributionsCents,
        "line",
        "Distribution",
      ),
      row("net_income", "Net income", cc.netIncomeCents, before.changesInCapital.netIncomeCents),
      row("unrealized", "Change in value of investments", cc.unrealizedCents, null),
      row("closing", "Closing capital", cc.closingCents, null, "total"),
    ],
    capitalDifferenceCents: cc.closingCents - bs.partnersCapitalCents,
  };
  return prior ? view : blankPrior(view);
}

/** Every comparison cell empty, for a period with no earlier period. */
function blankPrior(v: StatementView): StatementView {
  const empty = (rows: StatementRow[]) => rows.map((r) => ({ ...r, priorCents: null }));
  return {
    ...v,
    balanceSheet: empty(v.balanceSheet),
    incomeStatement: empty(v.incomeStatement),
    changesInCapital: empty(v.changesInCapital),
  };
}

/** Accounting style: negatives in parentheses, never a minus sign. */
export function statementMoney(cents: number | null | undefined): string {
  if (cents == null) return "";
  const v = (Math.abs(cents) / 100).toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return cents < 0 ? `($${v})` : `$${v}`;
}

export const LEDGER_GROUPS: { key: string; label: string; kinds: LedgerAccountKind[] }[] = [
  { key: "assets", label: "Assets", kinds: ["cash", "investment"] },
  { key: "capital", label: "Capital", kinds: ["contribution", "distribution"] },
  { key: "income", label: "Income", kinds: ["income"] },
  { key: "expenses", label: "Expenses", kinds: ["expense"] },
];

export type LedgerGroup = {
  key: string;
  label: string;
  accounts: LedgerAccount[];
  inCents: number;
  outCents: number;
};

/** Accounts under plain headings, each with its money in and out. Empty groups are left out. */
export function groupLedger(accounts: readonly LedgerAccount[]): LedgerGroup[] {
  return LEDGER_GROUPS.map((g) => {
    const list = accounts.filter((a) => g.kinds.includes(a.kind));
    return {
      key: g.key,
      label: g.label,
      accounts: list,
      inCents: list.reduce((t, a) => t + a.inCents, 0),
      outCents: list.reduce((t, a) => t + a.outCents, 0),
    };
  }).filter((g) => g.accounts.length > 0);
}

/** Entries matching what was typed: words in the description or category, or an amount. */
export function filterLedgerLines(
  lines: readonly LedgerLine[],
  query: string,
  showVoided: boolean,
): LedgerLine[] {
  const q = query.trim().toLowerCase();
  const amount = q.replace(/[$,\s]/g, "");
  const isAmount = amount !== "" && /^\d+(\.\d{0,2})?$/.test(amount);
  return lines.filter((l) => {
    if (l.voided && !showVoided) return false;
    if (!q) return true;
    if (`${l.description} ${l.category} ${l.vendor ?? ""} ${l.attributedTo ?? ""}`.toLowerCase().includes(q)) return true;
    if (!isAmount) return false;
    return [l.inCents, l.outCents].some((c) => c > 0 && (c / 100).toFixed(2).startsWith(amount));
  });
}

/** Entries whose bank text can identify an individual investor. */
const PERSONAL_CATEGORIES = new Set(["Capital contribution", "Distribution"]);

/**
 * The ledger as investors and people outside the fund may see it: contribution and
 * distribution entries keep their date and amount but lose their bank text, and
 * corrections (which can quote that text) are left out.
 */
export function redactLedgerForAudience(accounts: readonly LedgerAccount[]): LedgerAccount[] {
  return accounts.map((a) => ({
    ...a,
    lines: a.lines
      .filter((l) => !l.voided)
      .map((l) => ({
        ...l,
        description: PERSONAL_CATEGORIES.has(l.category) ? l.category : l.description,
        bankTransactionId: null,
        voidReason: null,
      })),
  }));
}

export type LedgerRegister = {
  assets: {
    id: string;
    name: string;
    costCents: number;
    valueCents: number | null;
    valueDate: string | null;
  }[];
  liabilities: { id: string; description: string; amountCents: number; incurredOn: string }[];
  investmentsCostCents: number;
  investmentsValueCents: number;
  changeInValueCents: number;
  liabilitiesCents: number;
  netAssetsCents: number;
  purchasesVsAssetListCents: number;
};

/** The fixed copy that is shared. It is stored once and never recalculated. */
export type FinancialSnapshot = {
  version: 1;
  fundName: string;
  start: string;
  end: string;
  preparedAt: string;
  statements: StatementView | null;
  ledger: {
    accounts: LedgerAccount[];
    agrees: boolean;
    differenceCents: number;
    register: LedgerRegister;
  } | null;
};

export type ShareAudience = "manager" | "auditor" | "investor" | "outside";
export const SHARE_AUDIENCE_LABELS: Record<ShareAudience, string> = {
  manager: "Fund managers",
  auditor: "Auditors",
  investor: "Investors",
  outside: "Someone else",
};
/** Fund managers and auditors read the full ledger; everyone else reads the investor-safe one. */
export const seesFullLedger = (audience: ShareAudience | "staff") =>
  audience === "staff" || audience === "manager" || audience === "auditor";

export function snapshotForAudience(
  s: FinancialSnapshot,
  audience: ShareAudience | "staff",
): FinancialSnapshot {
  if (seesFullLedger(audience) || !s.ledger) return s;
  return { ...s, ledger: { ...s.ledger, accounts: redactLedgerForAudience(s.ledger.accounts) } };
}

export type ShareStatus = "pending" | "approved" | "replaced" | "stopped" | "cancelled";
export const SHARE_STATUS_LABELS: Record<ShareStatus, string> = {
  pending: "Waiting for approval",
  approved: "Shared",
  replaced: "Replaced by a newer copy",
  stopped: "Sharing stopped",
  cancelled: "Cancelled before sharing",
};

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
export const MAX_OUTSIDE_EMAILS = 10;

/** What must be true before a copy can be prepared. */
export function shareRequestError(i: {
  includeStatements: boolean;
  includeLedger: boolean;
  start: string;
  end: string;
  audiences: readonly string[];
  outsideEmails: readonly string[];
  today: string;
}): string | null {
  if (!i.includeStatements && !i.includeLedger)
    return "Choose what to share: financial statements, the general ledger, or both.";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(i.start) || !/^\d{4}-\d{2}-\d{2}$/.test(i.end))
    return "Choose the period to share.";
  if (i.end < i.start) return "The period end must be on or after the start.";
  if (i.end > i.today) return "The period cannot end in the future.";
  if (i.audiences.length === 0 && i.outsideEmails.length === 0) return "Choose who to share with.";
  if (i.outsideEmails.some((e) => !EMAIL.test(e.trim())))
    return "Check the email address for the person outside the fund.";
  if (i.outsideEmails.length > MAX_OUTSIDE_EMAILS)
    return `Share with no more than ${MAX_OUTSIDE_EMAILS} outside email addresses at a time.`;
  return null;
}

/** A copy can be opened only while it is the approved, current one. */
export function shareOpenError(status: string): string | null {
  if (status === "approved") return null;
  if (status === "replaced") return "This copy was replaced by a newer one.";
  if (status === "stopped") return "Sharing of this copy has been stopped.";
  return "This copy has not been approved for sharing.";
}

export const OUTSIDE_LINK_DAYS = 30;
export const CODE_MINUTES = 10;
export const MAX_CODE_ATTEMPTS = 5;

/** Whether an outside link may still be used, and whether a typed code may be checked. */
export function outsideLinkError(r: {
  revokedAt: string | null;
  expiresAt: string | null;
  now: string;
}): string | null {
  if (r.revokedAt) return "This link has been turned off.";
  if (!r.expiresAt || r.expiresAt <= r.now)
    return "This link has expired. Ask the fund for a new one.";
  return null;
}
export function codeCheckError(r: {
  codeExpiresAt: string | null;
  attempts: number;
  now: string;
}): string | null {
  if (!r.codeExpiresAt) return "Ask for a code first.";
  if (r.attempts >= MAX_CODE_ATTEMPTS) return "Too many tries. Ask for a new code.";
  if (r.codeExpiresAt <= r.now) return "That code has expired. Ask for a new one.";
  return null;
}
