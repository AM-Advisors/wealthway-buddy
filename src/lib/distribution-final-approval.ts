/**
 * Selects the investor lines covered by one final-approval action. Date approval
 * includes only investors with confirmed bank details; everyone else remains
 * unapproved and is reported back to the caller. No payment is sent here.
 */
import { payoutDateGroups } from "@/lib/distribution-payout-timing";

export type FinalApprovalCandidate = {
  id: string;
  netCents: number;
  bankReady: boolean;
  paid: boolean;
  choice?: string | null | undefined;
  group?: string | null | undefined;
  approved: boolean;
};

export type FinalApprovalSelection<T extends FinalApprovalCandidate> = {
  lines: T[];
  /** On a date group, investors whose bank details are not confirmed. */
  skipped: T[];
  alreadyApproved: T[];
  missingIds: string[];
};

export function selectFinalApprovalLines<T extends FinalApprovalCandidate>(input: {
  timing: string | null | undefined;
  dates?: readonly string[] | null | undefined;
  today: string;
  lines: readonly T[];
  paymentDate?: string | null | undefined;
  lineIds?: readonly string[] | null | undefined;
}): FinalApprovalSelection<T> {
  if (input.paymentDate && input.lineIds?.length) throw new Error("Choose either a payment date or selected investors.");
  if (input.paymentDate) {
    const group = payoutDateGroups({
      timing: input.timing,
      dates: input.dates,
      today: input.today,
      approved: false,
      lines: input.lines,
    }).find((g) => g.date === input.paymentDate);
    const wanted = new Set(group?.lineIds ?? []);
    const chosen = input.lines.filter((l) => wanted.has(l.id));
    return {
      lines: chosen.filter((l) => l.bankReady && !l.approved),
      skipped: chosen.filter((l) => !l.bankReady),
      alreadyApproved: chosen.filter((l) => l.approved),
      missingIds: [],
    };
  }
  if (input.lineIds?.length) {
    const wanted = new Set(input.lineIds.map(String));
    const chosen = input.lines.filter((l) => wanted.has(l.id));
    const found = new Set(chosen.map((l) => l.id));
    return {
      lines: chosen.filter((l) => !l.approved && !l.paid),
      skipped: [],
      alreadyApproved: chosen.filter((l) => l.approved),
      missingIds: [...wanted].filter((id) => !found.has(id)),
    };
  }
  return {
    lines: input.lines.filter((l) => !l.approved),
    skipped: [],
    alreadyApproved: input.lines.filter((l) => l.approved),
    missingIds: [],
  };
}
