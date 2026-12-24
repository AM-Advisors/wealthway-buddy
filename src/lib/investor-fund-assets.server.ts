import { fundSharing, ownsCompletedInvestment, projectInvestorAsset, sharedFundDetails, type InvestorFundView } from "@/lib/investor-fund-assets";
async function db() { return (await import("@/integrations/supabase/client.server")).supabaseAdmin as any; }
const check = (result: any) => { if (result.error) throw new Error("Fund information could not be loaded. Please try again."); return result.data; };

/** Caller authorization precedes every privileged read. No writes on view. */
export async function investorFundAssets(uid: string, onboardingId: string, options: { q?: string; sort?: string; page?: number } = {}): Promise<InvestorFundView> {
  const { assertOnboardingAccess } = await import("@/lib/investor-onboarding.server");
  const { row } = await assertOnboardingAccess(uid, onboardingId);
  if (!ownsCompletedInvestment(row, uid)) throw new Error("This completed investment is not yours.");
  return readFundView(row.offering_id, options);
}
export async function fundSharingSettings(uid: string, fundId: string) {
  const { onboardingActor } = await import("@/lib/investor-onboarding.server");
  const actor = await onboardingActor(uid);
  if (!actor.isStaff && !actor.managedOfferingIds.includes(fundId)) throw new Error("You do not manage this fund.");
  const view = await readFundView(fundId);
  return { ...view, canEdit: actor.isStaff };
}
export async function saveFundSharing(uid: string, input: { fundId: string; visibility: "none" | "summary" | "detail"; columns: string[]; detailsVisible: boolean }) {
  const { saveFundReportingPolicy } = await import("@/lib/investor-reporting.server");
  await saveFundReportingPolicy(uid, { offeringId: input.fundId, portfolioVisibility: input.visibility, portfolioColumns: input.columns, fundDetailsVisible: input.detailsVisible });
  return { ok: true };
}
async function readFundView(fundId: string, options: { q?: string; sort?: string; page?: number } = {}): Promise<InvestorFundView> {
  const d = await db();
  const policy = check(await d.from("fund_reporting_policies").select("portfolio_visibility,portfolio_columns,fund_details_visible,contact").eq("offering_id", fundId).maybeSingle());
  const sharing = fundSharing(policy);
  const result: InvestorFundView = { sharing, assets: [], hasMore: false, details: null };
  if (sharing.detailsVisible) {
    const [off, setup] = await Promise.all([d.from("offerings").select("name,legal_entity_name,public_summary,summary,entity_type,offering_close_date").eq("id", fundId).maybeSingle(), d.from("fund_setups").select("display_name,structure,launched_at,final_close").eq("offering_id", fundId).maybeSingle()]);
    result.details = sharedFundDetails(check(off), check(setup), policy);
  }
  if (sharing.visibility === "none") return result;
  const page = Math.max(1, Math.min(10000, Math.floor(options.page ?? 1)));
  const order = options.sort === "type" && sharing.columns.includes("type") ? "asset_class" : options.sort === "date" && sharing.columns.includes("investment_date") ? "acquisition_date" : "asset_name";
  let query = d.from("portfolio_assets").select("id,offering_id,asset_name,asset_class,acquisition_date,currency").eq("offering_id", fundId).neq("status", "fully_realized").or(`acquisition_date.is.null,acquisition_date.lte.${new Date().toISOString().slice(0, 10)}`);
  const q = (options.q ?? "").replace(/[%_\\]/g, "").trim().slice(0, 100);
  if (q) query = query.ilike("asset_name", `%${q}%`);
  // Read one extra row, advancing by actual counts if the API returns a shorter page.
  const assets: any[] = [];
  while (assets.length < 26) {
    const batch = check(await query.order(order, { ascending: order !== "acquisition_date", nullsFirst: false }).order("id").range((page - 1) * 25 + assets.length, (page - 1) * 25 + 25)) ?? [];
    assets.push(...batch);
    if (!batch.length) break;
  }
  result.hasMore = assets.length > 25;
  const selected = assets.slice(0, 25);
  const asOf = new Date().toISOString().slice(0, 10);
  // Asset-specific allocations have no verified canonical source yet. Do not estimate from fund ownership.
  for (let offset = 0; offset < selected.length; offset += 3) {
    const projected = await Promise.all(selected.slice(offset, offset + 3).map(async (asset) => {
      const values = sharing.columns.includes("value") ? check(await d.from("portfolio_valuations").select("asset_id,offering_id,version,status,effective_date,valuation_date,effective_at,value_cents,currency,evidence_basis").eq("asset_id", asset.id).eq("offering_id", fundId).in("status", ["effective", "superseded"]).not("effective_at", "is", null).or("evidence_basis.is.null,evidence_basis.neq.synthetic_assumption").lte("effective_date", asOf).order("effective_date", { ascending: false }).order("version", { ascending: false }).limit(30)) ?? [] : [];
      return projectInvestorAsset(asset, values, sharing, asOf);
    }));
    result.assets.push(...projected.filter((r): r is NonNullable<typeof r> => r !== null));
  }
  return result;
}
