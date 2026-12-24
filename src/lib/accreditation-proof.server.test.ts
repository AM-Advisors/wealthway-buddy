import { describe, expect, it } from "vitest";

import { assertApplication506cProof } from "@/lib/accreditation-review.server";

function records(onboardingIds: string[], acceptedProofIds: string[]) {
  const reads: string[] = [];
  return {
    reads,
    from(table: string) {
      reads.push(table);
      const rows = table === "investor_onboardings" ? onboardingIds : acceptedProofIds;
      const query = {
        select: () => query,
        eq: () => query,
        in: () => query,
        limit: async () => ({ data: rows.map((id) => ({ id })), error: null }),
      };
      return query;
    },
  };
}

function database(regType: string, proofIds: string[]) {
  const reads: string[] = [];
  return {
    reads,
    from(table: string) {
      reads.push(table);
      const query = {
        select: () => query,
        eq: () => query,
        maybeSingle: async () => ({ data: { reg_type: regType }, error: null }),
        limit: async () => ({ data: proofIds.map((id) => ({ id })), error: null }),
      };
      return query;
    },
  };
}

describe("legacy 506(c) proof gate", () => {
  it("does not add a proof requirement to other fund types", async () => {
    const db = database("506b", []);
    await expect(assertApplication506cProof(db, "application", "offering")).resolves.toBeUndefined();
    expect(db.reads).toEqual(["offerings"]);
  });

  it("refuses a 506(c) approval status with no proof", async () => {
    const db = database("506c", []);
    await expect(assertApplication506cProof(db, "application", "offering", records(["onboarding"], []))).rejects.toThrow(/proof is required/i);
  });

  it("allows a 506(c) application whose reviewed proof is on the investor's record", async () => {
    const db = database("506c", []);
    const recordDb = records(["onboarding"], ["accepted-proof"]);
    await expect(assertApplication506cProof(db, "application", "offering", recordDb)).resolves.toBeUndefined();
    expect(recordDb.reads).toEqual(["investor_onboardings", "investor_documents"]);
  });

  it("refuses when the application has no linked investment record", async () => {
    const db = database("506c", []);
    await expect(assertApplication506cProof(db, "application", "offering", records([], ["other-investor-proof"]))).rejects.toThrow(/proof is required/i);
  });

  it("allows a 506(c) application with proof", async () => {
    const db = database("506c", ["proof"]);
    await expect(assertApplication506cProof(db, "application", "offering")).resolves.toBeUndefined();
  });
});
