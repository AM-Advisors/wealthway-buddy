// Server-only: add a fund asset from its agreement, and show how each asset connects to the rest of the fund.
// Reading suggests answers and stores nothing. Saving writes the asset and files the agreement on it.
// Nothing here records a value, posts to the books, moves money or shares a file with investors.
import { assetBankTotals, assetIdForLabel, intakeAsset, possibleDuplicates, type IntakeDocumentKind, type IntakeValues, type KnownAsset } from "@/lib/asset-intake";
import { assetDocumentReadability } from "@/lib/asset-document-reader";
import { MAX_ASSET_DOCUMENT_BYTES, assetDocumentTitle } from "@/lib/asset-documents";
import { DOCUMENT_KINDS, validateUpload } from "@/lib/upload-validation";

type FileInput = { fileName: string; base64: string; kind: IntakeDocumentKind };
const decode = (base64: string) => Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));

async function knownAssets(d: any, fundId: string): Promise<KnownAsset[]> {
  const { data, error } = await d.from("portfolio_assets").select("id, asset_name, issuer_name").eq("offering_id", fundId);
  if (error) throw new Error("The fund's assets couldn't be read. Please try again.");
  return ((data ?? []) as any[]).map((a) => ({ id: String(a.id), assetName: String(a.asset_name), issuerName: (a.issuer_name as string | null) ?? null }));
}

/** Read one agreement and suggest the asset's details. Same people who may add an asset; nothing is stored. */
export async function readAssetAgreement(uid: string, input: { fundId: string; fileName: string; base64: string }) {
  const { requireWrite } = await import("@/lib/asset-documents.server");
  const { d } = await requireWrite(uid, input.fundId);
  const bytes = decode(input.base64);
  const { contentType } = validateUpload(bytes, input.fileName, { allowed: DOCUMENT_KINDS, maxBytes: MAX_ASSET_DOCUMENT_BYTES, label: "Document" });
  const readable = assetDocumentReadability({ contentType, fileName: input.fileName, sizeBytes: bytes.length });
  if (!readable.ok) return { read: false as const, reason: readable.reason, duplicates: [] as KnownAsset[] };
  const { data: fund } = await d.from("offerings").select("name, legal_entity_name").eq("id", input.fundId).maybeSingle();
  const { readAssetIntakeWithAi } = await import("@/lib/asset-document-ai.server");
  const reading = await readAssetIntakeWithAi({ bytes, contentType: readable.contentType, fileName: input.fileName, fundName: String((fund as any)?.legal_entity_name || (fund as any)?.name || "the fund") });
  const duplicates = possibleDuplicates({ assetName: reading.values.assetName ?? "", issuerName: reading.values.issuerName ?? "" }, await knownAssets(d, input.fundId));
  return { read: true as const, reading, duplicates };
}

/**
 * Save a new asset with its agreement, or file the agreement on an existing asset.
 * Every file is checked and uploaded before the asset is written, so a bad file never leaves an asset without its paper.
 */
export async function saveAssetWithAgreement(uid: string, input: {
  fundId: string;
  existingAssetId: string | null;
  form: IntakeValues;
  note: string | null;
  files: FileInput[];
  plannedId: string | null;
  proposedId: string | null;
}) {
  const docs = await import("@/lib/asset-documents.server");
  const { d, access } = await docs.requireWrite(uid, input.fundId);

  let proposed: any = null;
  if (input.proposedId) {
    const { data } = await d.from("fund_proposed_assets").select("id, portfolio_asset_id, purchase_agreement_path, purchase_agreement_name").eq("id", input.proposedId).eq("offering_id", input.fundId).maybeSingle();
    if (!data) throw new Error("That proposed asset isn't in this fund.");
    if (data.portfolio_asset_id) throw new Error("That proposed asset is already in the fund's assets.");
    proposed = data;
  }
  let planned: any = null;
  if (input.plannedId) {
    const { data } = await d.from("fund_target_assets").select("id, portfolio_asset_id, fund_setups!inner(offering_id)").eq("id", input.plannedId).eq("fund_setups.offering_id", input.fundId).maybeSingle();
    if (!data) throw new Error("That planned asset isn't in this fund.");
    if (data.portfolio_asset_id) throw new Error("That planned asset is already in the fund's assets.");
    planned = data;
  }

  // 1. Check every file before anything is written.
  const files = input.files.map((f) => {
    const bytes = decode(f.base64);
    const { contentType } = validateUpload(bytes, f.fileName, { allowed: DOCUMENT_KINDS, maxBytes: MAX_ASSET_DOCUMENT_BYTES, label: "Document" });
    return { ...f, bytes, contentType, title: f.kind === "other" ? assetDocumentTitle("other", f.fileName.replace(/\.[^.]+$/, "")) : assetDocumentTitle(f.kind, null) };
  });
  // The purchase agreement already given on the Close Request comes across unless a new one was added here.
  if (proposed?.purchase_agreement_path && !files.some((f) => f.kind === "purchase_agreement")) {
    const got = await d.storage.from("manager-uploads").download(String(proposed.purchase_agreement_path));
    if (got.error || !got.data) throw new Error("The purchase agreement on the Close Request couldn't be opened. Add the agreement here instead.");
    const bytes = new Uint8Array(await got.data.arrayBuffer());
    const fileName = String(proposed.purchase_agreement_name || "Purchase agreement.pdf");
    const { contentType } = validateUpload(bytes, fileName, { allowed: DOCUMENT_KINDS, maxBytes: MAX_ASSET_DOCUMENT_BYTES, label: "Document" });
    files.push({ fileName, base64: "", kind: "purchase_agreement", bytes, contentType, title: assetDocumentTitle("purchase_agreement", null) });
  }

  let asset: any = null;
  let checked: ReturnType<typeof intakeAsset> | null = null;
  if (input.existingAssetId) {
    const { data } = await d.from("portfolio_assets").select("id, asset_name").eq("id", input.existingAssetId).eq("offering_id", input.fundId).maybeSingle();
    if (!data) throw new Error("That asset isn't in this fund.");
    if (!files.length) throw new Error("Add the agreement to file on this asset.");
    asset = data;
  } else {
    checked = intakeAsset(input.form);
    if (!checked.ok) throw new Error(`Still needed: ${checked.missing.join(", ")}.`);
  }

  // 2. Upload the files. These can still be removed if a later step fails.
  const uploaded: { path: string; file: (typeof files)[number] }[] = [];
  const removeUploads = async () => { if (uploaded.length) await d.storage.from(docs.ASSET_BUCKET).remove(uploaded.map((u) => u.path)); };
  const folder = input.existingAssetId ?? `new-${crypto.randomUUID()}`;
  for (const file of files) {
    const path = `assets/${input.fundId}/${folder}/${crypto.randomUUID()}-${file.fileName.replace(/[^a-zA-Z0-9._-]+/g, "_").slice(-120)}`;
    const up = await d.storage.from(docs.ASSET_BUCKET).upload(path, file.bytes, { contentType: file.contentType, upsert: false });
    if (up.error) { await removeUploads(); throw new Error(`${file.fileName} couldn't be uploaded, so nothing was saved. Please try again.`); }
    uploaded.push({ path, file });
  }

  // 3. Write the asset.
  let created = false;
  if (!asset && checked?.ok) {
    const { bookFor } = await import("@/lib/fund-books.server");
    const a = checked.asset;
    try {
      const book = await bookFor(uid, input.fundId);
      const { data, error } = await d.from("portfolio_assets").insert({
        book_id: book, offering_id: input.fundId, issuer_name: a.issuerName, asset_name: a.assetName, asset_class: a.assetClass, instrument: a.instrument,
        acquisition_date: a.acquisitionDate, cost_basis_cents: a.costCents, quantity: a.quantity, ownership_pct: a.ownershipPct, note: input.note?.trim() || null, created_by: uid,
      }).select("id, asset_name").single();
      if (error || !data) throw new Error("insert");
      asset = data; created = true;
    } catch {
      await removeUploads();
      throw new Error("The asset couldn't be saved, so nothing was saved. Please try again.");
    }
  }

  // 4. File each document on the asset. Filed documents are permanent.
  const filed: string[] = [];
  for (const u of uploaded) {
    const { data: row, error } = await d.from("portfolio_asset_documents").insert({
      asset_id: asset.id, offering_id: input.fundId, kind: u.file.kind, title: u.file.title, storage_path: u.path,
      content_hash: await docs.sha256(u.file.bytes), file_name: u.file.fileName.slice(0, 200), content_type: u.file.contentType, size_bytes: u.file.bytes.length, version: 1, uploaded_by: uid,
    }).select("id").single();
    if (error || !row) {
      await d.storage.from(docs.ASSET_BUCKET).remove(uploaded.filter((x) => !filed.includes(x.path)).map((x) => x.path));
      if (created && !filed.length) {
        await d.from("portfolio_assets").delete().eq("id", asset.id).eq("offering_id", input.fundId);
        throw new Error("The agreement couldn't be filed, so nothing was saved. Please try again.");
      }
      throw new Error(`${u.file.fileName} couldn't be filed. Earlier files were saved; add this one again from the asset's page.`);
    }
    filed.push(u.path);
    await docs.note(d, { assetId: String(asset.id), fundId: input.fundId, uid, staff: access.staff, action: "asset_document_added", next: { id: row.id, kind: u.file.kind, title: u.file.title } });
  }
  if (created) await docs.note(d, { assetId: String(asset.id), fundId: input.fundId, uid, staff: access.staff, action: "asset_created", next: { title: String(asset.asset_name), source: files.length ? "agreement" : "entered" } });

  // 5. Point the planned or proposed entry at the one asset record. A failure here loses nothing.
  if (proposed) await d.from("fund_proposed_assets").update({ portfolio_asset_id: asset.id }).eq("id", proposed.id).is("portfolio_asset_id", null);
  if (planned) await d.from("fund_target_assets").update({ portfolio_asset_id: asset.id }).eq("id", planned.id).is("portfolio_asset_id", null);

  return { assetId: String(asset.id), created, documents: filed.length };
}

/** How each fund asset connects to the fund: its documents, its bank lines, and planned or proposed entries not yet added. */
export async function assetConnections(uid: string, fundId: string) {
  const docs = await import("@/lib/asset-documents.server");
  const { d, access } = await docs.accessFor(uid, fundId);
  const assets = await knownAssets(d, fundId);
  const [documents, links, proposed, planned] = await Promise.all([
    d.from("portfolio_asset_documents").select("asset_id, kind").eq("offering_id", fundId).is("superseded_at", null).is("withdrawn_at", null),
    d.from("portfolio_asset_document_links").select("asset_id, kind").eq("offering_id", fundId).is("superseded_at", null).is("withdrawn_at", null),
    d.from("fund_proposed_assets").select("id, asset_name, issuer_name, asset_type, amount_cents, purchase_agreement_name, portfolio_asset_id").eq("offering_id", fundId),
    d.from("fund_target_assets").select("id, asset_name, issuer_name, security_type, purchase_amount_cents, unit_count, closing_date, portfolio_asset_id, fund_setups!inner(offering_id)").eq("fund_setups.offering_id", fundId),
  ]);
  if (documents.error || links.error) throw new Error("The fund's asset documents couldn't be read. Please try again.");
  const bank = await bankLines(d, uid, fundId, assets);
  const byAsset: Record<string, { documents: number; hasAgreement: boolean; bank: { paidCents: number; receivedCents: number; count: number } | null }> = {};
  for (const a of assets) byAsset[a.id] = { documents: 0, hasAgreement: false, bank: bank ? assetBankTotals(bank.filter((l) => l.assetId === a.id)) : null };
  for (const r of [...(documents.data ?? []), ...(links.data ?? [])] as any[]) {
    const entry = byAsset[String(r.asset_id)];
    if (!entry) continue;
    entry.documents += 1;
    if (r.kind === "purchase_agreement") entry.hasAgreement = true;
  }
  const waiting = [
    ...((proposed.data ?? []) as any[]).filter((p) => !p.portfolio_asset_id).map((p) => ({ source: "proposed" as const, id: String(p.id), assetName: String(p.asset_name), issuerName: String(p.issuer_name ?? ""), type: String(p.asset_type ?? ""), costCents: p.amount_cents == null ? null : Number(p.amount_cents), quantity: null as number | null, date: null as string | null, agreementName: (p.purchase_agreement_name as string | null) ?? null })),
    ...((planned.data ?? []) as any[]).filter((p) => !p.portfolio_asset_id).map((p) => ({ source: "planned" as const, id: String(p.id), assetName: String(p.asset_name), issuerName: String(p.issuer_name ?? ""), type: String(p.security_type ?? ""), costCents: p.purchase_amount_cents == null ? null : Number(p.purchase_amount_cents), quantity: p.unit_count == null ? null : Number(p.unit_count), date: (p.closing_date as string | null) ?? null, agreementName: null as string | null })),
  ];
  return { write: access.write, byAsset, waiting, unconnectedBankLabels: bank ? [...new Set(bank.filter((l) => !l.assetId && l.label).map((l) => l.label as string))].sort() : [] };
}

/** Bank lines of the fund that name an asset. Null when the reader may not see banking. */
async function bankLines(d: any, uid: string, fundId: string, assets: KnownAsset[]) {
  try {
    const { assertFundBankingRead } = await import("@/lib/fund-team-read.server");
    await assertFundBankingRead(d, uid, fundId);
  } catch { return null; }
  const { data: tags, error } = await d.from("fund_transaction_tags").select("bank_transaction_id, portfolio_asset_id, asset_label, vendor_name").eq("offering_id", fundId).or("portfolio_asset_id.not.is.null,asset_label.not.is.null").limit(2000);
  if (error) throw new Error("The fund's bank activity couldn't be read. Please try again.");
  const rows = ((tags ?? []) as any[]).filter((t) => t.portfolio_asset_id || (t.asset_label && t.asset_label !== t.vendor_name));
  if (!rows.length) return [];
  const ids = rows.map((t) => String(t.bank_transaction_id));
  const txs: any[] = [];
  for (let i = 0; i < ids.length; i += 200) {
    const { data, error: txError } = await d.from("bank_transactions").select("id, posted_on, amount_cents, name, description, direction").eq("offering_id", fundId).in("id", ids.slice(i, i + 200));
    if (txError) throw new Error("The fund's bank activity couldn't be read. Please try again.");
    txs.push(...((data ?? []) as any[]));
  }
  const { bankTxDirection } = await import("@/lib/fund-accounting-model");
  const byId = new Map(txs.map((t) => [String(t.id), t]));
  return rows.flatMap((t) => {
    const tx = byId.get(String(t.bank_transaction_id));
    if (!tx) return [];
    // A line saved before assets were connected counts for an asset only when its name matches exactly one.
    const assetId = t.portfolio_asset_id ? String(t.portfolio_asset_id) : assetIdForLabel(t.asset_label, assets);
    return [{ id: String(tx.id), assetId, label: (t.asset_label as string | null) ?? null, postedOn: String(tx.posted_on), description: String(tx.name || tx.description || "Bank activity"), amountCents: Number(tx.amount_cents), direction: bankTxDirection(tx) as "in" | "out" }];
  });
}

/** The bank lines connected to one asset, newest first. */
export async function assetBankActivity(uid: string, fundId: string, assetId: string) {
  const docs = await import("@/lib/asset-documents.server");
  const { d } = await docs.accessFor(uid, fundId);
  const assets = await knownAssets(d, fundId);
  if (!assets.some((a) => a.id === assetId)) throw new Error("That asset isn't in this fund.");
  const all = await bankLines(d, uid, fundId, assets);
  if (!all) return { allowed: false as const, lines: [], totals: null };
  const lines = all.filter((l) => l.assetId === assetId).sort((a, b) => b.postedOn.localeCompare(a.postedOn));
  return { allowed: true as const, lines: lines.map(({ assetId: _a, label: _l, ...rest }) => rest), totals: assetBankTotals(lines) };
}
