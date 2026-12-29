import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  staff: new Set<string>(["staff-1"]),
  managerFunds: new Map<string, Set<string>>([["mgr-1", new Set(["fund-1"])]]),
  instructions: [] as any[],
  onboardings: [] as any[],
  uploads: [] as { bucket: string; path: string; contentType: string }[],
  signedPaths: [] as string[],
}));

vi.mock("@/integrations/supabase/client.server", () => ({
  supabaseAdmin: {
    storage: {
      from(bucket: string) {
        return {
          upload: async (path: string, _bytes: Buffer, opts: any) => {
            state.uploads.push({ bucket, path, contentType: opts?.contentType ?? "" });
            return { data: { path }, error: null };
          },
          createSignedUrl: async (path: string) => {
            state.signedPaths.push(path);
            return { data: { signedUrl: `https://signed.example.test/${encodeURIComponent(path)}` }, error: null };
          },
        };
      },
    },
    from(table: string) {
      const rowsFor = () =>
        table === "investor_payment_instructions" ? state.instructions
          : table === "investor_onboardings" ? state.onboardings
            : table === "user_roles" ? [...state.staff].map((u) => ({ user_id: u, role: "admin" }))
              : [];
      let rows = [...rowsFor()];
      let op: "read" | "insert" = "read";
      let payload: any = null;
      const run = () => {
        if (op === "insert") {
          const row = { id: `inst-${state.instructions.length + 1}`, ...payload };
          if (table === "investor_payment_instructions") state.instructions.push(row);
          return { data: [row], error: null };
        }
        return { data: rows, error: null };
      };
      const q: any = {
        select: () => q,
        eq: (k: string, v: any) => { rows = rows.filter((r) => r[k] === v); return q; },
        is: (k: string, v: any) => { rows = rows.filter((r) => (r[k] ?? null) === v); return q; },
        order: () => q,
        limit: () => q,
        insert: (v: any) => { op = "insert"; payload = v; return q; },
        maybeSingle: async () => ({ data: run().data[0] ?? null, error: null }),
        single: async () => ({ data: run().data[0] ?? null, error: null }),
        then: (res: (v: any) => void) => Promise.resolve(run()).then(res),
      };
      return q;
    },
  },
}));

vi.mock("@/lib/fund-access.server", () => ({
  fundAccessDb: async () => ({}),
  exactManagerFundIds: async (_db: any, userId: string) => [...(state.managerFunds.get(userId) ?? [])],
  fundMembershipAllows: async (_db: any, userId: string, offeringId: string) =>
    state.managerFunds.get(userId)?.has(offeringId) ?? false,
}));

import { maskedInstruction, payoutInstructionDocumentUrl, requestPaymentInstruction, validateInstructionDocument } from "./distributions.server";

beforeEach(() => {
  state.instructions = [];
  state.onboardings = [{ id: "ob-1", offering_id: "fund-1", investor_user_id: "inv-1", investment_profile_id: "prof-1", removed_at: null, merged_into_onboarding_id: null }];
  state.uploads = [];
  state.signedPaths = [];
});

describe("official bank wire instructions upload", () => {
  it("validates file type, non-empty content and 15 MB size limit", () => {
    const ok = validateInstructionDocument({ fileName: "Chase Wire Letter.pdf", contentType: "application/pdf", base64: Buffer.from("%PDF-1.4 sample").toString("base64") });
    expect(ok.safeName).toBe("Chase Wire Letter.pdf");
    expect(ok.contentType).toBe("application/pdf");
    expect(() => validateInstructionDocument({ fileName: "script.html", contentType: "text/html", base64: Buffer.from("<html/>").toString("base64") })).toThrow(/PDF or image/);
    expect(() => validateInstructionDocument({ fileName: "empty.pdf", contentType: "application/pdf", base64: "" })).toThrow(/empty/);
    expect(() => validateInstructionDocument({ fileName: "huge.pdf", contentType: "application/pdf", base64: Buffer.alloc(15 * 1024 * 1024 + 1).toString("base64") })).toThrow(/15 MB/);
  });

  it("uploads the bank letter privately, saves metadata and restricts signed URL access", async () => {
    const res = await requestPaymentInstruction("mgr-1", {
      onboardingId: "ob-1",
      offeringId: "fund-1",
      destination: { method: "wire", beneficiaryName: "Jordan Example", bankName: "Fictional Bank", accountNumber: "1234567890", routingNumber: "021000021", country: "US", currency: "USD" },
      instructionDocument: { fileName: "wire-letter.pdf", contentType: "application/pdf", base64: Buffer.from("%PDF-1.4 wire").toString("base64") },
    });
    expect(state.uploads).toHaveLength(1);
    expect(state.uploads[0]).toMatchObject({ bucket: "payment-documents", contentType: "application/pdf" });
    expect(state.uploads[0]!.path).toMatch(/^payout-instructions\/inv-1\/.*\/wire-letter\.pdf$/);
    expect(res.instruction).toMatchObject({ hasDocument: true, documentName: "wire-letter.pdf" });
    expect(maskedInstruction({ id: "x", instruction_document_path: null })?.hasDocument).toBe(false);

    const instId = state.instructions[0]!.id;
    await expect(payoutInstructionDocumentUrl("inv-1", instId)).resolves.toMatchObject({ fileName: "wire-letter.pdf" });
    await expect(payoutInstructionDocumentUrl("mgr-1", instId)).resolves.toMatchObject({ fileName: "wire-letter.pdf" });
    await expect(payoutInstructionDocumentUrl("staff-1", instId)).resolves.toMatchObject({ fileName: "wire-letter.pdf" });
    await expect(payoutInstructionDocumentUrl("other-user", instId)).rejects.toThrow(/do not have access/);
  });
});