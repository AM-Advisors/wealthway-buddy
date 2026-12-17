import { describe, expect, it } from "vitest";
import { combinePeopleHits, peopleSearchFilter, type PeopleSearchHit } from "./ops-quick-search";

const hit = (id: string, userId: string | null = null): PeopleSearchHit => ({
  id,
  userId,
  name: "Casey Example",
  email: "casey@example.com",
  url: `/ops/people/${userId ?? id}`,
  detail: "Account",
});

describe("shared people search", () => {
  it("matches full names across first and last name columns", () => {
    expect(peopleSearchFilter("Casey Example", ["legal_first_name", "legal_last_name"])).toBe(
      "or(legal_first_name.ilike.%Casey%,legal_last_name.ilike.%Casey%),or(legal_first_name.ilike.%Example%,legal_last_name.ilike.%Example%)",
    );
  });
  it("includes account-only managers, team members and client contacts", () => {
    const groups = [[hit("person")], [hit("manager", "user")], [hit("team")], [hit("contact")]];
    expect(combinePeopleHits(groups).map((p) => p.id)).toEqual([
      "person",
      "manager",
      "team",
      "contact",
    ]);
  });
  it("deduplicates explicit account links but never merges by email", () => {
    expect(
      combinePeopleHits([
        [hit("person", "user")],
        [hit("profile", "user"), hit("other", "other-user")],
        [hit("unclaimed")],
      ]).map((p) => p.id),
    ).toEqual(["person", "other", "unclaimed"]);
  });
  it("keeps a manager's exact recorded destination", () => {
    const manager = {
      ...hit("team"),
      url: "/ops/fund-manager/fund?who=t%3Ateam",
      detail: "Fund manager",
    };
    expect(combinePeopleHits([[manager]])).toEqual([manager]);
  });
  it("removes filter syntax from input", () => {
    expect(peopleSearchFilter("Casey%,()", ["email"])).toBe("or(email.ilike.%Casey%)");
  });
});
