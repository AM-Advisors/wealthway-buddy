// One fund's names for every money screen: vendors, fund managers and assets. Pure; names only.
// Bank activity, Statement review and Overview & books all read this, so a name added in one shows in the others.
const FEE_CATEGORY = "Management fee";
const clean = (value: string | null | undefined) => String(value ?? "").replace(/\s+/g, " ").trim();

/** One spelling per name: the first one recorded wins, whatever the capitals or spacing. */
export function uniqueNames(values: readonly (string | null | undefined)[], sort = true): string[] {
  const names = new Map<string, string>();
  for (const value of values) {
    const name = clean(value);
    if (name && !names.has(name.toLowerCase())) names.set(name.toLowerCase(), name);
  }
  const out = [...names.values()];
  return sort ? out.sort((a, b) => a.localeCompare(b)) : out;
}

/** Names someone entered on a Management fee line. Fee labels only: never access, never a payment. */
export function enteredFeeManagers(lines: readonly { category?: string | null | undefined; vendor?: string | null | undefined }[]): string[] {
  return uniqueNames(lines.filter((line) => line.category === FEE_CATEGORY).map((line) => line.vendor), false);
}

export type MoneyNameAsset = { id: string; name: string };
export type MoneyNameInvestor = { id: string; name: string; contactName?: string };

/** Related to identifies the investing party, not the contact representing it. */
export function moneyInvestorChoices(rows: readonly { id: string; name: string; profileName?: string | null; profileDisplayLabel?: string | null }[]): MoneyNameInvestor[] {
  return rows.map((row) => {
    const name = clean(row.profileName) || clean(row.profileDisplayLabel) || clean(row.name) || "Investor";
    const contact = clean(row.name);
    return { id: row.id, name, ...(contact && contact !== name ? { contactName: contact } : {}) };
  });
}
type AssetRow = { id: string; issuer_name?: string | null | undefined; asset_name?: string | null | undefined };

/** The same asset name on every money screen; the issuer is added only when two assets share a name. */
export function assetChoices(rows: readonly AssetRow[]): MoneyNameAsset[] {
  const base = (row: AssetRow) => clean(row.asset_name) || clean(row.issuer_name) || "Investment";
  const counts = new Map<string, number>();
  for (const row of rows) counts.set(base(row).toLowerCase(), (counts.get(base(row).toLowerCase()) ?? 0) + 1);
  return rows.map((row) => {
    const name = base(row);
    const issuer = clean(row.issuer_name);
    return { id: row.id, name: (counts.get(name.toLowerCase()) ?? 0) > 1 && issuer && issuer !== name ? `${issuer} · ${name}` : name };
  }).sort((a, b) => a.name.localeCompare(b.name));
}

export type FundMoneyNames = { managerName: string | null; managers: string[]; vendors: string[] };

export function fundMoneyNamesModel(input: {
  documentManager: string | null | undefined;
  recordedManagers: readonly string[];
  feeLines: readonly { category?: string | null | undefined; vendor?: string | null | undefined }[];
  vendorSources: readonly (string | null | undefined)[];
}): FundMoneyNames {
  return {
    managerName: clean(input.documentManager) || null,
    managers: uniqueNames([...input.recordedManagers, ...enteredFeeManagers(input.feeLines)], false),
    vendors: uniqueNames(input.vendorSources),
  };
}

/** The saved spelling of a typed name, checked against every name the fund already uses. */
export function resolveMoneyName(input: string | null | undefined, names: Pick<FundMoneyNames, "managers" | "vendors">): string | null {
  const name = clean(input).slice(0, 120);
  if (!name) return null;
  return [...names.vendors, ...names.managers].find((known) => known.toLowerCase() === name.toLowerCase()) ?? name;
}

/** Who a Management fee line is labelled with: the name chosen on the line when it is one of the fund's fee names, else the recorded manager. */
export function feeLabelName(vendor: string | null | undefined, managers: readonly string[], documentManager: string | null | undefined): string | null {
  const chosen = clean(vendor);
  const match = chosen ? managers.find((name) => name.toLowerCase() === chosen.toLowerCase()) : undefined;
  return match ?? (clean(documentManager) || null);
}
