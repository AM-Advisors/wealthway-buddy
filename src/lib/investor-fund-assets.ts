import { z } from "zod";
import { PORTFOLIO_COLUMNS } from "@/lib/investor-reporting-model";

export const INVESTOR_ASSET_FIELDS = [...PORTFOLIO_COLUMNS, "allocated_value"] as const;
export const fundSharingInput = z.object({ fundId: z.string().uuid(), visibility: z.enum(["none", "summary", "detail"]), columns: z.array(z.enum(INVESTOR_ASSET_FIELDS)), detailsVisible: z.boolean() });
export type FundSharing = { visibility: "none" | "summary" | "detail"; columns: string[]; detailsVisible: boolean };
export function fundSharing(row: any): FundSharing {
  return { visibility: ["summary", "detail"].includes(row?.portfolio_visibility) ? row.portfolio_visibility : "none", columns: Array.isArray(row?.portfolio_columns) ? row.portfolio_columns.filter((s: string) => (INVESTOR_ASSET_FIELDS as readonly string[]).includes(s)) : [], detailsVisible: row?.fund_details_visible === true };
}
export function sharingCeiling(policy: string, requested: string): "none" | "summary" | "detail" {
  const levels = ["none", "summary", "detail"] as const;
  const ceiling = Math.max(0, levels.indexOf(policy as typeof levels[number]));
  const desired = requested === "policy" ? ceiling : Math.max(0, levels.indexOf(requested as typeof levels[number]));
  return levels[Math.min(ceiling, desired)] ?? "none";
}
export type SharedMark = { valueCents: number; date: string; currency: string; stale: boolean };
export type InvestorAssetRow = { key: string; name: string; type?: string | null; investmentDate?: string | null; fundValue?: SharedMark | null; allocatedValue?: SharedMark | null; history?: SharedMark[] };
export type InvestorFundView = { sharing: FundSharing; assets: InvestorAssetRow[]; hasMore: boolean; details: Record<string, string> | null };
export function ownsCompletedInvestment(row: any, userId: string): boolean {
  return row?.investor_user_id === userId && row?.stage === "closed" && !row.removed_at && !row.merged_into_onboarding_id;
}
export function shareableMark(v: any, asOf: string): boolean {
  return ["effective", "superseded"].includes(v.status) && v.evidence_basis !== "synthetic_assumption" && !!v.effective_at && String(v.effective_at).slice(0, 10) <= asOf && !!(v.effective_date ?? v.valuation_date) && String(v.effective_date ?? v.valuation_date) <= asOf && v.value_cents != null && Number.isFinite(Number(v.value_cents));
}
function mark(v: any, asOf: string): SharedMark {
  const date = String(v.effective_date ?? v.valuation_date);
  return { valueCents: Number(v.value_cents), date, currency: String(v.currency), stale: Date.parse(asOf) - Date.parse(date) > 120 * 86400000 };
}
/** No allocation inference. Only independently released exact-position/class records can be projected. */
export function projectInvestorAsset(asset: any, valuations: any[], sharing: FundSharing, asOf: string, allocation?: { assetId: string; positionId: string; classId: string | null; status: string; valueCents: number; date: string; currency: string }, position?: { id: string; classId: string | null }): InvestorAssetRow | null {
  if (sharing.visibility === "none") return null;
  const row: InvestorAssetRow = { key: String(asset.id), name: String(asset.asset_name) };
  if (sharing.columns.includes("type")) row.type = asset.asset_class ?? null;
  if (sharing.columns.includes("investment_date")) row.investmentDate = asset.acquisition_date ?? null;
  if (sharing.columns.includes("value")) {
    const versions = valuations.filter((v) => v.asset_id === asset.id && v.offering_id === asset.offering_id && shareableMark(v, asOf) && typeof v.currency === "string").sort((a, b) => String(b.effective_date ?? b.valuation_date).localeCompare(String(a.effective_date ?? a.valuation_date)) || Number(b.version) - Number(a.version));
    // A later version on the same effective date supersedes the earlier mark.
    const seen = new Set<string>();
    row.history = versions.filter((v) => { const date = String(v.effective_date ?? v.valuation_date); if (seen.has(date)) return false; seen.add(date); return true; }).slice(0, 6).map((v) => mark(v, asOf));
    row.fundValue = row.history[0] ?? null;
  }
  if (sharing.visibility === "detail" && sharing.columns.includes("allocated_value")) {
    const valid = allocation && position && allocation.assetId === asset.id && allocation.positionId === position.id && allocation.classId === position.classId && allocation.status === "published" && allocation.date <= asOf && Number.isFinite(allocation.valueCents);
    row.allocatedValue = valid ? mark({ value_cents: allocation.valueCents, valuation_date: allocation.date, currency: allocation.currency }, asOf) : null;
  }
  return row;
}
export function sharedFundDetails(offering: any, setup: any, policy: any): Record<string, string> | null {
  if (policy?.fund_details_visible !== true) return null;
  const fields = { "Fund name": setup?.display_name ?? offering?.name, "Legal name": offering?.legal_entity_name, "About the fund": offering?.public_summary ?? offering?.summary, "Structure": setup?.structure ?? offering?.entity_type, "Launch date": setup?.launched_at?.slice(0, 10), "Close date": setup?.final_close ?? offering?.offering_close_date, "Investor contact": policy?.contact?.name, "Contact email": policy?.contact?.email, "Contact phone": policy?.contact?.phone };
  return Object.fromEntries(Object.entries(fields).filter((entry): entry is [string, string] => typeof entry[1] === "string" && entry[1].trim().length > 0));
}
