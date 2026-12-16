import { describe, expect, it } from "vitest";
import { investorLoadedCopies, investorLoadedCopy, investorSignedCopy, investorSignedDocuments } from "./investor-signed-documents.server";

function database(overrides: Record<string, any> = {}) {
  const tables: Record<string, any[]> = {
    investor_onboardings: [{ id: "investment", investor_user_id: "owner", application_id: "application", executed_snapshot: { submitted: true }, removed_at: null }],
    document_signatures: [
      { id: "signed", application_id: "application", offering_document_id: "document", signature_template_version: 3, snapshot_version: 2, provider: "esign", provider_status: "completed", provider_completed_at: "2026-10-21T14:00:00Z", pdf_path: "private/signed.pdf" },
      { id: "pending", application_id: "application", offering_document_id: "document", provider: "esign", provider_status: "sent", signed_at: "2026-10-20" },
      { id: "other", application_id: "other-application", provider_status: "completed", pdf_path: "other.pdf" },
    ],
    offering_documents: [{ id: "document", title: "Subscription Agreement" }],
    ...overrides,
  };
  return { from(table: string) {
    let rows = tables[table] ?? [];
    const query: any = { select: () => query, order: () => query, insert: async () => ({ error: null }),
      eq: (key: string, value: unknown) => { rows = rows.filter((r) => r[key] === value); return query; },
      in: (key: string, values: unknown[]) => { rows = rows.filter((r) => values.includes(r[key])); return query; },
      maybeSingle: async () => ({ data: rows[0] ?? null, error: null }),
      then: (resolve: any) => resolve({ data: rows, error: null }),
    }; return query;
  }, storage: { from: () => ({ createSignedUrl: async () => ({ data: { signedUrl: "https://example.test/private-copy" }, error: null }) }) } };
}
describe("investor submitted signed copies", () => {
  it("shows the recorded signed version, not the current fund template", async () => {
    expect(await investorSignedDocuments(database(), "owner", "investment")).toEqual([{ id: "signed", title: "Subscription Agreement", version: 3, snapshotVersion: 2, signedAt: "2026-10-21T14:00:00Z", hasCopy: true, replaced: false, fullyExecuted: false, executedAt: null }]);
  });
  it("does not expose signed copies before submission", async () => {
    expect(await investorSignedDocuments(database({ investor_onboardings: [{ id: "investment", investor_user_id: "owner", application_id: "application", executed_snapshot: null }] }), "owner", "investment")).toEqual([]);
  });
  it("refuses any other account, including staff", async () => {
    await expect(investorSignedDocuments(database(), "staff", "investment")).rejects.toThrow("not available to this account");
  });
  it("downloads only a completed copy belonging to the submitted investment", async () => {
    await expect(investorSignedCopy(database(), "owner", { onboardingId: "investment", signatureId: "other" })).rejects.toThrow("not available for this investment");
    expect(await investorSignedCopy(database(), "owner", { onboardingId: "investment", signatureId: "signed" })).toEqual({ url: "https://example.test/private-copy" });
  });
  it("preserves prior completed signed versions marked replaced", async () => {
    const docs = await investorSignedDocuments(database({ document_signatures: [{ id: "old", application_id: "application", offering_document_id: "document", signature_template_version: 1, provider_status: "completed", pdf_path: "old.pdf", superseded_by: "new" }] }), "owner", "investment");
    expect(docs[0]?.version).toBe(1); expect(docs[0]?.replaced).toBe(true);
  });
  it("includes completed internal typed signatures without an external completion status", async () => {
    const docs = await investorSignedDocuments(database({ document_signatures: [{ id: "typed", application_id: "application", offering_document_id: "document", provider: "internal", signed_at: "2026-10-21T14:00:00Z", pdf_path: "typed.pdf", signature_template_version: 2 }] }), "owner", "investment");
    expect(docs[0]?.id).toBe("typed"); expect(docs[0]?.hasCopy).toBe(true);
  });
  const loaded = { prior_signed_documents: [
    { id: "a", onboarding_id: "investment", document_kind: "subscription_agreement", title: "Signed subscription agreement, Series A ($50,000)", signed_on: "2026-10-26", signed_on_confirmed: true, note: "internal note", replaces_id: null, storage_path: "prior-imports/a.pdf" },
    { id: "b", onboarding_id: "investment", document_kind: "subscription_agreement", title: "Signed subscription agreement, Series B ($50,000)", signed_on: "2026-10-22", signed_on_confirmed: true, note: null, replaces_id: null, storage_path: "prior-imports/b.pdf" },
    { id: "old", onboarding_id: "investment", document_kind: "subscription_agreement", title: "Old", signed_on: "2026-10-01", note: null, replaces_id: null, storage_path: "old.pdf" },
    { id: "new", onboarding_id: "investment", document_kind: "subscription_agreement", title: "Corrected", signed_on: "2026-10-02", note: null, replaces_id: "old", storage_path: "new.pdf" },
    { id: "undone", onboarding_id: "investment", document_kind: "other", title: "Undone", signed_on: "2026-10-03", note: null, replaces_id: null, storage_path: "u.pdf" },
    { id: "theirs", onboarding_id: "someone-else", document_kind: "other", title: "Other investor", signed_on: "2026-10-03", note: null, replaces_id: null, storage_path: "t.pdf" },
  ], prior_signed_document_withdrawals: [{ onboarding_id: "investment", document_id: "undone", action: "withdrawn", reason: "wrong file", created_at: "2026-11-01T00:00:00Z" }] };
  it("shows every active copy loaded for the investor's own investment, one per class, without notes", async () => {
    const copies = await investorLoadedCopies(database(loaded), "owner", "investment");
    expect(copies.map((c) => c.id).sort()).toEqual(["a", "b", "new"]);
    expect(copies.find((c) => c.id === "a")).toEqual({ id: "a", title: "Signed subscription agreement, Series A ($50,000)", signedOn: "2026-10-26" });
  });
  it("refuses loaded copies to any other account and never opens replaced, undone or another investor's copies", async () => {
    await expect(investorLoadedCopies(database(loaded), "staff", "investment")).rejects.toThrow("not available to this account");
    for (const documentId of ["old", "undone", "theirs"]) await expect(investorLoadedCopy(database(loaded), "owner", { onboardingId: "investment", documentId })).rejects.toThrow("not available for this investment");
    expect(await investorLoadedCopy(database(loaded), "owner", { onboardingId: "investment", documentId: "b" })).toEqual({ url: "https://example.test/private-copy" });
  });
});
