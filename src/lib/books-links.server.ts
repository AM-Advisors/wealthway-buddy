// Server-only: where each books entry came from (its bank line and statement) and what the line is related to.
// Call it only after the screen's own exact-fund authorization. Read-only; it grants nothing and changes nothing.
import { bookEntryLink, type BookEntryLink, type BookLinkTag } from "./books-links";

const PAGE = 1000;
const MAX_PAGES = 20;

async function everyRow(read: (from: number, to: number) => PromiseLike<{ data: unknown[] | null; error: unknown }>): Promise<any[]> {
  const rows: any[] = [];
  for (let page = 0; page < MAX_PAGES; page++) {
    const { data, error } = await read(page * PAGE, page * PAGE + PAGE - 1);
    if (error) throw new Error("Couldn't load where these entries came from. Try again.");
    rows.push(...(data ?? []));
    if ((data ?? []).length < PAGE) break;
  }
  return rows;
}

/** One link per bank line that has a books entry, keyed by the bank line. */
export async function bookEntryLinks(fundId: string, bankTransactionIds: readonly string[], knownInvestorNames?: ReadonlyMap<string, string>): Promise<Record<string, BookEntryLink>> {
  const wanted = new Set(bankTransactionIds.filter(Boolean));
  if (wanted.size === 0) return {};
  const { db } = await import("./fund-tabs.server");
  const d = await db();
  const [tags, lines, uploads] = await Promise.all([
    everyRow((from, to) => d.from("fund_transaction_tags").select("bank_transaction_id, onboarding_id, portfolio_asset_id, asset_label, vendor_name").eq("offering_id", fundId).order("bank_transaction_id").range(from, to)),
    everyRow((from, to) => d.from("bank_statement_lines").select("id, upload_id, applied_tx_id").eq("offering_id", fundId).not("applied_tx_id", "is", null).order("id").range(from, to)),
    everyRow((from, to) => d.from("bank_statement_uploads").select("id, file_name").eq("offering_id", fundId).order("id").range(from, to)),
  ]);
  const tagByTx = new Map<string, BookLinkTag>(tags.filter((tag) => wanted.has(String(tag.bank_transaction_id))).map((tag) => [String(tag.bank_transaction_id), tag as BookLinkTag]));
  const fileName = new Map<string, string | null>(uploads.map((upload) => [String(upload.id), (upload.file_name as string | null) ?? null]));
  const statementByTx = new Map<string, { id: string; fileName: string | null }>();
  for (const line of lines) {
    const tx = String(line.applied_tx_id);
    if (wanted.has(tx) && !statementByTx.has(tx) && fileName.has(String(line.upload_id))) statementByTx.set(tx, { id: String(line.upload_id), fileName: fileName.get(String(line.upload_id)) ?? null });
  }
  const investorIds = [...new Set([...tagByTx.values()].map((tag) => tag.onboarding_id).filter(Boolean).map(String))];
  const missing = investorIds.filter((id) => !knownInvestorNames?.has(id));
  const looked = missing.length ? await (await import("./profile-name.server")).onboardingPartyNames(missing) : new Map<string, string>();
  const investorName = (id: string) => knownInvestorNames?.get(id) ?? looked.get(id) ?? null;
  const out: Record<string, BookEntryLink> = {};
  for (const id of wanted) out[id] = bookEntryLink(id, tagByTx.get(id), statementByTx.get(id), investorName);
  return out;
}
