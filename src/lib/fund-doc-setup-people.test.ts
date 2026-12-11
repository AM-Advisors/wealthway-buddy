import { describe, expect, it } from "vitest";
import { filingTargetFor, fundField } from "./fund-doc-extract-model";
import { signatoryEmailFor } from "./fund-doc-extract.server";

describe("reader fills signatory, client and bank statements", () => {
  it("signatory and client are approvable suggestions, not reference-only", () => {
    expect(fundField("signatoryName")?.target).toBe("signatory");
    expect(fundField("clientName")?.target).toBe("client");
  });
  it("bank statements file under Money → Bank statements", () => {
    expect(filingTargetFor("bank_statement").kind).toBe("statement");
  });
  it("Harmonious staff emails are refused as signatory or client contact", () => {
    expect(() => signatoryEmailFor("jenner@harmonious.co")).toThrow();
    expect(signatoryEmailFor(" Tom@Fund.com ")).toBe("tom@fund.com");
    expect(signatoryEmailFor("not an email")).toBeNull();
  });
});
