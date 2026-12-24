// Fictional data for checking paid Taxes and Financial statements access. Nothing is read or saved anywhere.
import { PAID_AREAS, overrideReasonProblem, resolvePaidAccess, type PaidArea } from "@/lib/fund-paid-services";

const block = (message: string) => { const error = new Error(message); error.name = "QaBlockedError"; return error; };
export const QA_PAID_SERVICE_FNS = ["fundServiceAccessFn", "setFundServiceAccessFn", "fundAccountFn"] as const;

export function createQaPaidServices() {
  return {
    viewer: "manager" as "manager" | "staff",
    overrides: [] as { area: PaidArea; is_open: boolean; reason: string; created_at: string }[],
    clock: 0,
  };
}
export type QaPaidServices = ReturnType<typeof createQaPaidServices>;

export function handleQaPaidServicesCall(fnName: string, data: any, fundId: string, state: QaPaidServices): unknown {
  if (data?.fundId !== fundId) throw block("Only the fictional fund is available.");
  const staff = state.viewer === "staff";
  const access = resolvePaidAccess({ featureKeys: [], agreementServiceKeys: [], paidServiceKeys: [], overrides: state.overrides });
  if (fnName === "fundServiceAccessFn") {
    return {
      staff,
      areas: Object.fromEntries(PAID_AREAS.map((a) => [a, { open: access[a].open, source: staff ? access[a].source : null }])),
      history: staff ? [...state.overrides].reverse().map((o) => ({ area: o.area, open: o.is_open, reason: o.reason, at: o.created_at, by: "Fictional Harmonious reviewer" })) : [],
    };
  }
  if (fnName === "setFundServiceAccessFn") {
    if (!staff) throw new Error("Only Harmonious can open a service for a fund.");
    const problem = overrideReasonProblem(String(data.reason ?? ""));
    if (problem) throw new Error(problem);
    state.clock += 1;
    state.overrides.push({ area: data.area, is_open: Boolean(data.open), reason: String(data.reason).trim(), created_at: new Date(Date.UTC(2026, 0, 1, 0, state.clock)).toISOString() });
    return { ok: true };
  }
  // fundAccountFn: a locked fund gets nothing back, not even counts.
  if (!staff && !access.financial_statements.open) return { statements: [], reviews: [], nav: [], locked: true };
  return {
    statements: [{ id: "qa-fs-1", period_type: "annual", period_start: "2025-01-01", period_end: "2025-12-31", status: "approved" }],
    reviews: [],
    nav: [{ id: "qa-nav-1", as_of_date: "2025-12-31", period_label: "Q4 2025", status: "approved", net_asset_value_cents: 123456700, cash_cents: 23456700, investments_fair_value_cents: 100000000, receivables_cents: 0, other_assets_cents: 0, total_liabilities_cents: 0, nav_per_unit_cents: null }],
    locked: false,
  };
}
