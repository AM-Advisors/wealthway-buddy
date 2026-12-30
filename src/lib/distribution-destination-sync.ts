/**
 * A distribution line can be recorded before the investor has saved their bank details.
 * When the distribution is opened, an open line picks up the investor's confirmed
 * instruction on its own, so one investor shows the same destination on every screen.
 * Nothing is approved or paid here: the line only stops pointing at nothing.
 */
import { payoutLineBelongs } from "@/lib/payout-details-confirm";

/** A distribution in one of these states is frozen: its lines keep the destination they were approved with. */
export const LOCKED_DISTRIBUTION_STATUSES = ["approved", "executing", "completed", "superseded", "cancelled"];

/** A line whose money has already gone out keeps the destination that payment was made to. */
export const PAID_PAYMENT_STATES = ["submitted", "confirmed"];

export type SyncLine = {
  id: string;
  batch_id: string;
  offering_id: string;
  investor_user_id?: string | null;
  investment_profile_id?: string | null;
  payment_instruction_id?: string | null;
  payment_state?: string | null;
};

export type SyncInstruction = {
  id: string;
  version: number | string;
  method: string;
  status: string;
  verification_status: string;
  revoked_at?: string | null;
  superseded_at?: string | null;
  offering_id?: string | null;
  investor_user_id?: string | null;
  investment_profile_id?: string | null;
};

export type DestinationSyncBinding = {
  lineId: string;
  batchId: string;
  offeringId: string;
  instructionId: string;
  instructionVersion: number;
  method: string;
};

/** Only a confirmed instruction that is still the investor's current one may be attached. */
export function isConfirmedInstruction(row: SyncInstruction): boolean {
  return String(row.status) === "approved"
    && String(row.verification_status) === "verified"
    && !row.revoked_at
    && !row.superseded_at;
}

/**
 * Which open lines pick up which confirmed instruction.
 * A line that already has a destination is never changed, a paid line is never changed,
 * and a frozen distribution is never changed.
 */
export function destinationSyncPlan(
  lines: SyncLine[],
  instructions: SyncInstruction[],
  batchStatusById: Map<string, string>,
): DestinationSyncBinding[] {
  const confirmed = instructions.filter(isConfirmedInstruction);
  if (!confirmed.length) return [];
  const bindings: DestinationSyncBinding[] = [];
  for (const line of lines) {
    if (line.payment_instruction_id) continue;
    if (PAID_PAYMENT_STATES.includes(String(line.payment_state ?? ""))) continue;
    const status = batchStatusById.get(String(line.batch_id));
    if (!status || LOCKED_DISTRIBUTION_STATUSES.includes(status)) continue;
    const investment = {
      investorUserId: line.investor_user_id ? String(line.investor_user_id) : null,
      profileId: line.investment_profile_id ? String(line.investment_profile_id) : null,
    };
    if (!investment.investorUserId && !investment.profileId) continue;
    const candidates = confirmed.filter((i) => {
      // Details saved for another fund never move here; fund-less details count for every fund the investor is in.
      if (i.offering_id && String(i.offering_id) !== String(line.offering_id)) return false;
      return payoutLineBelongs(
        {
          investor_user_id: i.investor_user_id ?? null,
          investment_profile_id: i.investment_profile_id ?? null,
        },
        investment,
      );
    });
    if (!candidates.length) continue;
    const best = candidates.reduce((a, b) => (Number(b.version) > Number(a.version) ? b : a));
    bindings.push({
      lineId: String(line.id),
      batchId: String(line.batch_id),
      offeringId: String(line.offering_id),
      instructionId: String(best.id),
      instructionVersion: Number(best.version),
      method: String(best.method),
    });
  }
  return bindings;
}
