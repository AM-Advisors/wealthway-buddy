/* eslint-disable @typescript-eslint/no-explicit-any */
import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  managerAllowed: false,
  downloads: [] as string[],
  uploads: [] as string[],
  removed: [] as string[],
  reads: 0,
  aiResult: null as any,
}));

vi.mock("@/lib/fund-access.server", () => ({
  fundAccessDb: async () => ({}),
  fundMembershipAllows: async () => state.managerAllowed,
}));
vi.mock("@/lib/prior-doc-signatures.server", () => ({
  analyzePriorDoc: vi.fn(async () => "complete"),
}));
vi.mock("@/lib/investor-onboarding.server", () => ({
  reconcileInvestmentReadiness: vi.fn(async () => null),
}));
vi.mock("@/lib/investor-document-ai.server", () => ({
  readDocumentContentWithAi: vi.fn(async () => {
    state.reads += 1;
    return state.aiResult;
  }),
}));

import { assignFundFileToInvestor, readFundFileForAssignment } from "./prior-signed-documents.server";

function fakeDb(tables: Record<string, any[]>) {
  return {
    from(table: string) {
      let rows = [...(tables[table] ?? [])];
      let inserted: any = null;
      const query: any = {
        select: () => query,
        eq: (key: string, value: unknown) => {
          rows = rows.filter((row) => row[key] === value);
          return query;
        },
        in: (key: string, values: unknown[]) => {
          rows = rows.filter((row) => values.includes(row[key]));
          return query;
        },
        is: (key: string, value: unknown) => {
          rows = rows.filter((row) => (row[key] ?? null) === value);
          return query;
        },
        order: () => query,
        limit: () => query,
        maybeSingle: async () => ({ data: rows[0] ?? null, error: null }),
        single: async () => ({ data: inserted ?? rows[0] ?? null, error: null }),
        insert: (value: any) => {
          inserted = { ...(table === "prior_signed_documents" ? { id: "prior-1" } : {}), ...value };
          (tables[table] ??= []).push(inserted);
          rows = [inserted];
          return query;
        },
        then: (resolve: any, reject: any) =>
          Promise.resolve({ data: rows, error: null }).then(resolve, reject),
      };
      return query;
    },
    storage: {
      from(bucket: string) {
        return {
          download: async (path: string) => {
            state.downloads.push(path);
            return {
              data: new Blob([new Uint8Array([1, 2, 3])], { type: "application/pdf" }),
              error: null,
            };
          },
          createSignedUploadUrl: async (path: string) => ({
            data: { token: "fictional-token", signedUrl: `https://fictional.test/${path}` },
            error: null,
          }),
          uploadToSignedUrl: async (path: string) => {
            state.uploads.push(path);
            return { error: null };
          },
          list: async (_prefix: string, options: { search: string }) => ({
            data: [{ name: options.search }],
            error: null,
          }),
          remove: async (paths: string[]) => {
            state.removed.push(...paths);
            return { error: null };
          },
        };
      },
    },
  };
}

function tables(overrides: Record<string, any[]> = {}) {
  return {
    user_roles: [{ user_id: "staff", role: "admin" }],
    fund_files: [
      {
        id: "file-1",
        offering_id: "fund-1",
        title: "Signed package",
        file_name: "Brett Richards.pdf",
        storage_path: "fund-files/fund-1/original.pdf",
        content_type: "application/pdf",
        status: "signed",
        deleted_at: null,
      },
    ],
    investor_onboardings: [
      { id: "investor-1", offering_id: "fund-1", removed_at: null, executed_snapshot: null },
    ],
    prior_signed_documents: [],
    investor_onboarding_events: [],
    ...overrides,
  };
}

const input = {
  fundId: "fund-1",
  fileId: "file-1",
  onboardingId: "investor-1",
  kind: "subscription_agreement" as const,
  title: "Signed package",
  signedOn: "2026-08-26",
  dateUnconfirmed: true,
};

beforeEach(() => {
  state.managerAllowed = false;
  state.downloads = [];
  state.uploads = [];
  state.removed = [];
  state.reads = 0;
  state.aiResult = {
    document_date: "2026-08-26",
    names: [{ name: "Brett Richards", role: "signer" }],
    signed: true,
  };
});

describe("assign a fund file to an investor", () => {
  it("copies the signed file, links the source and keeps the signed date unconfirmed", async () => {
    const data = tables();
    const result = await assignFundFileToInvestor(fakeDb(data) as any, "staff", input);
    expect(result).toEqual({ id: "prior-1" });
    expect(state.downloads).toEqual(["fund-files/fund-1/original.pdf"]);
    expect(state.uploads).toHaveLength(1);
    expect(data.prior_signed_documents[0]).toMatchObject({
      offering_id: "fund-1",
      onboarding_id: "investor-1",
      source_fund_file_id: "file-1",
      uploaded_by_role: "harmonious",
      signed_on_confirmed: false,
    });
    expect(state.removed).toEqual([]);
  });

  it("rejects a fund manager even when they can use other signed-copy tools", async () => {
    state.managerAllowed = true;
    const data = tables({ user_roles: [] });
    await expect(assignFundFileToInvestor(fakeDb(data) as any, "manager", input)).rejects.toThrow(
      "Only Harmonious staff",
    );
    expect(state.downloads).toEqual([]);
    expect(data.prior_signed_documents).toEqual([]);
  });

  it("blocks assigning the same source file twice", async () => {
    const data = tables({
      prior_signed_documents: [{ id: "already", source_fund_file_id: "file-1" }],
    });
    await expect(assignFundFileToInvestor(fakeDb(data) as any, "staff", input)).rejects.toThrow(
      "already been assigned",
    );
    expect(state.downloads).toEqual([]);
  });

  it("does not assign an unsigned fund document", async () => {
    const data = tables();
    data.fund_files[0]!.status = "draft";
    await expect(assignFundFileToInvestor(fakeDb(data) as any, "staff", input)).rejects.toThrow(
      "Only a signed, stored fund document",
    );
    expect(state.downloads).toEqual([]);
  });

  it("rejects a future date and removes only the unused new copy", async () => {
    const data = tables();
    await expect(
      assignFundFileToInvestor(fakeDb(data) as any, "staff", { ...input, signedOn: "2999-01-01" }),
    ).rejects.toThrow("can't be in the future");
    expect(state.removed).toHaveLength(1);
    expect(data.prior_signed_documents).toEqual([]);
  });
});

describe("read a fund file before assignment", () => {
  it("returns the printed signing date and names without creating an investor record", async () => {
    const data = tables();
    const result = await readFundFileForAssignment(fakeDb(data) as any, "staff", { fundId: "fund-1", fileId: "file-1" });
    expect(result).toEqual({
      documentDate: "2026-08-26",
      names: [{ name: "Brett Richards", role: "signer" }],
      signed: true,
    });
    expect(state.downloads).toEqual(["fund-files/fund-1/original.pdf"]);
    expect(state.reads).toBe(1);
    expect(data.prior_signed_documents).toEqual([]);
    expect(data.investor_onboarding_events).toEqual([]);
  });

  it("does not read a file for a fund manager without staff assignment rights", async () => {
    state.managerAllowed = true;
    const data = tables({ user_roles: [] });
    await expect(readFundFileForAssignment(fakeDb(data) as any, "manager", { fundId: "fund-1", fileId: "file-1" })).rejects.toThrow(
      "Only Harmonious staff",
    );
    expect(state.downloads).toEqual([]);
    expect(state.reads).toBe(0);
  });

  it("leaves an unreadable or future date empty rather than guessing", async () => {
    state.aiResult = { document_date: "2999-01-01", names: [], signed: null };
    const result = await readFundFileForAssignment(fakeDb(tables()) as any, "staff", { fundId: "fund-1", fileId: "file-1" });
    expect(result.documentDate).toBeNull();
  });
});
