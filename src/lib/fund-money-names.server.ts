// Server-only: the one reader of a fund's vendor, fund manager and asset names for the money screens.
// Call it only after the screen's own exact-fund authorization. Names only; it grants nothing and changes nothing.
import { assetChoices, fundMoneyNamesModel, uniqueNames } from "./fund-money-names";

const PAGE = 1000;
const MAX_PAGES = 20;

async function everyRow(read: (from: number, to: number) => PromiseLike<{ data: unknown[] | null; error: unknown }>): Promise<any[]> {
  const rows: any[] = [];
  for (let page = 0; page < MAX_PAGES; page++) {
    const { data, error } = await read(page * PAGE, page * PAGE + PAGE - 1);
    if (error) throw new Error("Couldn't load this fund's saved names. Try again.");
    rows.push(...(data ?? []));
    if ((data ?? []).length < PAGE) break;
  }
  return rows;
}

export async function fundMoneyNames(fundId: string) {
  const { db, fundFeeManagers } = await import("./fund-tabs.server");
  const d = await db();
  const [recorded, tags, statementLines, bills, feeEntries, assets, proposed] = await Promise.all([
    fundFeeManagers(fundId),
    everyRow((from, to) => d.from("fund_transaction_tags").select("bank_transaction_id, vendor_name").eq("offering_id", fundId).not("vendor_name", "is", null).order("bank_transaction_id").range(from, to)),
    everyRow((from, to) => d.from("bank_statement_lines").select("id, matched_vendor, confirmed_category, suggested_category").eq("offering_id", fundId).not("matched_vendor", "is", null).order("id").range(from, to)),
    everyRow((from, to) => d.from("fund_expense_records").select("id, vendor").eq("offering_id", fundId).order("id").range(from, to)),
    everyRow((from, to) => d.from("fund_ledger_entries").select("id, bank_transaction_id").eq("offering_id", fundId).eq("category", "Management fee").is("voided_at", null).not("bank_transaction_id", "is", null).order("id").range(from, to)),
    everyRow((from, to) => d.from("portfolio_assets").select("id, issuer_name, asset_name").eq("offering_id", fundId).order("id").range(from, to)),
    everyRow((from, to) => d.from("fund_proposed_assets").select("id, asset_name").eq("offering_id", fundId).order("id").range(from, to)),
  ]);
  const feeTx = new Set(feeEntries.map((entry) => String(entry.bank_transaction_id)));
  const vendorByTx = new Map<string, string>(tags.map((tag) => [String(tag.bank_transaction_id), String(tag.vendor_name ?? "")]));
  const names = fundMoneyNamesModel({
    documentManager: recorded.managerName,
    recordedManagers: recorded.managers,
    feeLines: [
      ...tags.filter((tag) => feeTx.has(String(tag.bank_transaction_id))).map((tag) => ({ category: "Management fee", vendor: String(tag.vendor_name ?? "") })),
      ...statementLines.map((line) => ({ category: (line.confirmed_category ?? line.suggested_category) as string | null, vendor: String(line.matched_vendor ?? "") })),
    ],
    vendorSources: [...tags.map((tag) => tag.vendor_name as string), ...statementLines.map((line) => line.matched_vendor as string), ...bills.map((bill) => bill.vendor as string)],
  });
  return {
    ...names,
    /** Recorded assets, with the id a statement line saves. */
    assets: assetChoices(assets.map((asset) => ({ id: String(asset.id), issuer_name: asset.issuer_name as string | null, asset_name: asset.asset_name as string | null }))),
    /** Recorded and proposed asset names, as Bank activity saves them. */
    assetNames: uniqueNames([...assets, ...proposed].map((asset) => asset.asset_name as string | null)),
    vendorByTx,
  };
}
