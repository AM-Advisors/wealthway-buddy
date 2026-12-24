// Server-only: the documents, values and history kept on one fund asset.
// Every call re-reads the asset and checks the caller against that exact fund.
// Nothing here posts to the books, moves money or shares a file with investors.
import { allowsFundLevel } from "@/lib/fund-access";
import { DOCUMENT_KINDS, validateUpload } from "@/lib/upload-validation";
import {
  MAX_ASSET_DOCUMENT_BYTES,
  assetAccess,
  assetDocumentChangeError,
  assetDocumentLabel,
  assetDocumentStatus,
  assetDocumentTitle,
  assetDocumentWithdrawError,
  assetEditError,
  normalizeAssetDocumentLink,
  supportingDocumentsError,
  type AssetDocumentKind,
} from "@/lib/asset-documents";

export const ASSET_BUCKET = "valuation-evidence";
const BUCKET = ASSET_BUCKET;

async function db() {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  return supabaseAdmin as any;
}

export async function accessFor(uid: string, fundId: string) {
  const d = await db();
  const [{ fundAccessFor }, { auditorReadAccess }] = await Promise.all([
    import("@/lib/fund-access.server"),
    import("@/lib/fund-team-read.server"),
  ]);
  const fund = await fundAccessFor(d, uid, fundId, "manage");
  const manage = allowsFundLevel(fund, "manage");
  const auditor = manage ? { documents: false } : await auditorReadAccess(d, uid, fundId);
  const access = assetAccess({
    staff: fund.staff && manage,
    manage,
    auditorDocuments: auditor.documents,
  });
  if (!access.read) throw new Error("Forbidden: you don't have access to this fund's investments.");
  return { d, access };
}

export async function requireWrite(uid: string, fundId: string) {
  const found = await accessFor(uid, fundId);
  if (!found.access.write)
    throw new Error("Forbidden: you can view these records but not change them.");
  return found;
}

async function assetIn(d: any, fundId: string, assetId: string) {
  const { data, error } = await d
    .from("portfolio_assets")
    .select("*")
    .eq("id", assetId)
    .eq("offering_id", fundId)
    .maybeSingle();
  if (error) throw new Error("The asset couldn't be read. Please try again.");
  if (!data) throw new Error("That asset isn't in this fund.");
  return data as any;
}

export async function note(
  d: any,
  entry: {
    assetId: string;
    fundId: string;
    uid: string;
    staff: boolean;
    action: string;
    reason?: string | null;
    previous?: unknown;
    next?: unknown;
    valuationId?: string | null;
  },
) {
  const { error } = await d.from("valuation_events").insert({
    valuation_id: entry.valuationId ?? null,
    asset_id: entry.assetId,
    offering_id: entry.fundId,
    actor_user_id: entry.uid,
    actor_role: entry.staff ? "harmonious" : "fund_manager",
    action: entry.action,
    reason: entry.reason ?? null,
    previous_value: entry.previous ?? null,
    new_value: entry.next ?? null,
  });
  if (error)
    throw new Error("The change couldn't be recorded in the asset's history. Please try again.");
}

const state = (r: any) => ({
  supersededAt: (r.superseded_at as string | null) ?? null,
  withdrawnAt: (r.withdrawn_at as string | null) ?? null,
});

const HISTORY_LABELS: Record<string, string> = {
  asset_created: "Asset added",
  asset_updated: "Asset details changed",
  asset_document_added: "Document added",
  asset_document_replaced: "Document replaced",
  asset_document_withdrawn: "Document withdrawn",
  asset_document_opened: "Document opened",
  asset_document_ai_read: "Document read with AI",
  asset_document_link_added: "Shared document link added",
  asset_document_link_replaced: "Shared document link replaced",
  asset_document_link_withdrawn: "Shared document link withdrawn",
  asset_document_link_opened: "Shared document link opened",
  evidence_added: "Supporting document linked to a value",
  evidence_viewed: "Supporting document opened",
  valuation_proposed: "Value entered",
};

export async function assetDetail(uid: string, fundId: string, assetId: string) {
  const { d, access } = await accessFor(uid, fundId);
  const asset = await assetIn(d, fundId, assetId);
  const [docs, vals, events, links] = await Promise.all([
    d
      .from("portfolio_asset_documents")
      .select("*")
      .eq("asset_id", assetId)
      .order("created_at", { ascending: false }),
    d
      .from("portfolio_valuations")
      .select(
        "id, version, status, valuation_date, value_cents, methodology, source_type, prepared_by_role, note, decision_reason",
      )
      .eq("asset_id", assetId)
      .order("version", { ascending: false }),
    d
      .from("valuation_events")
      .select("id, action, actor_user_id, actor_role, reason, new_value, created_at")
      .eq("asset_id", assetId)
      .order("created_at", { ascending: false })
      .limit(100),
    d
      .from("portfolio_asset_document_links")
      .select("*")
      .eq("asset_id", assetId)
      .order("created_at", { ascending: false }),
  ]);
  if (docs.error || vals.error || events.error || links.error)
    throw new Error("The asset's records couldn't be read. Please try again.");
  const valuations = (vals.data ?? []) as any[];
  const evidence = valuations.length
    ? await d
        .from("valuation_evidence")
        .select("id, valuation_id, kind, title, storage_path, asset_document_id")
        .in(
          "valuation_id",
          valuations.map((v) => v.id),
        )
    : { data: [], error: null };
  if (evidence.error) throw new Error("The asset's records couldn't be read. Please try again.");
  const evidenceRows = (evidence.data ?? []) as any[];
  const supports = new Map<string, number>();
  for (const e of evidenceRows)
    if (e.asset_document_id)
      supports.set(e.asset_document_id, (supports.get(e.asset_document_id) ?? 0) + 1);

  const { loadAccountNames } = await import("@/lib/profile-name.server");
  const documents = (docs.data ?? []) as any[];
  const linkRows = (links.data ?? []) as any[];
  const eventRows = (events.data ?? []) as any[];
  const names = await loadAccountNames([
    ...documents.map((r) => r.uploaded_by),
    ...linkRows.map((r) => r.added_by),
    ...eventRows.map((r) => r.actor_user_id),
  ]);
  // Auditors see who acted only as a role, never an internal name.
  const who = (id: string | null, role: string | null) =>
    (access.write ? (names.get(id ?? "") ?? null) : null) ??
    (role === "harmonious" ? "Harmonious" : "Fund team");
  const effective = valuations.find((v) => v.status === "effective") ?? null;

  return {
    access: {
      write: access.write,
      staff: access.staff,
      editBlocked: assetEditError({
        write: access.write,
        staff: access.staff,
        valueStatuses: valuations.map((v) => String(v.status)),
      }),
    },
    asset: {
      id: String(asset.id),
      assetName: String(asset.asset_name),
      issuerName: String(asset.issuer_name ?? ""),
      assetClass: String(asset.asset_class),
      instrument: (asset.instrument as string | null) ?? null,
      acquisitionDate: (asset.acquisition_date as string | null) ?? null,
      quantity: asset.quantity == null ? null : Number(asset.quantity),
      ownershipPct: asset.ownership_pct == null ? null : Number(asset.ownership_pct),
      costBasisCents: asset.cost_basis_cents == null ? null : Number(asset.cost_basis_cents),
      status: String(asset.status),
      note: (asset.note as string | null) ?? null,
    },
    latest: effective
      ? { valueCents: Number(effective.value_cents), date: String(effective.valuation_date) }
      : null,
    documents: [
      ...documents.map((r) => ({
        id: String(r.id),
        sourceType: "file" as const,
        kind: String(r.kind),
        title: String(r.title),
        documentDate: (r.document_date as string | null) ?? null,
        periodLabel: (r.period_label as string | null) ?? null,
        fileName: String(r.file_name),
        version: Number(r.version),
        addedAt: String(r.created_at),
        addedBy: who(r.uploaded_by, null),
        status: assetDocumentStatus(state(r)),
        withdrawnReason: (r.withdrawn_reason as string | null) ?? null,
        supportsValues: supports.get(r.id) ?? 0,
      })),
      ...linkRows.map((r) => ({
        id: String(r.id),
        sourceType: "link" as const,
        kind: String(r.kind),
        title: String(r.title),
        documentDate: (r.document_date as string | null) ?? null,
        periodLabel: (r.period_label as string | null) ?? null,
        fileName: null,
        version: Number(r.version),
        addedAt: String(r.created_at),
        addedBy: who(r.added_by, null),
        status: assetDocumentStatus(state(r)),
        withdrawnReason: (r.withdrawn_reason as string | null) ?? null,
        supportsValues: 0,
      })),
    ].sort((a, b) => b.addedAt.localeCompare(a.addedAt)),
    values: valuations.map((v) => ({
      id: String(v.id),
      version: Number(v.version),
      status: String(v.status),
      date: String(v.valuation_date),
      valueCents: Number(v.value_cents),
      method: String(v.methodology),
      enteredBy: v.prepared_by_role === "harmonious" ? "Harmonious" : "Fund manager",
      note: (v.note as string | null) ?? null,
      documents: evidenceRows
        .filter((e) => e.valuation_id === v.id)
        .map((e) => ({
          id: String(e.id),
          kind: String(e.kind),
          title: String(e.title),
          hasFile: Boolean(e.storage_path),
        })),
    })),
    history: eventRows.map((e) => ({
      id: String(e.id),
      at: String(e.created_at),
      what: HISTORY_LABELS[e.action] ?? String(e.action).replace(/_/g, " "),
      detail: (e.new_value?.title as string | undefined) ?? null,
      reason: (e.reason as string | null) ?? null,
      who: who(e.actor_user_id, e.actor_role),
    })),
  };
}

/** Current documents per asset, for the fund's list. */
export async function assetDocumentCounts(
  uid: string,
  fundId: string,
): Promise<Record<string, number>> {
  const { d } = await accessFor(uid, fundId);
  const [files, links] = await Promise.all([
    d
      .from("portfolio_asset_documents")
      .select("asset_id")
      .eq("offering_id", fundId)
      .is("superseded_at", null)
      .is("withdrawn_at", null),
    d
      .from("portfolio_asset_document_links")
      .select("asset_id")
      .eq("offering_id", fundId)
      .is("superseded_at", null)
      .is("withdrawn_at", null),
  ]);
  if (files.error || links.error) throw new Error("Document counts couldn't be read. Please try again.");
  const counts: Record<string, number> = {};
  for (const r of [...(files.data ?? []), ...(links.data ?? [])] as any[])
    counts[r.asset_id] = (counts[r.asset_id] ?? 0) + 1;
  return counts;
}

export async function sha256(bytes: Uint8Array) {
  const digest = await crypto.subtle.digest("SHA-256", bytes as unknown as ArrayBuffer);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export async function uploadAssetDocument(
  uid: string,
  input: {
    fundId: string;
    assetId: string;
    kind: AssetDocumentKind;
    title: string | null;
    documentDate: string | null;
    periodLabel: string | null;
    fileName: string;
    base64: string;
    replacesId: string | null;
  },
) {
  const { d, access } = await requireWrite(uid, input.fundId);
  const asset = await assetIn(d, input.fundId, input.assetId);
  const bytes = Uint8Array.from(atob(input.base64), (c) => c.charCodeAt(0));
  const { contentType } = validateUpload(bytes, input.fileName, {
    allowed: DOCUMENT_KINDS,
    maxBytes: MAX_ASSET_DOCUMENT_BYTES,
    label: "Document",
  });

  let previous: any = null;
  if (input.replacesId) {
    const { data } = await d
      .from("portfolio_asset_documents")
      .select("*")
      .eq("id", input.replacesId)
      .eq("asset_id", asset.id)
      .maybeSingle();
    if (!data) throw new Error("The document being replaced isn't on this asset.");
    const blocked = assetDocumentChangeError(state(data));
    if (blocked) throw new Error(blocked);
    previous = data;
  }
  // A replacement keeps the type of the document it replaces.
  const kind = (previous?.kind as AssetDocumentKind | undefined) ?? input.kind;
  const title = assetDocumentTitle(kind, input.title ?? previous?.title ?? null);
  const safeName = input.fileName.replace(/[^a-zA-Z0-9._-]+/g, "_").slice(-120);
  const path = `assets/${input.fundId}/${asset.id}/${crypto.randomUUID()}-${safeName}`;
  const uploaded = await d.storage.from(BUCKET).upload(path, bytes, { contentType, upsert: false });
  if (uploaded.error) throw new Error("The document couldn't be uploaded. Please try again.");

  const { data: row, error } = await d
    .from("portfolio_asset_documents")
    .insert({
      asset_id: asset.id,
      offering_id: input.fundId,
      kind,
      title,
      document_date: input.documentDate ?? previous?.document_date ?? null,
      period_label: input.periodLabel?.trim() || previous?.period_label || null,
      storage_path: path,
      content_hash: await sha256(bytes),
      file_name: input.fileName.slice(0, 200),
      content_type: contentType,
      size_bytes: bytes.length,
      version: previous ? Number(previous.version) + 1 : 1,
      supersedes_id: previous?.id ?? null,
      uploaded_by: uid,
    })
    .select("id")
    .single();
  if (error || !row) {
    await d.storage.from(BUCKET).remove([path]);
    throw new Error(
      previous
        ? "This document was already replaced. Refresh and try again."
        : "The document couldn't be saved. Please try again.",
    );
  }
  if (previous) {
    const { error: markError } = await d
      .from("portfolio_asset_documents")
      .update({ superseded_at: new Date().toISOString() })
      .eq("id", previous.id)
      .is("superseded_at", null);
    if (markError)
      throw new Error(
        "The new version was saved, but the earlier one couldn't be marked as replaced. Please contact Harmonious.",
      );
  }
  await note(d, {
    assetId: asset.id,
    fundId: input.fundId,
    uid,
    staff: access.staff,
    action: previous ? "asset_document_replaced" : "asset_document_added",
    previous: previous ? { id: previous.id, version: previous.version } : null,
    next: { id: row.id, kind, title },
  });
  return { id: String(row.id) };
}

export async function addAssetDocumentLink(
  uid: string,
  input: {
    fundId: string;
    assetId: string;
    kind: AssetDocumentKind;
    title: string | null;
    documentDate: string | null;
    periodLabel: string | null;
    url: string;
    replacesId: string | null;
  },
) {
  const { d, access } = await requireWrite(uid, input.fundId);
  const asset = await assetIn(d, input.fundId, input.assetId);
  const url = normalizeAssetDocumentLink(input.url);
  let previous: any = null;
  if (input.replacesId) {
    const { data, error } = await d
      .from("portfolio_asset_document_links")
      .select("*")
      .eq("id", input.replacesId)
      .eq("asset_id", asset.id)
      .maybeSingle();
    if (error) throw new Error("The shared link couldn't be checked. Please try again.");
    if (!data) throw new Error("The shared link being replaced isn't on this asset.");
    const blocked = assetDocumentChangeError(state(data));
    if (blocked) throw new Error(blocked);
    previous = data;
  }
  const kind = (previous?.kind as AssetDocumentKind | undefined) ?? input.kind;
  const title = assetDocumentTitle(kind, input.title ?? previous?.title ?? null);
  const { data: row, error } = await d
    .from("portfolio_asset_document_links")
    .insert({
      asset_id: asset.id,
      offering_id: input.fundId,
      kind,
      title,
      document_date: input.documentDate ?? previous?.document_date ?? null,
      period_label: input.periodLabel?.trim() || previous?.period_label || null,
      url,
      version: previous ? Number(previous.version) + 1 : 1,
      supersedes_id: previous?.id ?? null,
      added_by: uid,
    })
    .select("id")
    .single();
  if (error || !row)
    throw new Error(
      previous
        ? "This shared link was already replaced. Refresh and try again."
        : "The shared link couldn't be saved. Please try again.",
    );
  if (previous) {
    const { error: markError } = await d
      .from("portfolio_asset_document_links")
      .update({ superseded_at: new Date().toISOString() })
      .eq("id", previous.id)
      .is("superseded_at", null);
    if (markError)
      throw new Error(
        "The new link was saved, but the earlier one couldn't be marked as replaced. Please contact Harmonious.",
      );
  }
  await note(d, {
    assetId: asset.id,
    fundId: input.fundId,
    uid,
    staff: access.staff,
    action: previous ? "asset_document_link_replaced" : "asset_document_link_added",
    previous: previous ? { id: previous.id, version: previous.version } : null,
    next: { id: row.id, kind, title },
  });
  return { id: String(row.id) };
}

async function linkIn(d: any, fundId: string, documentId: string) {
  const { data, error } = await d
    .from("portfolio_asset_document_links")
    .select("*")
    .eq("id", documentId)
    .eq("offering_id", fundId)
    .maybeSingle();
  if (error) throw new Error("The shared link couldn't be read. Please try again.");
  if (!data) throw new Error("That shared link isn't in this fund.");
  return data as any;
}

export async function withdrawAssetDocumentLink(
  uid: string,
  input: { fundId: string; documentId: string; reason: string },
) {
  const { d, access } = await requireWrite(uid, input.fundId);
  const doc = await linkIn(d, input.fundId, input.documentId);
  const blocked = assetDocumentWithdrawError(state(doc), {
    reason: input.reason,
    supportsValues: 0,
  });
  if (blocked) throw new Error(blocked);
  const { data, error } = await d
    .from("portfolio_asset_document_links")
    .update({
      withdrawn_at: new Date().toISOString(),
      withdrawn_by: uid,
      withdrawn_reason: input.reason.trim(),
    })
    .eq("id", doc.id)
    .is("withdrawn_at", null)
    .is("superseded_at", null)
    .select("id")
    .maybeSingle();
  if (error || !data)
    throw new Error("The shared link changed before it could be withdrawn. Refresh and try again.");
  await note(d, {
    assetId: doc.asset_id,
    fundId: input.fundId,
    uid,
    staff: access.staff,
    action: "asset_document_link_withdrawn",
    reason: input.reason.trim(),
    next: { id: doc.id, title: doc.title },
  });
  return { ok: true as const };
}

/** External links are returned only after the same exact-fund read check as uploaded files. */
export async function openAssetDocumentLink(
  uid: string,
  input: { fundId: string; documentId: string },
) {
  const { d, access } = await accessFor(uid, input.fundId);
  const doc = await linkIn(d, input.fundId, input.documentId);
  const url = normalizeAssetDocumentLink(String(doc.url));
  await note(d, {
    assetId: doc.asset_id,
    fundId: input.fundId,
    uid,
    staff: access.staff,
    action: "asset_document_link_opened",
    next: { id: doc.id, title: doc.title, reader: access.write ? "fund_team" : "auditor" },
  });
  return { url };
}

async function documentIn(d: any, fundId: string, documentId: string) {
  const { data } = await d
    .from("portfolio_asset_documents")
    .select("*")
    .eq("id", documentId)
    .eq("offering_id", fundId)
    .maybeSingle();
  if (!data) throw new Error("That document isn't in this fund.");
  return data as any;
}

export async function withdrawAssetDocument(
  uid: string,
  input: { fundId: string; documentId: string; reason: string },
) {
  const { d, access } = await requireWrite(uid, input.fundId);
  const doc = await documentIn(d, input.fundId, input.documentId);
  const { count, error: countError } = await d
    .from("valuation_evidence")
    .select("id", { count: "exact", head: true })
    .eq("asset_document_id", doc.id);
  if (countError) throw new Error("The document couldn't be checked. Please try again.");
  const blocked = assetDocumentWithdrawError(state(doc), {
    reason: input.reason,
    supportsValues: count ?? 0,
  });
  if (blocked) throw new Error(blocked);
  const { data, error } = await d
    .from("portfolio_asset_documents")
    .update({
      withdrawn_at: new Date().toISOString(),
      withdrawn_by: uid,
      withdrawn_reason: input.reason.trim(),
    })
    .eq("id", doc.id)
    .is("withdrawn_at", null)
    .is("superseded_at", null)
    .select("id")
    .maybeSingle();
  if (error || !data)
    throw new Error("The document changed before it could be withdrawn. Refresh and try again.");
  await note(d, {
    assetId: doc.asset_id,
    fundId: input.fundId,
    uid,
    staff: access.staff,
    action: "asset_document_withdrawn",
    reason: input.reason.trim(),
    next: { id: doc.id, title: doc.title },
  });
  return { ok: true as const };
}

/** A one-minute link after the permission check; every open is recorded. */
export async function openAssetDocument(
  uid: string,
  input: { fundId: string; documentId: string },
) {
  const { d, access } = await accessFor(uid, input.fundId);
  const doc = await documentIn(d, input.fundId, input.documentId);
  const { data, error } = await d.storage
    .from(doc.storage_bucket)
    .createSignedUrl(doc.storage_path, 60, { download: doc.file_name });
  if (error || !data?.signedUrl)
    throw new Error("The document couldn't be opened. Please try again.");
  await note(d, {
    assetId: doc.asset_id,
    fundId: input.fundId,
    uid,
    staff: access.staff,
    action: "asset_document_opened",
    next: { id: doc.id, title: doc.title, reader: access.write ? "fund_team" : "auditor" },
  });
  return { url: String(data.signedUrl) };
}

/** Reads the exact private document in memory after the same access check as Open. */
export async function readAssetDocument(
  uid: string,
  input: { fundId: string; documentId: string },
) {
  const { d, access } = await accessFor(uid, input.fundId);
  const doc = await documentIn(d, input.fundId, input.documentId);
  const asset = await assetIn(d, input.fundId, String(doc.asset_id));
  const { assetDocumentReadability } = await import("@/lib/asset-document-reader");
  const readable = assetDocumentReadability({
    contentType: String(doc.content_type ?? ""),
    fileName: String(doc.file_name),
    sizeBytes: Number(doc.size_bytes ?? 0),
  });
  if (!readable.ok) throw new Error(readable.reason);
  const downloaded = await d.storage.from(doc.storage_bucket).download(doc.storage_path);
  if (downloaded.error || !downloaded.data) throw new Error("The document couldn't be opened for reading. Please try again.");
  const bytes = new Uint8Array(await downloaded.data.arrayBuffer());
  const actual = assetDocumentReadability({ contentType: readable.contentType, fileName: String(doc.file_name), sizeBytes: bytes.byteLength });
  if (!actual.ok) throw new Error(actual.reason);
  await note(d, {
    assetId: doc.asset_id,
    fundId: input.fundId,
    uid,
    staff: access.staff,
    action: "asset_document_ai_read",
    next: { id: doc.id, title: doc.title, reader: access.write ? "fund_team" : "auditor" },
  });
  return (await import("@/lib/asset-document-ai.server")).readAssetDocumentWithAi({
    bytes,
    contentType: readable.contentType,
    fileName: String(doc.file_name),
    documentTitle: String(doc.title),
    documentKind: assetDocumentLabel(String(doc.kind)),
    assetName: String(asset.asset_name),
  });
}

/** A supporting document on a value, opened by the same people who may see the asset. */
export async function openValueDocument(
  uid: string,
  input: { fundId: string; evidenceId: string },
) {
  const { d, access } = await accessFor(uid, input.fundId);
  const { data: row } = await d
    .from("valuation_evidence")
    .select("id, valuation_id, asset_id, title, storage_bucket, storage_path")
    .eq("id", input.evidenceId)
    .eq("offering_id", input.fundId)
    .maybeSingle();
  if (!row) throw new Error("That document isn't in this fund.");
  if (!row.storage_path) throw new Error("No file is attached to that entry.");
  const { data, error } = await d.storage
    .from(row.storage_bucket)
    .createSignedUrl(row.storage_path, 60);
  if (error || !data?.signedUrl)
    throw new Error("The document couldn't be opened. Please try again.");
  await note(d, {
    assetId: row.asset_id,
    fundId: input.fundId,
    uid,
    staff: access.staff,
    action: "evidence_viewed",
    valuationId: row.valuation_id,
    next: { id: row.id, title: row.title },
  });
  return { url: String(data.signedUrl) };
}

/** The current documents of one asset chosen to support a value, checked before the value is saved. */
export async function supportingDocuments(
  d: any,
  fundId: string,
  assetId: string,
  documentIds: string[],
) {
  const ids = [...new Set(documentIds)];
  if (ids.length === 0) return [] as any[];
  const { data, error } = await d
    .from("portfolio_asset_documents")
    .select(
      "id, kind, title, storage_bucket, storage_path, content_hash, superseded_at, withdrawn_at",
    )
    .eq("asset_id", assetId)
    .eq("offering_id", fundId)
    .in("id", ids);
  if (error) throw new Error("The supporting documents couldn't be read. Please try again.");
  const rows = (data ?? []) as any[];
  const blocked = supportingDocumentsError(
    ids,
    rows.map((r) => ({ id: String(r.id), ...state(r) })),
  );
  if (blocked) throw new Error(blocked);
  return rows;
}

export async function updateAsset(
  uid: string,
  input: {
    fundId: string;
    assetId: string;
    assetName: string;
    issuerName: string;
    assetClass: string;
    instrument: string | null;
    acquisitionDate: string | null;
    quantity: number | null;
    ownershipPct: number | null;
    costBasisCents: number;
    note: string | null;
  },
) {
  const { d, access } = await requireWrite(uid, input.fundId);
  const asset = await assetIn(d, input.fundId, input.assetId);
  const { data: vals, error: valsError } = await d
    .from("portfolio_valuations")
    .select("status")
    .eq("asset_id", asset.id);
  if (valsError) throw new Error("The asset's values couldn't be checked. Please try again.");
  const blocked = assetEditError({
    write: access.write,
    staff: access.staff,
    valueStatuses: ((vals ?? []) as any[]).map((v) => String(v.status)),
  });
  if (blocked) throw new Error(blocked);
  const next = {
    asset_name: input.assetName,
    issuer_name: input.issuerName,
    asset_class: input.assetClass,
    instrument: input.instrument,
    acquisition_date: input.acquisitionDate,
    quantity: input.quantity,
    ownership_pct: input.ownershipPct,
    cost_basis_cents: input.costBasisCents,
    note: input.note,
  };
  const previous = Object.fromEntries(Object.keys(next).map((k) => [k, asset[k] ?? null]));
  const { error } = await d
    .from("portfolio_assets")
    .update({ ...next, updated_at: new Date().toISOString() })
    .eq("id", asset.id)
    .eq("offering_id", input.fundId);
  if (error) throw new Error("The asset couldn't be saved. Please try again.");
  await note(d, {
    assetId: asset.id,
    fundId: input.fundId,
    uid,
    staff: access.staff,
    action: "asset_updated",
    previous,
    next,
  });
  return { ok: true as const };
}

/** Each asset of the fund with its current documents, for the read-only auditor view. */
export async function assetShelf(uid: string, fundId: string) {
  const { d } = await accessFor(uid, fundId);
  const [assets, docs, links] = await Promise.all([
    d
      .from("portfolio_assets")
      .select("id, asset_name, issuer_name")
      .eq("offering_id", fundId)
      .order("asset_name"),
    d
      .from("portfolio_asset_documents")
      .select("id, asset_id, kind, title, document_date, period_label, created_at")
      .eq("offering_id", fundId)
      .is("superseded_at", null)
      .is("withdrawn_at", null)
      .order("created_at", { ascending: false }),
    d
      .from("portfolio_asset_document_links")
      .select("id, asset_id, kind, title, document_date, period_label, created_at")
      .eq("offering_id", fundId)
      .is("superseded_at", null)
      .is("withdrawn_at", null)
      .order("created_at", { ascending: false }),
  ]);
  if (assets.error || docs.error || links.error)
    throw new Error("The fund's asset documents couldn't be read. Please try again.");
  return ((assets.data ?? []) as any[]).map((a) => ({
    id: String(a.id),
    assetName: String(a.asset_name),
    issuerName: String(a.issuer_name ?? ""),
    documents: [
      ...((docs.data ?? []) as any[]).map((r) => ({ ...r, sourceType: "file" as const })),
      ...((links.data ?? []) as any[]).map((r) => ({ ...r, sourceType: "link" as const })),
    ]
      .filter((r) => r.asset_id === a.id)
      .sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)))
      .map((r) => ({
        id: String(r.id),
        sourceType: r.sourceType,
        kind: String(r.kind),
        title: String(r.title),
        documentDate: (r.document_date as string | null) ?? null,
        periodLabel: (r.period_label as string | null) ?? null,
        addedAt: String(r.created_at),
      })),
  }));
}
