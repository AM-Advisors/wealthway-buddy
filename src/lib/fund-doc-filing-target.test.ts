import { describe, expect, it } from "vitest";
import { filingTargetFor } from "./fund-doc-extract-model";

describe("filingTargetFor", () => {
  it("routes each document to its home", () => {
    expect(filingTargetFor("ppm")).toMatchObject({ kind: "documents", category: "ppm" });
    expect(filingTargetFor("questionnaire")).toMatchObject({ kind: "documents", category: "other" });
    expect(filingTargetFor("formation_certificate").kind).toBe("formation");
    expect(filingTargetFor("ein_letter")).toMatchObject({ kind: "restricted", docType: "ein_letter" });
    expect(filingTargetFor("ss4")).toMatchObject({ kind: "restricted", docType: "ss4" });
    expect(filingTargetFor("wire_instructions")).toMatchObject({ kind: "restricted", tab: "money" });
    for (const k of ["form_d", "form_id", "blue_sky_notice"] as const) expect(filingTargetFor(k).kind).toBe("compliance");
    expect(filingTargetFor("other")).toMatchObject({ kind: "documents", category: "other" });
  });
});
