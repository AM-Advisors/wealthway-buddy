/**
 * One record, two screens: a statement line that is in Bank activity shows what Bank activity
 * holds now, and a line Bank activity already has is connected instead of being added again.
 * Pure rules only; reads and saves stay in fund-books.server.ts.
 */
import type { BankReceiptAllocation } from "./bank-receipt-allocations";
export type ActivityRecord = {
  bankTransactionId: string;
  category: string | null;
  onboardingId: string | null;
  assetId: string | null;
  assetLabel: string | null;
  vendor: string | null;
  countedOnboardingId: string | null;
  countedAllocations?: BankReceiptAllocation[];
  /** The labelled investment holds earlier imported money, so this deposit waits for review. */
  earlierImportedReceipt?: boolean;
};

export type LineActivity = ActivityRecord & {
  /** applied: this line created or is connected to the record. recorded: Bank activity already has it and Apply will connect it. */
  state: "applied" | "recorded";
  /** Applied lines only: what changed in Bank activity since the statement was applied. */
  changed: string[];
};

type LineFields = {
  id: string;
  applied_tx_id?: string | null;
  duplicate_of?: string | null;
  skip?: boolean | null;
  suggested_category?: string | null;
  confirmed_category?: string | null;
  matched_onboarding_id?: string | null;
  matched_asset_id?: string | null;
  matched_vendor?: string | null;
};

const text = (value: string | null | undefined) => value?.trim() || null;

/** Older imports copied the vendor into the asset label; that copy is not an asset. */
export function activityAssetLabel(record: Pick<ActivityRecord, "assetId" | "assetLabel" | "vendor">) {
  const label = text(record.assetLabel);
  return label && label !== text(record.vendor) ? label : null;
}

/** The investor Bank activity shows: the one the wire counts toward, else the one labelled. */
export const activityInvestorId = (record: Pick<ActivityRecord, "onboardingId" | "countedOnboardingId" | "countedAllocations">) => (record.countedAllocations?.length ?? 0) > 1 ? null : record.countedOnboardingId ?? record.onboardingId ?? null;

/**
 * Show a statement line with what Bank activity holds. An applied line takes Bank activity's
 * category, investor, asset and vendor. Transfers have no books entry, so a missing category
 * keeps the one applied. A line not yet applied is left as reviewed and only marked as recorded.
 */
export function withActivity<T extends LineFields>(line: T, applied: ActivityRecord | undefined, recorded: ActivityRecord | undefined): T & { activity: LineActivity | null } {
  if (line.applied_tx_id && applied) {
    const investor = activityInvestorId(applied);
    const changed: string[] = [];
    if (applied.category && applied.category !== (line.confirmed_category ?? null)) changed.push("category");
    if (investor !== (line.matched_onboarding_id ?? null)) changed.push("investor");
    if (applied.assetId !== (line.matched_asset_id ?? null)) changed.push("asset");
    if (text(applied.vendor) !== text(line.matched_vendor)) changed.push("vendor");
    return {
      ...line,
      confirmed_category: applied.category ?? line.confirmed_category ?? null,
      matched_onboarding_id: investor,
      matched_asset_id: applied.assetId,
      matched_vendor: text(applied.vendor),
      activity: { ...applied, state: "applied", changed },
    };
  }
  if (!line.applied_tx_id && recorded) return { ...line, activity: { ...recorded, state: "recorded", changed: [] } };
  return { ...line, activity: null };
}

/**
 * When a reviewed line is connected to a record Bank activity already has, Bank activity's own
 * answers stay. Only blanks are filled from the review, so nothing approved there is overwritten.
 */
export function blanksToFill(line: LineFields, record: ActivityRecord) {
  const hasAssignment = Boolean(record.assetId || activityAssetLabel(record) || text(record.vendor) || activityInvestorId(record));
  const chooseInvestor = line.matched_onboarding_id ?? null;
  const chooseAsset = chooseInvestor ? null : (line.matched_asset_id ?? null);
  return {
    category: record.category ? null : (line.confirmed_category ?? line.suggested_category ?? null),
    vendor: hasAssignment || chooseInvestor || chooseAsset ? null : text(line.matched_vendor),
    onboardingId: hasAssignment ? null : chooseInvestor,
    assetId: hasAssignment ? null : chooseAsset,
  };
}

/** Every name a line is assigned to, in one label. Bank activity can hold an investor, an asset and a vendor together. */
export function assignmentLabel(parts: { investor: string | null; asset: string | null; vendor: string | null }) {
  return [parts.investor, parts.asset, parts.vendor].filter(Boolean).join(" · ") || "None";
}

const CHANGE_WORDS: Record<string, string> = { category: "category", investor: "investor", asset: "asset", vendor: "vendor" };

/** Plain sentence under a line, or null when there is nothing to say. */
export function activityNote(activity: LineActivity | null | undefined): string | null {
  if (!activity) return null;
  if (activity.state === "recorded") return "Already in Bank activity. Applying this statement connects this line to that record instead of adding it again.";
  const words = activity.changed.map((key) => CHANGE_WORDS[key] ?? key);
  if (!words.length) return "Same as Bank activity.";
  const list = words.length > 1 ? `${words.slice(0, -1).join(", ")} and ${words[words.length - 1]}` : words[0];
  return `Updated from Bank activity: ${list}.`;
}
