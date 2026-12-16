/**
 * What an investor sees about their own class or classes: the class name from the fund's
 * approved terms and the amount in each. Never fees, carry or another investor's class.
 */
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
