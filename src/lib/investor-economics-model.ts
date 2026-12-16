/** Pure resolver: what each investor pays. Order: fund default → class → active side letter; a pending side letter is shown as proposed, never applied. Display only. */
import { expiryStatus } from './side-letter-model';
export type Rate = number | null;
export type EconClass = { key: string; name: string; fee: Rate; carry: Rate; pref?: Rate };
export type EconLetter = { id: string; onboardingId: string | null; status: string; fee: Rate; carry: Rate };
export type EconInvestor = { id: string; investor: string; classKey: string | null; /** Set when one investment is divided between classes. */ classKeys?: string[] | null; /** Recorded class amounts that add up to the investment: one line per class. */ parts?: { classKey: string; amountCents: number }[] | null; amountCents?: number | null; stage: string };
export type EconRow = {
  id: string; /** The investment this line belongs to; a divided investment has one line per class. */ onboardingId: string; investor: string; className: string | null; amountCents: number | null; fee: Rate; carry: Rate; pref: Rate;
  source: string; proposed: { fee: Rate; carry: Rate } | null; letterId: string | null; locked: boolean;
};

export const LOCKED_STAGES = new Set(["signature", "harmonious_review", "approved_to_fund", "awaiting_funds", "complete", "closed"]);

/** Reads a rate like "0%", "1.5 %", "waived" from a side-letter term value. */
export function parseRate(v: string | null | undefined): Rate {
  if (v == null) return null;
  const s = String(v).trim().toLowerCase();
  if (!s) return null;
  if (s === "waived" || s === "none") return 0;
  const n = Number(s.replace(/[%\s]/g, ""));
  return Number.isFinite(n) && n >= 0 && n <= 100 ? n : null;
}

export function letterRates(terms: { category: string; value?: string | null }[] | null | undefined) {
  const t = terms ?? [];
  return {
    fee: parseRate(t.find((x) => x.category === "fee_discount")?.value),
    carry: parseRate(t.find((x) => x.category === "carry_reduction")?.value),
  };
}

/** Investor fee summary only, never ledger calculations or contractual history. */
export function investorFeeSummary(
  defaults: { fee: Rate; carry: Rate },
  letters: { id: string; offering_id: string; onboarding_id: string | null; status: string; effective_date: string | null; expiry_date: string | null; terms: unknown }[],
  investment: { offeringId: string; onboardingId: string },
  today = new Date(),
) {
  const mine = letters.filter(l => l.offering_id === investment.offeringId && l.onboarding_id === investment.onboardingId && l.status === 'active'
    && ['active', 'expiring'].includes(expiryStatus({ effectiveDate: l.effective_date, expiryDate: l.expiry_date }, today)));
  const rates = (category: string): Rate => {
    const values: number[] = [];
    for (const letter of mine) {
      if (!Array.isArray(letter.terms)) throw new Error('Your side letter fees need review by the fund manager.');
      for (const term of letter.terms) {
        if (!term || typeof term !== 'object' || term.category !== category) continue;
        const value = typeof term.value === 'string' ? parseRate(term.value) : null;
        if (value == null) throw new Error('Your side letter fees need review by the fund manager.');
        values.push(value);
      }
    }
    if (new Set(values).size > 1) throw new Error('Your side letters contain different fees. Ask the fund manager to review them.');
    return values[0] ?? null;
  };
  const fee = rates('fee_discount');
  const carry = rates('carry_reduction');
  return { fee: fee ?? defaults.fee, carry: carry ?? defaults.carry, source: fee != null || carry != null ? 'Side letter' : 'Fund default' };
}

export function resolveEconomics(
  defaults: { fee: Rate; carry: Rate; pref?: Rate },
  classes: EconClass[],
  investors: EconInvestor[],
  letters: EconLetter[],
): EconRow[] {
  const cls = new Map(classes.map((c) => [c.key, c]));
  return investors.flatMap((i): EconRow[] => {
    const parts = i.parts ?? [];
    // Divided between classes: each class's amount carries its own class terms; a side letter still covers the whole investment.
    if (parts.length >= 2 && parts.every((p) => cls.has(p.classKey))) {
      const lettersOfMine = letters.filter((l) => l.onboardingId === i.id);
      const live = lettersOfMine.find((l) => l.status === "active");
      const waiting = lettersOfMine.find((l) => l.status === "proposed");
      return parts.map((p) => {
        const c = cls.get(p.classKey)!;
        const fee = live?.fee ?? c.fee ?? defaults.fee;
        const carry = live?.carry ?? c.carry ?? defaults.carry;
        return {
          id: `${i.id}:${p.classKey}`, onboardingId: i.id, investor: i.investor, className: c.name, amountCents: p.amountCents,
          fee, carry, pref: c.pref ?? defaults.pref ?? null, source: live ? "Side letter" : c.name,
          proposed: waiting ? { fee: waiting.fee ?? fee, carry: waiting.carry ?? carry } : null,
          letterId: (live ?? waiting)?.id ?? null, locked: LOCKED_STAGES.has(i.stage),
        };
      });
    }
    const split = (i.classKeys ?? []).map((k) => cls.get(k)).filter((x): x is EconClass => !!x);
    const c = split.length >= 2 ? null : i.classKey ? cls.get(i.classKey) ?? null : null;
    // Divided between classes: one rate is shown only when every class charges the same; never an average.
    const same = (pick: (x: EconClass) => Rate): Rate => {
      const values = split.map((x) => pick(x) ?? null);
      return values.every((v) => v === values[0]) ? values[0] ?? null : null;
    };
    let fee = split.length >= 2 ? same((x) => x.fee ?? defaults.fee) : c?.fee ?? defaults.fee;
    let carry = split.length >= 2 ? same((x) => x.carry ?? defaults.carry) : c?.carry ?? defaults.carry;
    let source = split.length >= 2 ? "Each class's terms" : c ? c.name : "Fund default";
    const mine = letters.filter((l) => l.onboardingId === i.id);
    const active = mine.find((l) => l.status === "active");
    if (active) {
      if (active.fee != null) fee = active.fee;
      if (active.carry != null) carry = active.carry;
      source = "Side letter";
    }
    const pending = mine.find((l) => l.status === "proposed");
    return [{
      id: i.id, onboardingId: i.id, investor: i.investor, className: split.length >= 2 ? split.map((x) => x.name).join(" + ") : c?.name ?? null, amountCents: i.amountCents ?? null, fee, carry,
      pref: split.length >= 2 ? same((x) => x.pref ?? defaults.pref ?? null) : c?.pref ?? defaults.pref ?? null, source,
      proposed: pending ? { fee: pending.fee ?? fee, carry: pending.carry ?? carry } : null,
      letterId: (active ?? pending)?.id ?? null,
      locked: LOCKED_STAGES.has(i.stage),
    }];
  });
}

export const fmtRate = (r: Rate) => (r == null ? " · " : `${r}%`);
