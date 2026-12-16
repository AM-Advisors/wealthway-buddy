import { describe, expect, it } from "vitest";
import {
  classAgreementLines,
  classSendCheck,
  classSigningApplies,
  classSigningComplete,
  fundSignCompletesAll,
  parseClassSigningMode,
  type ClassAgreementRow,
} from "@/lib/class-agreements";

const parts = [
  { classKey: "a", amountCents: 5_000_000 },
  { classKey: "b", amountCents: 5_000_000 },
];
const name = (k: string) => (k === "a" ? "Series A-1" : "Series B");
const row = (o: Partial<ClassAgreementRow>): ClassAgreementRow => ({
  id: "1",
  classKey: "a",
  className: "Series A-1",
  amountCents: 5_000_000,
  status: "sent",
  sentAt: "2026-12-16T00:00:00Z",
  signedAt: null,
  signerName: null,
  fundSignedAt: null,
  fundSignerName: null,
  ...o,
});
const signed = (o: Partial<ClassAgreementRow>) =>
  row({ status: "signed", signedAt: "2026-12-16T01:00:00Z", signerName: "Mark Sorrell", ...o });

describe("the fund's choice for investors in more than one class", () => {
  it("signs once for the whole investment unless the fund chose per class", () => {
    expect(parseClassSigningMode(null)).toBe("overall");
    expect(parseClassSigningMode("per_class")).toBe("per_class");
    expect(
      classSigningApplies({ mode: null, hasMultipleClasses: true, partCount: 2, snapshot: null }),
    ).toBe(false);
    expect(
      classSigningApplies({
        mode: "overall",
        hasMultipleClasses: true,
        partCount: 2,
        snapshot: null,
      }),
    ).toBe(false);
    expect(
      classSigningApplies({
        mode: "per_class",
        hasMultipleClasses: true,
        partCount: 2,
        snapshot: null,
      }),
    ).toBe(true);
  });
  it("applies per-class signing only to an investment divided between classes", () => {
    expect(
      classSigningApplies({
        mode: "per_class",
        hasMultipleClasses: true,
        partCount: 0,
        snapshot: null,
      }),
    ).toBe(false);
    expect(
      classSigningApplies({
        mode: "per_class",
        hasMultipleClasses: false,
        partCount: 2,
        snapshot: null,
      }),
    ).toBe(false);
  });
  it("a submitted investment keeps the way it was signed", () => {
    expect(
      classSigningApplies({
        mode: "per_class",
        hasMultipleClasses: true,
        partCount: 2,
        snapshot: { signedAt: "x" },
      }),
    ).toBe(false);
    expect(
      classSigningApplies({
        mode: "overall",
        hasMultipleClasses: true,
        partCount: 2,
        snapshot: { signingMethod: "class_agreements" },
      }),
    ).toBe(true);
  });
});

describe("each class has its own agreement and signed status", () => {
  it("shows one line per class with its own status", () => {
    const lines = classAgreementLines(
      parts,
      [signed({}), row({ id: "2", classKey: "b", className: "Series B" })],
      name,
    );
    expect(lines.map((l) => [l.className, l.state])).toEqual([
      ["Series A-1", "signed"],
      ["Series B", "sent"],
    ]);
  });
  it("is complete only when the investor signed every class", () => {
    expect(classSigningComplete(classAgreementLines(parts, [signed({})], name))).toBe(false);
    expect(
      classSigningComplete(
        classAgreementLines(parts, [signed({}), row({ id: "2", classKey: "b" })], name),
      ),
    ).toBe(false);
    expect(
      classSigningComplete(
        classAgreementLines(parts, [signed({}), signed({ id: "2", classKey: "b" })], name),
      ),
    ).toBe(true);
  });
  it("a signature for an earlier amount does not count for the new amount", () => {
    const lines = classAgreementLines(
      parts,
      [signed({ amountCents: 4_000_000 }), signed({ id: "2", classKey: "b" })],
      name,
    );
    expect(lines[0]!.state).toBe("amount_changed");
    expect(classSigningComplete(lines)).toBe(false);
  });
  it("ignores withdrawn and replaced agreements", () => {
    const lines = classAgreementLines(
      parts,
      [row({ status: "withdrawn" }), signed({ id: "3", status: "replaced" })],
      name,
    );
    expect(lines[0]!.state).toBe("not_sent");
  });
});

describe("sending a class agreement", () => {
  const lines = (rows: ClassAgreementRow[]) => classAgreementLines(parts, rows, name);
  it("sends a first agreement and sends an unsigned one again", () => {
    expect(classSendCheck(lines([])[0], true)).toEqual({ ok: true, replace: "none" });
    expect(classSendCheck(lines([row({})])[0], true)).toEqual({ ok: true, replace: "resend" });
  });
  it("never sends again once signed for the same amount", () => {
    expect(classSendCheck(lines([signed({})])[0], true).ok).toBe(false);
  });
  it("keeps a signed agreement as history when the amount changed", () => {
    expect(classSendCheck(lines([signed({ amountCents: 1 })])[0], true)).toEqual({
      ok: true,
      replace: "replace",
    });
    expect(classSendCheck(lines([row({ amountCents: 1 })])[0], true)).toEqual({
      ok: true,
      replace: "withdraw",
    });
  });
  it("refuses when the class amounts no longer add up or the class is not the investor's", () => {
    expect(classSendCheck(lines([])[0], false).ok).toBe(false);
    expect(classSendCheck(undefined, true).ok).toBe(false);
  });
});

describe("the fund's signature", () => {
  it("the last class the fund signs completes the approval", () => {
    const one = classAgreementLines(parts, [signed({}), signed({ id: "2", classKey: "b" })], name);
    expect(fundSignCompletesAll(one, "a")).toBe(false);
    const last = classAgreementLines(
      parts,
      [signed({ fundSignedAt: "2026-12-17T00:00:00Z" }), signed({ id: "2", classKey: "b" })],
      name,
    );
    expect(fundSignCompletesAll(last, "b")).toBe(true);
  });
});
