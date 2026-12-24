import { describe, expect, it } from "vitest";
import { activityAssetLabel, activityNote, assignmentLabel, blanksToFill, withActivity, type ActivityRecord } from "./statement-activity-link";
import { lineNeedsAttention, lineReviewLabel } from "./statement-list-model";

const record = (patch: Partial<ActivityRecord> = {}): ActivityRecord => ({ bankTransactionId: "tx1", category: null, onboardingId: null, assetId: null, assetLabel: null, vendor: null, countedOnboardingId: null, ...patch });
const line = (patch: Record<string, unknown> = {}) => ({ id: "l1", line_no: 1, posted_on: "2026-03-02", description: "Wire in", amount_cents: 7_500_000, direction: "in", applied_tx_id: null as string | null, duplicate_of: null, skip: false, suggested_category: null as string | null, confirmed_category: null as string | null, matched_onboarding_id: null as string | null, matched_asset_id: null as string | null, matched_vendor: null as string | null, ...patch });

describe("statement lines and Bank activity show one record", () => {
  it("an applied line takes the category, investor and vendor approved in Bank activity", () => {
    const shown = withActivity(line({ applied_tx_id: "tx1", confirmed_category: "Transfer (not income)" }), record({ category: "Investment purchase", onboardingId: "ob1", vendor: "Salesforce" }), undefined);
    expect(shown.confirmed_category).toBe("Investment purchase");
    expect(shown.matched_onboarding_id).toBe("ob1");
    expect(shown.matched_vendor).toBe("Salesforce");
    expect(shown.activity?.changed).toEqual(["category", "investor", "vendor"]);
    expect(activityNote(shown.activity)).toBe("Updated from Bank activity: category, investor and vendor.");
  });

  it("shows the investor the wire counts toward, even when the label differs", () => {
    const shown = withActivity(line({ applied_tx_id: "tx1", matched_onboarding_id: "old" }), record({ onboardingId: "label", countedOnboardingId: "counted" }), undefined);
    expect(shown.matched_onboarding_id).toBe("counted");
  });
  it("does not attribute a split wire to only one investor", () => {
    const shown = withActivity(line({ applied_tx_id: "tx1", matched_onboarding_id: "jill" }), record({ onboardingId: "jill", countedAllocations: [{ onboardingId: "jason", amountCents: 1_000_000 }, { onboardingId: "jill", amountCents: 5_000_000 }, { onboardingId: "kyle", amountCents: 1_000_000 }] }), undefined);
    expect(shown.matched_onboarding_id).toBeNull();
    expect(shown.activity?.countedAllocations).toHaveLength(3);
  });

  it("keeps the applied category when Bank activity has no books entry, as for transfers", () => {
    const shown = withActivity(line({ applied_tx_id: "tx1", confirmed_category: "Transfer (not income)" }), record(), undefined);
    expect(shown.confirmed_category).toBe("Transfer (not income)");
    expect(shown.activity?.changed).toEqual([]);
    expect(activityNote(shown.activity)).toBe("Same as Bank activity.");
  });

  it("a line Bank activity already has is marked recorded and needs no review", () => {
    const shown = withActivity(line(), undefined, record({ category: "Bank fee" }));
    expect(shown.activity?.state).toBe("recorded");
    expect(shown.confirmed_category).toBeNull();
    expect(lineNeedsAttention(shown)).toBe(false);
    expect(lineReviewLabel(shown)).toBe("Already in Bank activity");
  });

  it("a line in neither place still needs review", () => {
    const shown = withActivity(line(), undefined, undefined);
    expect(shown.activity).toBeNull();
    expect(lineNeedsAttention(shown)).toBe(true);
  });

  it("connecting fills only what Bank activity left blank", () => {
    const reviewed = line({ confirmed_category: "Legal fee", matched_vendor: "Law firm", matched_onboarding_id: "ob2" });
    expect(blanksToFill(reviewed, record())).toEqual({ category: "Legal fee", vendor: null, onboardingId: "ob2", assetId: null });
    expect(blanksToFill(reviewed, record({ category: "Other expense", vendor: "Chase", countedOnboardingId: "ob9" }))).toEqual({ category: null, vendor: null, onboardingId: null, assetId: null });
  });

  it("does not treat a vendor copied into the asset label as an asset", () => {
    expect(activityAssetLabel(record({ assetLabel: "Chase", vendor: "Chase" }))).toBeNull();
    expect(activityAssetLabel(record({ assetLabel: "Rumpl", vendor: "Chase" }))).toBe("Rumpl");
    expect(assignmentLabel({ investor: "Clinton Cockerell", asset: null, vendor: "Chase" })).toBe("Clinton Cockerell · Chase");
    expect(assignmentLabel({ investor: null, asset: null, vendor: null })).toBe("None");
  });
});

describe("fictional statement and Bank activity stay connected", () => {
  it("a category approved in Bank activity shows on the applied statement line, and applying connects a line Bank activity already has", async () => {
    const { createQaStatements, qaApplyStatement, qaStatementDetail } = await import("./qa-sandbox/statements-fixture");
    const { createQaBankActivity, handleQaBankActivityCall } = await import("./qa-sandbox/bank-activity-fixture");
    const statements = createQaStatements();
    const bank = createQaBankActivity();
    handleQaBankActivityCall("categorizeTransactionFn", { bankTransactionId: "qa-bank-6", category: "Refund" }, "staff", bank);
    const january = qaStatementDetail(statements, "qa-applied", bank);
    expect(january.lines[0]?.confirmed_category).toBe("Refund");
    expect(january.lines[0]?.activity?.changed).toEqual(["category"]);

    const before = bank.transactions.length;
    expect(qaStatementDetail(statements, "qa-march", bank).lines.find((item) => item.id === "qa-line-e")?.activity?.state).toBe("recorded");
    expect(qaApplyStatement(statements, "qa-march", bank)).toMatchObject({ applied: 2, connected: 1 });
    expect(bank.transactions.length).toBe(before);
    const fee = bank.transactions.find((item) => item.id === "qa-bank-4");
    expect(fee?.books?.category).toBe("Wire transfer fee");
    expect(fee?.tag?.vendor_name).toBe("Fictional bank");
    expect(qaStatementDetail(statements, "qa-march", bank).lines.find((item) => item.id === "qa-line-e")?.activity).toMatchObject({ state: "applied", changed: [] });
  });
});
