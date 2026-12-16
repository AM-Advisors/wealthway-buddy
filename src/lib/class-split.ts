/**
 * One investment divided between two or more fund classes. The investment's
 * own amount stays canonical; the parts must always add up to it. Each part is
 * judged against its own class range, and the person recording it always gives
 * a reason, because the investor never self-selects a class.
 */
export type ClassPart = { classKey: string; amountCents: number };
export type SplitClass = {
  key: string;
  name: string;
  minInvestmentCents?: number | null;
  maxInvestmentCents?: number | null;
};
export type SplitCheck = { ok: true; outsideRange: string[] } | { ok: false; error: string };

const usd = (cents: number) =>
  `$${(cents / 100).toLocaleString("en-US", { maximumFractionDigits: 2 })}`;
const total = (parts: ClassPart[]) => parts.reduce((s, p) => s + p.amountCents, 0);

/** True when the recorded parts still add up to the investment amount. */
export function splitInSync(
  parts: ClassPart[],
  investmentCents: number | null | undefined,
): boolean {
  return parts.length >= 2 && investmentCents != null && total(parts) === Number(investmentCents);
}

export function checkClassSplit(input: {
  hasMultipleClasses: boolean;
  classes: SplitClass[];
  investmentCents: number | null;
  parts: ClassPart[];
}): SplitCheck {
  const { classes, parts, investmentCents } = input;
  if (!input.hasMultipleClasses)
    return { ok: false, error: "This fund does not have multiple classes." };
  if (parts.length < 2) return { ok: false, error: "Enter an amount for at least two classes." };
  if (new Set(parts.map((p) => p.classKey)).size !== parts.length)
    return { ok: false, error: "Each class may appear only once." };
  const outsideRange: string[] = [];
  for (const p of parts) {
    const c = classes.find((x) => x.key === p.classKey);
    if (!c) return { ok: false, error: "That class does not exist on this fund." };
    if (!Number.isInteger(p.amountCents) || p.amountCents <= 0)
      return { ok: false, error: `Enter an amount above zero for ${c.name}.` };
    const below = c.minInvestmentCents != null && p.amountCents < c.minInvestmentCents;
    const above = c.maxInvestmentCents != null && p.amountCents >= c.maxInvestmentCents;
    if (below || above) outsideRange.push(c.name);
  }
  if (investmentCents == null || investmentCents <= 0)
    return { ok: false, error: "Enter the investment amount before dividing it between classes." };
  if (total(parts) !== investmentCents) {
    return {
      ok: false,
      error: `The class amounts add up to ${usd(total(parts))}, but this investment is ${usd(investmentCents)}. Update the investment amount first, or correct the class amounts.`,
    };
  }
  return { ok: true, outsideRange };
}

export function splitLabel(parts: ClassPart[], nameOf: (key: string) => string): string {
  return parts.map((p) => `${nameOf(p.classKey)} ${usd(p.amountCents)}`).join(" · ");
}

/** Shares a whole-investment figure (money received, units) across the parts in proportion; the last part takes the rounding remainder. */
export function shareAcrossParts(wholeCents: number, parts: ClassPart[]): number[] {
  const sum = total(parts);
  if (sum <= 0) return parts.map(() => 0);
  let left = wholeCents;
  return parts.map((p, i) => {
    const share = i === parts.length - 1 ? left : Math.round((wholeCents * p.amountCents) / sum);
    left -= share;
    return share;
  });
}

/**
 * The parts a fee run charges separately. Each class keeps its recorded amount as its weight and
 * every record id of that class. A division that no longer adds up is never charged by guesswork.
 */
export function feeClassParts(
  parts: ClassPart[],
  investmentCents: number | null | undefined,
  idsByClassKey: ReadonlyMap<string, string[]>,
): { ok: true; parts: (ClassPart & { classIds: string[] })[] } | { ok: false; error: string } {
  if (parts.length < 2) return { ok: true, parts: [] };
  if (!splitInSync(parts, investmentCents))
    return {
      ok: false,
      error:
        "An investor's class amounts no longer add up to the investment amount. Correct them under Fees and terms before running fees.",
    };
  return { ok: true, parts: parts.map((p) => ({ ...p, classIds: idsByClassKey.get(p.classKey) ?? [] })) };
}
