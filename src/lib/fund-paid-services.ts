/**
 * Which paid areas of a fund are open. Bank activity, statements, accounts and the general ledger are
 * never listed here: the books are always open to the fund's managers. Pure rules only.
 */
export type PaidArea = "taxes" | "financial_statements";
export const PAID_AREAS: readonly PaidArea[] = ["taxes", "financial_statements"];
export const PAID_AREA_LABEL: Record<PaidArea, string> = { taxes: "Taxes", financial_statements: "Financial statements" };

/** Money views that must never depend on a purchased service. */
export const ALWAYS_OPEN_BOOKS = ["accounting", "transactions", "statements", "banking", "ledger"] as const;

/** Service keys used on quotes, requests and invoice lines. */
export const PAID_AREA_SERVICE_KEYS: Record<PaidArea, readonly string[]> = {
  taxes: ["tax", "taxes", "tax_k1", "tax_1065", "tax_state", "tax_1042s"],
  financial_statements: ["financial_statements", "financial_reporting", "financial_review", "nav_reporting", "nav_accounting"],
};

/** Features a fund's active administration agreement can include. */
export const PAID_AREA_FEATURES: Record<PaidArea, readonly string[]> = {
  taxes: ["TAX_COORDINATION", "TAX_DOCUMENT_DELIVERY"],
  financial_statements: ["ANNUAL_FINANCIAL_PACKAGE", "QUARTERLY_NAV"],
};

export type PaidSource = "agreement" | "invoice" | "harmonious";
export type PaidAreaAccess = { open: boolean; source: PaidSource | null };
export type PaidAccess = Record<PaidArea, PaidAreaAccess>;

const norm = (key: string) => key.trim().toLowerCase();

export function areaForServiceKey(key: string | null | undefined): PaidArea | null {
  if (!key) return null;
  const k = norm(key);
  return PAID_AREAS.find((area) => PAID_AREA_SERVICE_KEYS[area].includes(k)) ?? null;
}

export type PaidFacts = {
  /** Features on the fund's active (not cancelled or expired) agreement. */
  featureKeys: readonly string[];
  /** Service keys contracted for this fund. */
  agreementServiceKeys: readonly string[];
  /** Service keys on paid invoices or paid report purchases for this fund. */
  paidServiceKeys: readonly string[];
  /** Harmonious decisions for this fund, any order. */
  overrides: readonly { area: string; is_open: boolean; created_at: string }[];
};

/** The newest Harmonious decision per area; an older "open" never outlives a later "close". */
export function currentOverrides(rows: PaidFacts["overrides"]): Partial<Record<PaidArea, boolean>> {
  const latest = new Map<string, { at: string; open: boolean }>();
  for (const r of rows) {
    const prev = latest.get(r.area);
    if (!prev || r.created_at > prev.at) latest.set(r.area, { at: r.created_at, open: r.is_open });
  }
  const out: Partial<Record<PaidArea, boolean>> = {};
  for (const area of PAID_AREAS) { const v = latest.get(area); if (v) out[area] = v.open; }
  return out;
}

/** Locked unless the agreement includes it, an invoice for it is paid, or Harmonious opened it. */
export function resolvePaidAccess(f: PaidFacts): PaidAccess {
  const overrides = currentOverrides(f.overrides);
  const one = (area: PaidArea): PaidAreaAccess => {
    const onAgreement = f.featureKeys.some((k) => PAID_AREA_FEATURES[area].includes(k)) || f.agreementServiceKeys.some((k) => areaForServiceKey(k) === area);
    if (onAgreement) return { open: true, source: "agreement" };
    if (f.paidServiceKeys.some((k) => areaForServiceKey(k) === area)) return { open: true, source: "invoice" };
    if (overrides[area]) return { open: true, source: "harmonious" };
    return { open: false, source: null };
  };
  return { taxes: one("taxes"), financial_statements: one("financial_statements") };
}

export const PAID_SOURCE_LABEL: Record<PaidSource, string> = {
  agreement: "On the fund's agreement",
  invoice: "Invoice paid",
  harmonious: "Opened by Harmonious",
};

export function lockedMessage(area: PaidArea): string {
  return `${PAID_AREA_LABEL[area]} is not part of this fund's services yet. It opens once the service is on the fund's agreement or its invoice is paid.`;
}

export function overrideReasonProblem(reason: string): string | null {
  return reason.trim().length < 5 ? "Add a short reason." : null;
}
