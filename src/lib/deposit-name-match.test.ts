import { describe, expect, it } from "vitest";
import { depositNamesInvestor } from "./deposit-name-match";

describe("depositNamesInvestor", () => {
  it("matches a trust deposit to the investor's name", () => expect(depositNamesInvestor("GREGORY ROUSSEAU TRUST", ["Gregory Rousseau"])).toBe(true));
  it("matches a plan deposit with extra words", () => expect(depositNamesInvestor("MANPREET GILL DESIGNATED BENE PLAN/", ["Manpreet Gill"])).toBe(true));
  it("does not match a different person", () => expect(depositNamesInvestor("RINGBERG, LLC", ["Kwity Paye"])).toBe(false));
  it("needs every name word, not just one", () => expect(depositNamesInvestor("GREGORY SMITH", ["Gregory Rousseau"])).toBe(false));
});
