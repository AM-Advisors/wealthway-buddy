import { fundSharing, projectInvestorAsset, sharedFundDetails, type InvestorFundView } from "@/lib/investor-fund-assets";
import { QA_FUND_ID } from "./fictional-data";
export const QA_INVESTOR_ASSETS_FNS = ["investorFundAssetsFn", "fundSharingSettingsFn", "saveFundSharingFn"] as const;
export const QA_ASSET_ONBOARDING = "aaaaaaaa-1111-4111-8111-111111111111";
export function createQaInvestorAssets() {
  return { mode: "shared" as "shared" | "empty" | "error", policy: { portfolio_visibility: "detail", portfolio_columns: ["asset", "type", "investment_date", "value", "allocated_value"], fund_details_visible: true, contact: { name: "Fund investor support", email: "support@fablewood.example" } } };
}
export type QaInvestorAssets = ReturnType<typeof createQaInvestorAssets>;
export function qaInvestorFundView(state: QaInvestorAssets, q = "", sort = "name"): InvestorFundView {
  const sharing = fundSharing(state.policy);
  const asOf = "2026-12-24";
  const source = [{ id: "fictional-maple", asset_name: "Maple Robotics", asset_class: "private_preferred", acquisition_date: "2026-02-15" }, { id: "fictional-cedar", asset_name: "Cedar Energy", asset_class: "spv_interest", acquisition_date: "2026-10-03" }, { id: "fictional-orion", asset_name: "Orion Health", asset_class: "private_common", acquisition_date: null }];
  const assets = source.filter((a) => a.asset_name.toLowerCase().includes(q.toLowerCase())).sort((a, b) => sort === "date" ? (b.acquisition_date ?? "").localeCompare(a.acquisition_date ?? "") : sort === "type" ? a.asset_class.localeCompare(b.asset_class) : a.asset_name.localeCompare(b.asset_name)).map((a) => {
    const asset = { ...a, offering_id: QA_FUND_ID };
    const values = a.id === "fictional-maple" ? [{ asset_id: a.id, offering_id: QA_FUND_ID, version: 2, status: "effective", effective_date: "2026-11-30", effective_at: "2026-12-01", value_cents: 125000000, currency: "USD" }, { asset_id: a.id, offering_id: QA_FUND_ID, version: 1, status: "superseded", effective_date: "2026-03-31", effective_at: "2026-04-01", value_cents: 100000000, currency: "USD" }] : a.id === "fictional-cedar" ? [{ asset_id: a.id, offering_id: QA_FUND_ID, version: 1, status: "effective", effective_date: "2026-05-31", effective_at: "2026-06-01", value_cents: 0, currency: "USD" }] : [];
    const allocation = a.id === "fictional-maple" ? { assetId: a.id, positionId: "fictional-position-a", classId: "class-a", status: "published", date: "2026-09-30", valueCents: 5000000, currency: "USD" } : undefined;
    return projectInvestorAsset(asset, values, sharing, asOf, allocation, { id: "fictional-position-a", classId: "class-a" });
  }).filter((r): r is NonNullable<typeof r> => r !== null);
  return { sharing, assets: state.mode === "empty" ? [] : assets, hasMore: false, details: sharedFundDetails({ name: "Fablewood Ventures I LP", legal_entity_name: "Fablewood Ventures I, LP", public_summary: "Long-term investments in robotics, energy and health.", internal_notes: "NEVER SHARED" }, { structure: "limited_partnership", launched_at: "2026-01-10", final_close: "2026-12-31" }, state.policy) };
}
export function handleQaInvestorAssets(fn: string, data: any, role: string, state: QaInvestorAssets) {
  if (fn === "investorFundAssetsFn") { if (state.mode === "error") throw new Error("Fictional read failure."); if (data.onboardingId !== QA_ASSET_ONBOARDING) throw new Error("Only the fictional investment is available."); return qaInvestorFundView(state, data.q, data.sort); }
  if (data.fundId !== QA_FUND_ID) throw new Error("Only the fictional fund is available.");
  if (fn === "fundSharingSettingsFn") return { ...qaInvestorFundView(state), canEdit: role === "staff" };
  if (fn === "saveFundSharingFn") { if (role !== "staff") throw new Error("View only."); state.policy = { ...state.policy, portfolio_visibility: data.visibility, portfolio_columns: data.columns, fund_details_visible: data.detailsVisible }; return { ok: true }; }
  throw new Error("This action is not modeled.");
}
