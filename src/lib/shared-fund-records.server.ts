import { auditorFundFileVisible, auditorOfferingVersionVisible } from "@/lib/shared-fund-records";
import { requireAuditorRead } from "@/lib/fund-team-read.server";

const MANAGER_UPLOADS = "manager-uploads";
const OFFERING_FILES = "offering-files";

export async function sharedFundBanking(db: any, supabase: any, userId: string, fundId: string) {
  await requireAuditorRead(db, userId, fundId, "banking");
  const { bankVersions } = await import("@/lib/fund-setup-phase3.server");
  const [versions, { data: fund, error }, release] = await Promise.all([
    bankVersions(supabase, fundId),
    db.from("offerings").select("banking_path").eq("id", fundId).maybeSingle(),
    (await import("@/lib/wire-release.server")).wireReleaseState(fundId).catch(async () => (await import("@/lib/wire-release")).EMPTY_WIRE_RELEASE),
  ]);
  if (error) throw new Error("Banking details could not be loaded. Please try again.");
  return {
    path: (fund as any)?.banking_path ?? null,
    releaseAvailable: release.available,
    versions: versions.map((v) => ({
      version: v.version,
      status: v.status,
      bankName: v.bankName,
      accountName: v.accountName,
      accountMasked: v.accountMasked,
      routingMasked: v.routingMasked,
      verifiedAt: v.verifiedAt,
      createdAt: v.createdAt,
    })),
  };
}

export async function listSharedFundDocuments(db: any, userId: string, fundId: string) {
  const access = await requireAuditorRead(db, userId, fundId, "documents");
  const [filesResult, docsResult, versionsResult] = await Promise.all([
    db.from("fund_files").select("id, title, category, file_name, status, created_at").eq("offering_id", fundId).is("deleted_at", null).order("created_at", { ascending: false }).limit(500),
    db.from("offering_documents").select("id, title, document_category, active_version, current_version, removed_at, body, file_path").eq("offering_id", fundId).order("sort_order").limit(500),
    db.from("offering_document_versions").select("id, offering_document_id, version, file_name, created_at, superseded_at, rollout_scope, target_onboarding_id").eq("offering_id", fundId).order("created_at", { ascending: false }).limit(1000),
  ]);
  if (filesResult.error || docsResult.error || versionsResult.error) throw new Error("Documents could not be loaded. Please try again.");
  const { sealedIds } = await import("@/lib/sealed-records.server");
  const sealed = await sealedIds(db, "offering_document_versions");
  const documents = (docsResult.data ?? []) as any[];
  const versions = ((versionsResult.data ?? []) as any[]).filter((v) => !sealed.has(v.id) && auditorOfferingVersionVisible(v));
  const items: any[] = [];

  for (const file of (filesResult.data ?? []) as any[]) {
    if (!auditorFundFileVisible(file, access.banking)) continue;
    items.push({
      key: `fund_file:${file.id}`,
      source: "fund_file",
      id: String(file.id),
      title: String(file.title ?? file.file_name ?? "Fund document"),
      detail: file.file_name ?? String(file.category ?? "Fund file").replace(/_/g, " "),
      status: String(file.status ?? "draft"),
      date: file.created_at ?? null,
      current: true,
    });
  }

  for (const doc of documents) {
    const own = versions.filter((v) => v.offering_document_id === doc.id);
    for (const version of own) {
      const active = doc.active_version === version.version && !doc.removed_at;
      items.push({
        key: `offering_version:${version.id}`,
        source: "offering_version",
        id: String(version.id),
        title: String(doc.title ?? "Fund document"),
        detail: `${version.file_name ?? "Document"} · Version ${version.version}`,
        status: doc.removed_at ? "archived" : active ? "current" : "earlier_version",
        date: version.created_at ?? null,
        current: active,
      });
    }
    const rawVersionCount = ((versionsResult.data ?? []) as any[]).filter((v) => v.offering_document_id === doc.id).length;
    if (rawVersionCount === 0) {
      items.push({
        key: `offering_document:${doc.id}`,
        source: "offering_document",
        id: String(doc.id),
        title: String(doc.title ?? "Fund document"),
        detail: String(doc.document_category ?? "Fund document").replace(/_/g, " "),
        status: doc.removed_at ? "archived" : doc.file_path || doc.body ? "current" : "not_uploaded",
        date: null,
        current: !doc.removed_at,
        unavailable: !doc.file_path && !String(doc.body ?? "").trim(),
      });
    }
  }
  items.sort((a, b) => String(b.date ?? "").localeCompare(String(a.date ?? "")) || a.title.localeCompare(b.title));
  return { documents: items };
}

export async function openSharedFundDocument(
  db: any,
  userId: string,
  input: { fundId: string; source: "fund_file" | "offering_version" | "offering_document"; id: string },
) {
  const access = await requireAuditorRead(db, userId, input.fundId, "documents");
  if (input.source === "fund_file") {
    const { data: file, error } = await db.from("fund_files").select("id, offering_id, title, category, file_name, storage_path, body").eq("id", input.id).eq("offering_id", input.fundId).is("deleted_at", null).maybeSingle();
    if (error || !file || !auditorFundFileVisible(file, access.banking)) throw new Error("That document is not available.");
    if (file.storage_path) {
      const signed = await db.storage.from(MANAGER_UPLOADS).createSignedUrl(file.storage_path, 300);
      if (signed.error || !signed.data?.signedUrl) throw new Error("The document could not be opened. Please try again.");
      return { kind: "file" as const, url: signed.data.signedUrl as string, body: null, fileName: String(file.file_name ?? `${file.title ?? "document"}.pdf`) };
    }
    if (String(file.body ?? "").trim()) return { kind: "text" as const, url: null, body: String(file.body), fileName: null };
    throw new Error("This document has no file to open.");
  }

  if (input.source === "offering_version") {
    const { data: version, error } = await db.from("offering_document_versions").select("id, offering_id, file_path, file_name, rollout_scope, target_onboarding_id").eq("id", input.id).eq("offering_id", input.fundId).maybeSingle();
    if (error || !version || !auditorOfferingVersionVisible(version)) throw new Error("That document version is not available.");
    const { assertUnsealedVersion } = await import("@/lib/sealed-records.server");
    await assertUnsealedVersion(db, "offering_document_versions", version.id);
    if (!version.file_path) throw new Error("This document version has no file to open.");
    const signed = await db.storage.from(OFFERING_FILES).createSignedUrl(version.file_path, 300);
    if (signed.error || !signed.data?.signedUrl) throw new Error("The document could not be opened. Please try again.");
    return { kind: "file" as const, url: signed.data.signedUrl as string, body: null, fileName: String(version.file_name ?? "document.pdf") };
  }

  const { data: doc, error } = await db.from("offering_documents").select("id, offering_id, title, body, file_path, file_name, active_version").eq("id", input.id).eq("offering_id", input.fundId).maybeSingle();
  if (error || !doc || doc.active_version != null) throw new Error("That document is not available.");
  const { data: recordedVersions, error: versionsError } = await db.from("offering_document_versions").select("id").eq("offering_document_id", doc.id).limit(1);
  if (versionsError || (recordedVersions ?? []).length) throw new Error("That document is not available.");
  if (doc.file_path) {
    const signed = await db.storage.from(OFFERING_FILES).createSignedUrl(doc.file_path, 300);
    if (signed.error || !signed.data?.signedUrl) throw new Error("The document could not be opened. Please try again.");
    return { kind: "file" as const, url: signed.data.signedUrl as string, body: null, fileName: String(doc.file_name ?? `${doc.title ?? "document"}.pdf`) };
  }
  if (String(doc.body ?? "").trim()) return { kind: "text" as const, url: null, body: String(doc.body), fileName: null };
  throw new Error("This document has no file to open.");
}

export async function openSharedFundStatement(db: any, userId: string, fundId: string, uploadId: string) {
  await requireAuditorRead(db, userId, fundId, "banking");
  const { data: statement, error } = await db.from("bank_statement_uploads").select("id, storage_path, file_name").eq("id", uploadId).eq("offering_id", fundId).maybeSingle();
  if (error || !statement?.storage_path) throw new Error("That statement is not available.");
  const signed = await db.storage.from(MANAGER_UPLOADS).createSignedUrl(statement.storage_path, 300);
  if (signed.error || !signed.data?.signedUrl) throw new Error("The statement could not be opened. Please try again.");
  return { url: signed.data.signedUrl as string, fileName: String(statement.file_name ?? "bank-statement.pdf") };
}
