/**
 * What an investor sees about their own class or classes: the class name from the fund's
 * approved terms and the amount in each. Never draft terms or another investor's class.
 */
import { shareAcrossParts } from "@/lib/class-split";

export type InvestorClassLine = { name: string; amountCents: number };

export function investorClassLines(input: {
  multipleClasses: boolean;
  approvedClasses: readonly { key: string; name: string }[];
  classKey: string | null;
  parts: readonly { classKey: string; amountCents: number }[];
  investmentCents: number | null;
}): InvestorClassLine[] {
  if (!input.multipleClasses) return [];
  const nameOf = (key: string) => input.approvedClasses.find((c) => c.key === key)?.name ?? null;
  if (input.parts.length >= 2) {
    const lines = input.parts.map((p) => ({ name: nameOf(p.classKey), amountCents: p.amountCents }));
    // A division that names an unapproved class or no longer adds up is under review: show nothing.
    const sum = input.parts.reduce((s, p) => s + p.amountCents, 0);
    if (lines.some((l) => !l.name) || sum !== (input.investmentCents ?? -1)) return [];
    return lines as InvestorClassLine[];
  }
  const name = input.classKey ? nameOf(input.classKey) : null;
  return name && input.investmentCents ? [{ name, amountCents: input.investmentCents }] : [];
}

/** One class of the investor's own holding in Portfolio: its amounts and that class's approved terms. */
export type InvestorClassHolding = {
  key: string;
  name: string;
  commitment_cents: number;
  funded_cents: number;
  fee_pct: number | null;
  carry_pct: number | null;
  preferred_return_pct: number | null;
  /** An active side letter sets this investor's fee and carry, so class fee and carry are not shown. */
  side_letter: boolean;
};
export type ApprovedClassTerms = { key: string; name: string; fee: number | null; carry: number | null; pref: number | null };

/**
 * Each class counted separately: its recorded amount, its share of the money received and its own
 * approved terms. Shows nothing for single-class funds, unapproved classes or a division under review.
 */
export function investorClassHoldings(input: {
  multipleClasses: boolean;
  approvedClasses: readonly ApprovedClassTerms[];
  classKey: string | null;
  parts: readonly { classKey: string; amountCents: number }[];
  investmentCents: number | null;
  fundedCents: number;
  sideLetter: boolean;
}): InvestorClassHolding[] {
  if (!input.multipleClasses || !input.investmentCents) return [];
  const divided = input.parts.length >= 2;
  const lines = divided ? [...input.parts] : input.classKey ? [{ classKey: input.classKey, amountCents: input.investmentCents }] : [];
  if (divided && lines.reduce((s, p) => s + p.amountCents, 0) !== input.investmentCents) return [];
  const terms = lines.map((l) => input.approvedClasses.find((c) => c.key === l.classKey));
  if (!lines.length || terms.some((t) => !t)) return [];
  const funded = shareAcrossParts(Math.max(0, input.fundedCents), lines);
  return lines.map((l, n) => {
    const t = terms[n]!;
    return {
      key: t.key, name: t.name, commitment_cents: l.amountCents, funded_cents: funded[n] ?? 0,
      fee_pct: input.sideLetter ? null : t.fee, carry_pct: input.sideLetter ? null : t.carry, preferred_return_pct: t.pref,
      side_letter: input.sideLetter,
    };
  });
}

/** Two investments in the same fund add together class by class. */
export function mergeClassHoldings(lines: InvestorClassHolding[]): InvestorClassHolding[] {
  const byKey = new Map<string, InvestorClassHolding>();
  for (const l of lines) {
    const cur = byKey.get(l.key);
    if (!cur) { byKey.set(l.key, { ...l }); continue; }
    cur.commitment_cents += l.commitment_cents;
    cur.funded_cents += l.funded_cents;
    if (l.side_letter && !cur.side_letter) { cur.side_letter = true; cur.fee_pct = null; cur.carry_pct = null; }
  }
  return [...byKey.values()];
}
