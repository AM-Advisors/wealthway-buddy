// Pure: finds repeat costs (same payee paid more than once) in a fund's bank records. No I/O, nothing posted.
import { normDesc, ruleCategory } from "@/lib/fund-books-model";

export type CostTx = { id: string; posted_on: string; amount_cents: number; name: string | null; description?: string | null; direction: "in" | "out"; category?: string | null };
export type RepeatCost = {
  payee: string; category: string | null; count: number; totalCents: number; typicalCents: number;
  cadence: "Monthly" | "Quarterly" | "Yearly" | "Irregular"; lastDate: string; nextExpected: string | null; transactionIds: string[];
};

/** Payee key: description without digits/reference numbers, so "WIRE FEE 1234" and "WIRE FEE 5678" group together. */
export const payeeKey = (s: string) => normDesc(s.replace(/\d+/g, " ")).replace(/\s+/g, " ").trim();

const days = (a: string, b: string) => Math.round((Date.parse(b + "T12:00:00Z") - Date.parse(a + "T12:00:00Z")) / 86400000);
const addDays = (d: string, n: number) => new Date(Date.parse(d + "T12:00:00Z") + n * 86400000).toISOString().slice(0, 10);

export function cadenceFor(gaps: number[]): RepeatCost["cadence"] {
  if (!gaps.length) return "Irregular";
  const g = [...gaps].sort((a, b) => a - b)[Math.floor(gaps.length / 2)]!;
  if (g >= 25 && g <= 35) return "Monthly";
  if (g >= 80 && g <= 100) return "Quarterly";
  if (g >= 340 && g <= 390) return "Yearly";
  return "Irregular";
}

/** Outgoing payments to the same payee at least twice. Category: the saved books category, else the description rule. */
export function findRepeatCosts(txs: CostTx[]): RepeatCost[] {
  const groups = new Map<string, CostTx[]>();
  for (const t of txs) {
    if (t.direction !== "out") continue;
    const label = (t.name || t.description || "").trim();
    const k = payeeKey(label);
    if (!k) continue;
    groups.set(k, [...(groups.get(k) ?? []), t]);
  }
  const out: RepeatCost[] = [];
  for (const list of groups.values()) {
    if (list.length < 2) continue;
    const s = [...list].sort((a, b) => a.posted_on.localeCompare(b.posted_on));
    const gaps = s.slice(1).map((t, i) => days(s[i]!.posted_on, t.posted_on));
    const amounts = s.map((t) => Math.abs(Number(t.amount_cents))).sort((a, b) => a - b);
    const cadence = cadenceFor(gaps);
    const last = s[s.length - 1]!;
    const step = cadence === "Monthly" ? 30 : cadence === "Quarterly" ? 91 : cadence === "Yearly" ? 365 : 0;
    const label = (last.name || last.description || "").trim();
    out.push({
      payee: label, category: s.map((t) => t.category).filter(Boolean).pop() ?? ruleCategory(label, "out"),
      count: s.length, totalCents: amounts.reduce((a, b) => a + b, 0), typicalCents: amounts[Math.floor(amounts.length / 2)]!,
      cadence, lastDate: last.posted_on, nextExpected: step ? addDays(last.posted_on, step) : null, transactionIds: s.map((t) => t.id),
    });
  }
  return out.sort((a, b) => b.totalCents - a.totalCents);
}
