import { describe, expect, it } from "vitest";
import { canSignFundMigrationAgreement, policiesVisibleTo } from "./policy-access.server";

function fakeDb(tables: Record<string, any[]>) {
  return {
    from(table: string) {
      let rows = [...(tables[table] ?? [])];
      const q: any = {
        select: () => q,
        eq: (column: string, value: unknown) => {
          rows = rows.filter((row) => column === "persons.user_id" ? row.persons?.user_id === value : row[column] === value);
          return q;
        },
        in: (column: string, values: unknown[]) => {
          rows = rows.filter((row) => values.includes(row[column]));
          return q;
        },
        then: (resolve: (value: unknown) => unknown, reject: (reason: unknown) => unknown) =>
          Promise.resolve({ data: rows, error: null }).then(resolve, reject),
      };
      return q;
    },
  };
}

describe("fund migration agreement access", () => {
  it("allows an assigned manager who is an active signatory on the same fund", async () => {
    const db = fakeDb({
      fund_managers: [{ user_id: "manager", offering_id: "fund-a" }],
    });
    const signatoryDb = fakeDb({
      fund_signatories: [{ offering_id: "fund-a", status: "active", persons: { user_id: "manager" } }],
    });
    await expect(canSignFundMigrationAgreement(db, "manager", signatoryDb)).resolves.toBe(true);
  });

  it("does not allow a manager without active signing authority", async () => {
    const db = fakeDb({
      fund_managers: [{ user_id: "manager", offering_id: "fund-a" }],
      fund_signatories: [{ offering_id: "fund-a", status: "removed", persons: { user_id: "manager" } }],
    });
    await expect(canSignFundMigrationAgreement(db, "manager")).resolves.toBe(false);
  });

  it("does not allow a signatory who is not the fund manager", async () => {
    const db = fakeDb({
      fund_managers: [],
      fund_signatories: [{ offering_id: "fund-a", status: "active", persons: { user_id: "signer" } }],
    });
    await expect(canSignFundMigrationAgreement(db, "signer")).resolves.toBe(false);
  });

  it("does not combine management of one fund with signing authority on another", async () => {
    const db = fakeDb({
      fund_managers: [{ user_id: "manager", offering_id: "fund-a" }],
      fund_signatories: [{ offering_id: "fund-b", status: "active", persons: { user_id: "manager" } }],
    });
    await expect(canSignFundMigrationAgreement(db, "manager")).resolves.toBe(false);
  });

  it("removes the migration document from everyone else while keeping general policies", () => {
    const documents = [{ kind: "privacy" }, { kind: "migration" }];
    expect(policiesVisibleTo(documents, false)).toEqual([{ kind: "privacy" }]);
    expect(policiesVisibleTo(documents, true)).toEqual(documents);
  });
});
