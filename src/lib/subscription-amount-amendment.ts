import { z } from "zod";
import type { AmendmentSource } from "./subscription-date-amendment";

/**
 * Amendment of the amount an investor signed for, when the commitment that counts now differs
 * (for example after capital calls or a reviewed amount change). Pure rules. Paperwork only:
 * it never issues a call, moves money or edits a signed agreement.
 */
export const amountAmendmentInput = z.object({
  onboardingId: z.string().uuid(),
  /** The commitment the preparer reviewed; the save is refused if it changed since. */
  newAmountCents: z.number().int().positive(),
  reason: z.string().trim().min(3).max(1000),
  agreements: z.array(z.object({ key: z.string().min(1).max(100), fingerprint: z.string().min(1).max(100) })).min(1).max(100),
});
export type AmountAmendmentInput = z.infer<typeof amountAmendmentInput>;
export type AmountAmendment = { id: string; signedCents: number; newCents: number; reason: string; text: string; status: string; requestedAt: string; signedAt: string | null; signerName: string | null };

export const usdCentsText = (cents: number) => `$${(cents / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export function amountAmendmentProblem(input: { signedCents: number | null; committedCents: number | null; newAmountCents: number; reason: string; agreementCount: number; openAmendment: boolean }): string | null {
  if (input.openAmendment) return "An amount amendment is already waiting for this investor's signature. Cancel it before preparing another.";
  if (input.signedCents == null) return "This investor has not signed a subscription agreement yet, so there is no signed amount to amend.";
  if (input.committedCents == null) return "Record this investor's commitment before preparing an amount amendment.";
  if (input.newAmountCents !== input.committedCents) return "The commitment changed. Reload and review the amendment again.";
  if (input.committedCents === input.signedCents) return "The commitment already equals the signed amount, so no amendment is needed.";
  if (input.agreementCount < 1) return "Select the signed subscription agreement this amends.";
  if (input.reason.trim().length < 3) return "Explain why the amount changed.";
  return null;
}

export function amountAmendmentText(input: { fund: string; investor: string; signedCents: number; newCents: number; reason: string; calledCents?: number | null }, agreements: Pick<AmendmentSource, "title" | "version" | "signedAt">[]): string {
  const lines = [
    "Subscription agreement amount amendment",
    `Fund: ${input.fund}`,
    `Investor: ${input.investor}`,
    `Reason: ${input.reason.trim()}`,
    `The subscription amount in the agreements listed below is amended from ${usdCentsText(input.signedCents)} to ${usdCentsText(input.newCents)}.`,
  ];
  for (const [i, a] of agreements.entries()) lines.push(`${i + 1}. ${a.title}${a.version ? ` (version ${a.version})` : ""}`, `Original recorded signing date: ${a.signedAt ?? "Not confirmed"}`);
  if (input.calledCents) lines.push(`Capital called on this investment to date: ${usdCentsText(input.calledCents)}. Called and received amounts are not changed by this amendment.`);
  lines.push(
    "This amendment concerns the subscription amount only. It does not issue a capital call, move money, change money already called or received, or create a signature on any earlier document.",
    "All other terms remain unchanged. The original agreements stay on file as signed. This amendment takes effect only when the investor signs this separate amendment.",
  );
  return lines.join("\n\n");
}

/** At signing: the amendment is stale if the commitment moved after it was prepared. */
export function amountAmendmentStale(amendmentNewCents: number, currentCommittedCents: number | null): boolean {
  return currentCommittedCents == null || currentCommittedCents !== amendmentNewCents;
}
