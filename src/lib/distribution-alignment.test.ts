import { describe, expect, it } from "vitest";
import { alignedName, investingPartyName, beneficiaryDiffers, checksForPerson, onlyPersonFor, sameNamedPerson } from "./distribution-alignment";
import { identityEvidenceWithLoginCheck } from "./distribution-info-request";

const now = new Date("2026-12-30T12:00:00Z");

describe("one identity answer for the investor record and the distribution", () => {
  it("counts an approved check saved under the investor's own login", () => {
    const checks = [{ person_id: null, user_id: "u1", status: "approved", created_at: "2026-12-27T00:00:00Z" }];
    expect(checksForPerson(checks, "p1", null)).toHaveLength(0);
    const mine = checksForPerson(checks, "p1", "u1");
    expect(identityEvidenceWithLoginCheck("unknown", mine, now)).toBe("clear");
  });
  it("counts a check attached to the person record", () => {
    expect(checksForPerson([{ person_id: "p1", user_id: "other", status: "approved" }], "p1", null)).toHaveLength(1);
  });
  it("never borrows another person's check from a shared login", () => {
    expect(checksForPerson([{ person_id: "p2", user_id: "u1", status: "approved" }], "p1", "u1")).toHaveLength(0);
  });
  it("never skips a later declined check to reach an older approval", () => {
    const checks = [
      { person_id: null, user_id: "u1", status: "declined", created_at: "2026-12-29T00:00:00Z" },
      { person_id: "p1", user_id: "u1", status: "approved", created_at: "2026-12-20T00:00:00Z" },
    ];
    expect(identityEvidenceWithLoginCheck("unknown", checksForPerson(checks, "p1", "u1"), now)).toBe("unknown");
  });
});

describe("one name for the investor record and the distribution", () => {
  it("shows an individual's approved ID name and keeps the stored name as the account name", () => {
    expect(alignedName("Albert Goldrich", "Albert Tyler Goldich", "individual")).toEqual({ name: "Albert Tyler Goldich", accountName: "Albert Goldrich" });
  });
  it("keeps a company, trust, joint or retirement account under its own name", () => {
    for (const type of ["llc", "trust", "joint", "ira", "partnership", null]) {
      expect(alignedName("Barnbridge Family LP", "Ethan M Stoll", type)).toEqual({ name: "Barnbridge Family LP", accountName: null });
    }
  });
  it("keeps the stored name when no approved ID name exists", () => {
    expect(alignedName("Adam Patten", null, "individual")).toEqual({ name: "Adam Patten", accountName: null });
    expect(alignedName("adam patten", "Adam Patten", "individual").accountName).toBeNull();
  });
});

describe("bank account holder compared with the investor", () => {
  it("flags a holder that is someone else", () => {
    expect(beneficiaryDiffers("Goldich Management Services LTD.", ["Albert Goldrich", "Albert Tyler Goldich"])).toBe(true);
  });
  it("accepts middle names, short forms and one holder of a joint account", () => {
    expect(beneficiaryDiffers("Jeffrey W Chase", ["Jeff Chase"])).toBe(false);
    expect(beneficiaryDiffers("Audrey Echt", ["Drs. Audrey Echt and Bradley Hammer"])).toBe(false);
    expect(beneficiaryDiffers("Kylasoan LLC", ["Kylasoan, LLC"])).toBe(false);
    expect(sameNamedPerson("Luther Keith Grasty", "Keith Grasty")).toBe(false);
  });
  it("says nothing when there is no holder name or no investor name", () => {
    expect(beneficiaryDiffers("", ["Adam Patten"])).toBe(false);
    expect(beneficiaryDiffers("Adam Patten", [null, ""])).toBe(false);
  });
});

describe("attaching an approved check to the login's person", () => {
  it("attaches only when the login has exactly one live person record", () => {
    expect(onlyPersonFor([{ id: "p1" }])).toBe("p1");
    expect(onlyPersonFor([{ id: "p1" }, { id: "p2", merged_into_person_id: "p1" }])).toBe("p1");
    expect(onlyPersonFor([{ id: "p1" }, { id: "p2" }])).toBeNull();
    expect(onlyPersonFor([])).toBeNull();
  });
});

describe("one name for the investing party", () => {
  it("shows a company's legal name on its distribution line, ignoring punctuation differences", () => {
    expect(alignedName("Asa Family Investments LP", "Harvey Castro", "partnership", "Asa Family Investments, L.P.")).toEqual({ name: "Asa Family Investments, L.P.", accountName: null });
    expect(alignedName("Old Name LLC", null, "llc", "New Name LLC")).toEqual({ name: "New Name LLC", accountName: "Old Name LLC" });
  });
  it("lists a company by its legal name with the contact person, and an individual by their own name", () => {
    expect(investingPartyName({ profileType: "partnership", legalName: "Asa Family Investments, L.P.", personName: "Harvey Castro" })).toEqual({ name: "Asa Family Investments, L.P.", contact: "Harvey Castro" });
    expect(investingPartyName({ profileType: "individual", legalName: "J. Chase", personName: "Jeff Chase" })).toEqual({ name: "Jeff Chase", contact: null });
  });
});
