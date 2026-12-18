/**
 * What picking an investor on a Bank activity line does. Pure rule; the
 * money itself is still counted only by the canonical receipt path.
 */
export type InvestorPickAction = "tag_only" | "count" | "already_counted" | "refuse_counted_elsewhere";

export function investorPickAction(input: {
  /** Harmonious staff who may count money toward an investor. */
  staff: boolean;
  /** Incoming deposit; payments out never count toward funding. */
  incoming: boolean;
  pickedOnboardingId: string | null;
  /** The investment this bank line already counts toward, if any. */
  countedOnboardingId: string | null;
}): InvestorPickAction {
  if (input.countedOnboardingId) {
    return input.pickedOnboardingId === input.countedOnboardingId ? "already_counted" : "refuse_counted_elsewhere";
  }
  if (!input.pickedOnboardingId || !input.incoming || !input.staff) return "tag_only";
  return "count";
}
