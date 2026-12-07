import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ tables: {} as Record<string, Record<string, any>[]>, denied: false, failEvents: false, failCreate: false }));
const create = vi.hoisted(() => vi.fn());
const completeReceipt = vi.hoisted(() => vi.fn());
const recordPrior = vi.hoisted(() => vi.fn());
const taxAccess = vi.hoisted(() => vi.fn());
const upload = vi.hoisted(() => vi.fn());
const remove = vi.hoisted(() => vi.fn());
vi.mock("@/lib/prior-signed-documents.server", () => ({ access: taxAccess, recordPriorDoc: recordPrior }));
vi.mock("@/lib/investor-onboarding.server", () => ({ assertStaff: async () => { if (state.denied) throw new Error("Forbidden"); }, completeRecordedReceipt: completeReceipt }));
vi.mock("@/lib/person-resolution.server", async (original) => ({ ...(await original<typeof import("@/lib/person-resolution.server")>()), withPersonCreationLock: async (_s: unknown, fn: () => unknown) => fn() }));
vi.mock("@/lib/investor-record.server", () => ({ createInvestor: create }));
vi.mock("@/integrations/supabase/client.server", () => ({ supabaseAdmin: {
  storage: { from: () => ({ upload, remove }) },
  async rpc(_name: string, args: Record<string, any>) {
    const row = state.tables["investor_onboardings"]?.find((r) => r["id"] === args["_onboarding"]);
    if (!row) return { data: null, error: { message: "Missing investment" } };
    const prior = state.tables["investor_onboarding_events"]?.find((e) => e["onboarding_id"] === row["id"] && e["detail"]?.source === "wix_import");
    if (prior && prior["detail"].sourceReceivedCents !== args["_source_total"]) return { data: null, error: { message: "Reviewed correction required" } };
    const delta = prior ? 0 : Math.max(0, args["_source_total"] - Number(row["funded_amount_cents"] ?? 0));
    if (delta) { row["funded_amount_cents"] = args["_source_total"]; row["funding_status"] = args["_funding_status"]; if (args["_stage"]) row["stage"] = args["_stage"]; }
    if (!prior) state.tables["investor_onboarding_events"]?.push({ onboarding_id: row["id"], event: delta ? "manual_receipt_recorded" : "wix_received_synced", detail: { source: "wix_import", sourceReceivedCents: args["_source_total"], amountCents: delta } });
    return { data: { fundedAmountCents: row["funded_amount_cents"], appliedCents: delta, fundingStatus: row["funding_status"] }, error: null };
  },
  from(table: string) {
    let rows = [...(state.tables[table] ?? [])]; let single = false; let limit = Infinity; let error: unknown = null;
    const q = {
      select: (_s: string) => q,
      eq: (k: string, v: unknown) => { rows = rows.filter((r) => r[k] === v); return q; },
      is: (k: string, v: unknown) => { rows = rows.filter((r) => (r[k] ?? null) === v); return q; },
      in: (k: string, values: unknown[]) => { rows = rows.filter((r) => values.includes(r[k])); return q; },
      ilike: (k: string, value: unknown) => { rows = rows.filter((r) => String(r[k] ?? "").toLowerCase() === String(value).toLowerCase()); return q; },
      not: (k: string, operator: string, value: unknown) => { if (operator === "is") rows = rows.filter((r) => (r[k] ?? null) !== value); return q; },
      contains: (k: string, values: Record<string, unknown>) => { rows = rows.filter((r) => Object.entries(values).every(([key, value]) => r[k]?.[key] === value)); return q; },
      order: (_s: string, _opts?: unknown) => q,
      limit: (n: number) => { limit = n; return q; },
      maybeSingle: () => { single = true; return q; },
      insert: (row: Record<string, unknown>) => {
        if (state.failEvents && table === "investor_onboarding_events") error = { message: "unavailable" };
        else { const target = state.tables[table] ?? []; target.push(row); state.tables[table] = target; }
        rows = []; return q;
      },
      then: (resolve: (r: unknown) => unknown, reject?: (e: unknown) => unknown) => Promise.resolve({ data: single ? rows[0] ?? null : rows.slice(0, limit), error }).then(resolve, reject),
    };
    return q;
  },
} }));
import { importInvestor, previewInvestorImport, syncTaxDocuments } from "./wix-investor-import.server";
import { approveRequest } from "./migration-requests.server";
const input = { wixFundId: "wix-clear", offeringId: "existing-clear" };
beforeEach(() => {
  state.denied = false; state.failEvents = false; state.failCreate = false;
  state.tables = {
    wix_staging_associations: [{ kind: "fund", wix_id: "wix-clear", offering_id: "existing-clear", wix_fund_id: null, created_at: "2026-01-01" }],
    offerings: [{ id: "existing-clear", name: "Fictional Clearmatrix", consolidated_into: null }],
    wix_investment_staging: Array.from({ length: 34 }, (_, n) => ({ wix_id: `source-${n}`, wix_fund_id: "wix-clear", full_name: `Taylor Example${n}`, entity_name: null, email: `example${n}@example.com`, committed_cents: 1000000, received_cents: 900000,
      details: { firstName: "Taylor", lastName: `Example${n}`, investorsPhone: "202-555-0123", taxId: "123456789" } })),
    investor_onboarding_events: [], investor_onboardings: [],
  };
  upload.mockReset(); remove.mockReset(); recordPrior.mockReset(); taxAccess.mockReset();
  upload.mockResolvedValue({ error: null }); remove.mockResolvedValue({ error: null });
  taxAccess.mockImplementation(async (_db, _user, fund, id) => {
    if (!state.tables["investor_onboardings"]?.some((r) => r["id"] === id && r["offering_id"] === fund && !r["removed_at"])) throw new Error("That investor isn't in this fund.");
  });
  recordPrior.mockImplementation(async (_db, _user, doc) => {
    const id = `doc-${recordPrior.mock.calls.length}`;
    const docs = state.tables["prior_signed_documents"] ?? [];
    docs.push({ id, onboarding_id: doc.onboardingId, document_kind: doc.kind, note: doc.note, signed_on: doc.signedOn });
    state.tables["prior_signed_documents"] = docs;
    return { id };
  });
  create.mockReset();
  completeReceipt.mockReset();
  create.mockImplementation(async (_actor, draft) => {
    if (state.failCreate) throw new Error("Possible existing person, review required");
    const id = `onboarding-${create.mock.calls.length}`;
    state.tables["investor_onboardings"]?.push({ id, offering_id: draft.offeringId, stage: "profile_selected", commitment_amount_cents: 1000000, funded_amount_cents: 0, funding_status: "not_funded" });
    return { onboardingId: id };
  });
});
describe("authorized linked-fund import handlers, fictional backend only", () => {
  it("returns all source file names without exposing delivery URLs or changing records", async () => {
    const row = state.tables["wix_investment_staging"]?.[0];
    if (!row) throw new Error("Missing fictional investor fixture");
    row["details"]["signedFundDocuments"] = [
      "wix:document://v1/ugd/subscription.pdf/Taylor_Subscription.pdf",
      "wix:document://v1/ugd/letter.pdf/Taylor_Side_Letter.pdf",
    ];
    const before = JSON.stringify(state.tables);
    const plan = await previewInvestorImport("staff", input);
    expect(plan.rows[0]?.signedFileNames).toEqual(["Taylor_Subscription.pdf", "Taylor_Side_Letter.pdf"]);
    expect(plan.rows[0]?.signedDocs).toBe(2);
    expect(plan.rows[1]?.signedFileNames).toEqual([]);
    expect(JSON.stringify(plan)).not.toContain("static.wixstatic.com");
    expect(JSON.stringify(state.tables)).toBe(before);
    expect(create).not.toHaveBeenCalled();
  });
  it("previews and creates all 34 in the existing fund, with phones and no tax IDs", async () => {
    const plan = await previewInvestorImport("staff", input);
    expect(plan.rows).toHaveLength(34);
    for (const row of plan.rows) await importInvestor("staff", { ...input, wixId: row.wixId });
    expect(create).toHaveBeenCalledTimes(34);
    for (const [, draft] of create.mock.calls) {
      expect(draft.offeringId).toBe("existing-clear");
      expect(draft.person.phone).toBe("2025550123");
      expect(draft).not.toHaveProperty("taxId");
    }
    expect(state.tables["investor_onboardings"]).toHaveLength(34);
    expect((await previewInvestorImport("staff", input)).rows.every((r) => r.imported)).toBe(true);
  });
  it("loads both emails on a new canonical person", async () => {
    const row = state.tables["wix_investment_staging"]?.[0];
    if (!row) throw new Error("Missing fictional investor fixture");
    row["email"] = "Example0@Example.com, second0@example.com";
    await importInvestor("staff", { ...input, wixId: "source-0" });
    expect(create.mock.calls[0]?.[1].person).toMatchObject({ email: "example0@example.com", secondaryEmail: "second0@example.com" });
    expect((await previewInvestorImport("staff", input)).rows[0]).toMatchObject({ email: "example0@example.com", secondaryEmail: "second0@example.com" });
  });
  it("reuses an exact existing person and matching investing profile", async () => {
    state.tables["persons"] = [{ id: "person-existing", email: "example1@example.com", secondary_email: null, legal_first_name: "Taylor", legal_last_name: "Example1", user_id: null }];
    state.tables["investment_profiles"] = [{ id: "profile-existing", person_id: "person-existing", legal_name: "Taylor Example1", profile_type: "individual" }];
    const row = state.tables["wix_investment_staging"]?.[1];
    if (!row) throw new Error("Missing fictional investor fixture");
    row["email"] = "example1@example.com; copy1@example.com";
    await importInvestor("staff", { ...input, wixId: "source-1" });
    expect(create.mock.calls[0]?.[1]).toMatchObject({ personId: "person-existing", profileId: "profile-existing" });
    expect(create.mock.calls[0]?.[1].person.secondaryEmail).toBe("copy1@example.com");
    expect(state.tables["investor_onboarding_events"]?.[0]?.["detail"]).toMatchObject({ existingPersonReused: true, existingProfileReused: true });
  });
  it("stops ambiguous existing-person matches instead of guessing", async () => {
    state.tables["persons"] = [
      { id: "person-a", email: "example2@example.com", secondary_email: null, legal_first_name: "Taylor", legal_last_name: "Example2", user_id: null },
      { id: "person-b", email: "other@example.com", secondary_email: "example2@example.com", legal_first_name: "Taylor", legal_last_name: "Example2", user_id: null },
    ];
    await expect(importInvestor("staff", { ...input, wixId: "source-2" })).rejects.toThrow(/Review the existing investor matches/);
    expect(create).not.toHaveBeenCalled();
  });
  it("joint row leaves the co-owner's existing email with her and creates the first person separately", async () => {
    state.tables["persons"] = [{ id: "jill", email: "jill@example.com", secondary_email: null, legal_first_name: "Jill", legal_last_name: "Example3", user_id: null }];
    const row = state.tables["wix_investment_staging"]?.[3];
    if (!row) throw new Error("Missing fictional investor fixture");
    row["email"] = "jill@example.com, kyle@example.com";
    row["details"] = { ...(row["details"] ?? {}), firstName: "Kyle, Jill", lastName: "Example3" };
    await importInvestor("staff", { ...input, wixId: "source-3" });
    const arg = create.mock.calls[0]?.[1];
    expect(arg.personId).toBeNull();
    expect(arg.person.email).toBe("kyle@example.com");
    expect(arg.person.secondaryEmail).toBeUndefined();
    expect(arg.profile.type).toBe("joint");
  });
  it("repeat import returns the original onboarding without another creation", async () => {
    const first = await importInvestor("staff", { ...input, wixId: "source-0" });
    const again = await importInvestor("staff", { ...input, wixId: "source-0" });
    expect(again).toMatchObject({ onboardingId: first.onboardingId, alreadyImported: true });
    expect(create).toHaveBeenCalledTimes(1);
  });
  it("retains source evidence and records the $9,000 historical receipt on the investment", async () => {
    await importInvestor("staff", { ...input, wixId: "source-0" });
    expect(state.tables["investor_onboarding_events"]?.[0]?.["detail"]).toEqual({ wixId: "source-0", wixFundId: "wix-clear", commitmentCents: 1000000, receivedCents: 900000, historicalReviewRequired: true });
    expect(state.tables["prior_subscriptions"]).toBeUndefined();
    expect(state.tables["fund_invitations"]).toBeUndefined();
    expect(state.tables["investor_onboardings"]?.[0]).toMatchObject({ funded_amount_cents: 900000, funding_status: "partially_funded", stage: "profile_selected" });
    expect(completeReceipt).toHaveBeenCalledTimes(1);
  });
  it("syncs an already imported investor without creating another person or double counting", async () => {
    state.tables["investor_onboardings"] = [{ id: "old", offering_id: input.offeringId, commitment_amount_cents: 1000000, funded_amount_cents: 500000, funding_status: "partially_funded", stage: "profile_selected" }];
    state.tables["investor_onboarding_events"] = [{ onboarding_id: "old", offering_id: input.offeringId, event: "wix_investor_imported", detail: { wixId: "source-0" } }];
    const first = await importInvestor("staff", { ...input, wixId: "source-0", mode: "receipts" });
    const again = await importInvestor("staff", { ...input, wixId: "source-0", mode: "receipts" });
    expect(first.receivedAppliedCents).toBe(400000);
    expect(again.receivedAppliedCents).toBe(0);
    expect(again.receivedAmountCents).toBe(900000);
    expect(create).not.toHaveBeenCalled();
    expect(completeReceipt).toHaveBeenCalledTimes(2);
  });
  it("copy-only retries leave received amounts unchanged", async () => {
    state.tables["investor_onboardings"] = [{ id: "old", offering_id: input.offeringId, funded_amount_cents: 0 }];
    state.tables["investor_onboarding_events"] = [{ onboarding_id: "old", offering_id: input.offeringId, event: "wix_investor_imported", detail: { wixId: "source-0" } }];
    await importInvestor("staff", { ...input, wixId: "source-0", mode: "copies" });
    expect(state.tables["investor_onboardings"]?.[0]?.["funded_amount_cents"]).toBe(0);
    expect(completeReceipt).not.toHaveBeenCalled();
  });
  it("rechecks fund assignment even when the investor was already imported", async () => {
    state.tables["investor_onboarding_events"] = [{ onboarding_id: "old", offering_id: input.offeringId, event: "wix_investor_imported", detail: { wixId: "source-0" } }];
    state.tables["wix_staging_associations"]?.push({ kind: "investment", wix_id: "source-0", wix_fund_id: "other-wix", created_at: "2026-02-01" });
    await expect(importInvestor("staff", { ...input, wixId: "source-0", mode: "receipts" })).rejects.toThrow("no longer assigned");
    expect(completeReceipt).not.toHaveBeenCalled();
  });
  it("rejects nonstaff before any investor write", async () => {
    state.denied = true;
    await expect(importInvestor("viewer", { ...input, wixId: "source-0" })).rejects.toThrow("Forbidden");
    expect(create).not.toHaveBeenCalled();
  });
  it("rechecks the confirmed target instead of using a stale preview", async () => {
    await expect(importInvestor("staff", { ...input, offeringId: "other-fund", wixId: "source-0" })).rejects.toThrow(/connection changed/);
    expect(create).not.toHaveBeenCalled();
  });
  it("honors investor reassignment and blocks the old fund", async () => {
    state.tables["wix_staging_associations"]?.push({ kind: "investment", wix_id: "source-0", wix_fund_id: "other-wix", offering_id: null, created_at: "2026-02-01" });
    expect((await previewInvestorImport("staff", input)).rows).toHaveLength(33);
    await expect(importInvestor("staff", { ...input, wixId: "source-0" })).rejects.toThrow(/no longer assigned/);
    expect(create).not.toHaveBeenCalled();
  });
  it("does not bypass canonical possible-person review", async () => {
    state.failCreate = true;
    await expect(importInvestor("staff", { ...input, wixId: "source-0" })).rejects.toThrow(/review required/);
    expect(state.tables["investor_onboarding_events"]).toHaveLength(0);
  });
  it("reports a partial save rather than claiming successful receipt", async () => {
    state.failEvents = true;
    await expect(importInvestor("staff", { ...input, wixId: "source-0" })).rejects.toThrow(/investor was saved/);
    expect(state.tables["investor_onboarding_events"]).toHaveLength(0);
  });
  it("old pending migration cannot create a duplicate of the connected fund", async () => {
    state.tables["fund_migration_requests"] = [{ id: "pending-request", source: "wix", source_ref: "wix-clear", fund_name: "Fictional Clearmatrix", status: "pending", requested_by: "different-staff" }];
    state.tables["wix_fund_staging"] = [{ wix_id: "wix-clear", name: "Fictional Clearmatrix", details: {} }];
    await expect(approveRequest("reviewer", { id: "pending-request" })).rejects.toThrow(/already connected/);
    expect(state.tables["offerings"]).toHaveLength(1);
    expect(create).not.toHaveBeenCalled();
  });
});
afterEach(() => vi.unstubAllGlobals());
function taxFixture() {
  const row = state.tables["wix_investment_staging"]?.[0];
  if (!row) throw new Error("Missing fictional source");
  row["details"]["taxDocuments"] = ["wix:document://v1/ugd/tax.pdf/W9_Taylor.pdf", "wix:document://v1/ugd/k1.pdf/2021_K-1.pdf"];
  state.tables["investor_onboardings"] = [{ id: "old", offering_id: input.offeringId, funded_amount_cents: 500000, funding_status: "partially_funded" }];
  state.tables["investor_onboarding_events"] = [{ onboarding_id: "old", offering_id: input.offeringId, event: "wix_investor_imported", detail: { wixId: "source-0" } }];
  const fetchPdf = vi.fn(async () => new Response("%PDF-1.4 fictional tax evidence"));
  vi.stubGlobal("fetch", fetchPdf);
  return fetchPdf;
}
describe("explicit tax-document sync, fictional backend only", () => {
  it("previews tax file names and existing copy status without source URLs", async () => {
    taxFixture();
    const plan = await previewInvestorImport("staff", input);
    expect(plan.rows[0]).toMatchObject({ taxFileNames: ["W9_Taylor.pdf"], taxDocs: 1, taxCopied: false });
    expect(JSON.stringify(plan)).not.toContain("static.wixstatic.com");
    expect(recordPrior).not.toHaveBeenCalled();
  });
  it("copies and reads back one W-9 as evidence, not a certified tax form or a receipt", async () => {
    const fetchPdf = taxFixture();
    const result = await syncTaxDocuments("staff", { ...input, wixId: "source-0" });
    expect(result).toMatchObject({ copied: 1, failed: 0, alreadyPresent: 0, missing: false });
    expect(recordPrior.mock.calls[0]?.[2]).toMatchObject({ fundId: input.offeringId, onboardingId: "old", kind: "tax_form", dateUnconfirmed: true, note: "Copied tax form from Wix (tax.pdf)" });
    expect(fetchPdf).toHaveBeenCalledTimes(1);
    expect(completeReceipt).not.toHaveBeenCalled();
    expect(create).not.toHaveBeenCalled();
    expect(state.tables["investor_onboardings"]?.[0]).toMatchObject({ funded_amount_cents: 500000, funding_status: "partially_funded" });
    expect(state.tables["tax_certifications"]).toBeUndefined();
    expect((await previewInvestorImport("staff", input)).rows[0]?.taxCopied).toBe(true);
  });
  it("retries without duplicating source files or replacing existing evidence", async () => {
    const fetchPdf = taxFixture();
    state.tables["prior_signed_documents"] = [{ id: "existing-tax", onboarding_id: "old", document_kind: "tax_form", note: "Earlier signed tax form" }];
    await syncTaxDocuments("staff", { ...input, wixId: "source-0" });
    expect(await syncTaxDocuments("staff", { ...input, wixId: "source-0" })).toMatchObject({ copied: 0, alreadyPresent: 1 });
    expect(recordPrior).toHaveBeenCalledTimes(1);
    expect(fetchPdf).toHaveBeenCalledTimes(1);
    expect(state.tables["prior_signed_documents"]?.[0]?.["id"]).toBe("existing-tax");
  });
  it("ordinary investor import never copies staged tax documents", async () => {
    taxFixture(); state.tables["investor_onboardings"] = []; state.tables["investor_onboarding_events"] = [];
    await importInvestor("staff", { ...input, wixId: "source-0" });
    expect(recordPrior).not.toHaveBeenCalled(); expect(upload).not.toHaveBeenCalled();
  });
  it("rejects nonstaff before a download or copy", async () => {
    const fetchPdf = taxFixture(); state.denied = true;
    await expect(syncTaxDocuments("viewer", { ...input, wixId: "source-0" })).rejects.toThrow("Forbidden");
    expect(fetchPdf).not.toHaveBeenCalled();
  });
  it("rejects stale fund assignments before a download", async () => {
    const fetchPdf = taxFixture();
    state.tables["wix_staging_associations"]?.push({ kind: "investment", wix_id: "source-0", wix_fund_id: "other", created_at: "2026-02-01" });
    await expect(syncTaxDocuments("staff", { ...input, wixId: "source-0" })).rejects.toThrow("no longer assigned");
    expect(fetchPdf).not.toHaveBeenCalled();
  });
  it("refuses a removed or wrong-fund investment even when the import event remains", async () => {
    const fetchPdf = taxFixture(); const ob = state.tables["investor_onboardings"]?.[0];
    if (!ob) throw new Error("Missing fictional investment"); ob["removed_at"] = "2026-01-01";
    await expect(syncTaxDocuments("staff", { ...input, wixId: "source-0" })).rejects.toThrow("isn't in this fund");
    expect(fetchPdf).not.toHaveBeenCalled();
  });
  it("reports missing forms instead of importing a K-1 as a W-9", async () => {
    taxFixture(); const row = state.tables["wix_investment_staging"]?.[0];
    if (!row) throw new Error("Missing fictional source"); row["details"]["taxDocuments"] = ["wix:document://v1/ugd/k1.pdf/2021_K-1.pdf"];
    expect(await syncTaxDocuments("staff", { ...input, wixId: "source-0" })).toMatchObject({ copied: 0, missing: true });
    expect(upload).not.toHaveBeenCalled();
  });
  it("reports a failed save and leaves it retryable", async () => {
    taxFixture(); recordPrior.mockRejectedValueOnce(new Error("save unavailable"));
    expect(await syncTaxDocuments("staff", { ...input, wixId: "source-0" })).toMatchObject({ copied: 0, failed: 1 });
    expect(remove).not.toHaveBeenCalled();
    expect((await previewInvestorImport("staff", input)).rows[0]?.taxCopied).toBe(false);
    expect(await syncTaxDocuments("staff", { ...input, wixId: "source-0" })).toMatchObject({ copied: 1, failed: 0 });
  });
});

describe("uncertain tax evidence save", () => {
  it("retains a private file if the save throws after inserting a document", async () => {
    taxFixture();
    recordPrior.mockImplementationOnce(async (_db, _user, doc) => {
      state.tables["prior_signed_documents"] = [{ id: "saved-before-error", onboarding_id: doc.onboardingId, note: doc.note }];
      throw new Error("post-save analysis unavailable");
    });
    expect(await syncTaxDocuments("staff", { ...input, wixId: "source-0" })).toMatchObject({ copied: 0, failed: 1 });
    expect(remove).not.toHaveBeenCalled();
    expect(await syncTaxDocuments("staff", { ...input, wixId: "source-0" })).toMatchObject({ copied: 0, alreadyPresent: 1 });
    expect(upload).toHaveBeenCalledTimes(1);
  });
});
