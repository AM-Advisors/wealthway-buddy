/**
 * Compares the fund's entered wire instructions with the bank evidence already
 * on file (statements and bank letters). Display only: it never verifies,
 * releases or changes anything; a person decides which account is right.
 */
export type BankEvidence = { source: "statement" | "letter"; bankName: string | null; last4: string | null; label: string };

const norm = (s: string | null | undefined) => String(s ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");
export const last4Of = (s: string | null | undefined) => {
  const d = String(s ?? "").replace(/\D/g, "");
  return d.length >= 4 ? d.slice(-4) : null;
};

/** Account ending found in a file name like "Wire-Details-Checking-3219.pdf". */
export function last4FromFileName(name: string | null | undefined): string | null {
  const m = String(name ?? "").replace(/\.[a-z0-9]+$/i, "").match(/(\d{4})(?!.*\d{4})/);
  return m?.[1] ?? null;
}

export function bankEvidenceMismatch(
  entered: { bankName: string | null; accountMasked: string | null } | null,
  evidence: BankEvidence[],
): string | null {
  if (!entered || evidence.length === 0) return null;
  const enteredLast4 = last4Of(entered.accountMasked);
  const enteredBank = norm(entered.bankName);
  for (const e of evidence) {
    const last4Differs = !!(e.last4 && enteredLast4 && e.last4 !== enteredLast4);
    const eb = norm(e.bankName);
    // The account service and its partner bank can be named differently on the same account.
    // Require matching account endings as well as the specific known name pair.
    const partnerNames = new Set(["mercury", "choicefinancialgroup"]);
    const samePartnerAccount = !!(e.last4 && enteredLast4 === e.last4 && partnerNames.has(eb) && partnerNames.has(enteredBank));
    const bankDiffers = !!(eb && enteredBank && !eb.includes(enteredBank) && !enteredBank.includes(eb) && !samePartnerAccount);
    if (last4Differs || bankDiffers) {
      const what = [e.bankName, e.last4 ? `ending ${e.last4}` : null].filter(Boolean).join(" ");
      return `The ${e.source === "statement" ? "bank statements" : "bank letter"} on file show ${what || e.label}, but the entered instructions are ${entered.bankName ?? "another bank"}${enteredLast4 ? ` ending ${enteredLast4}` : ""}. Check which account is right before verifying.`;
    }
  }
  return null;
}
