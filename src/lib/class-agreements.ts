/**
 * Signing for an investor who is in more than one class of a fund. The fund
 * chooses: one agreement for the whole investment with the amounts assigned to
 * each class, or a separate agreement for each class. Pure rules shared by the
 * Sign step, the investor's record and the investor's own page.
 */
import type { ClassPart } from "@/lib/class-split";

export const CLASS_SIGNING_MODES = ["overall", "per_class"] as const;
export type ClassSigningMode = (typeof CLASS_SIGNING_MODES)[number];
export const CLASS_SIGNING_LABELS: Record<ClassSigningMode, { title: string; detail: string }> = {
  overall: {
    title: "One agreement for the whole investment",
    detail:
      "The investor signs once for the total. The amount in each class is assigned on the investor's record.",
  },
  per_class: {
    title: "A separate agreement for each class",
    detail:
      "Each class has its own agreement, sent and signed on its own, for the amount in that class.",
  },
};
/** A fund with no saved choice signs once for the whole investment. */
export function parseClassSigningMode(v: unknown): ClassSigningMode {
  return v === "per_class" ? "per_class" : "overall";
}

/** Marker kept on the submitted record so a later change of the fund's setting never reopens it. */
export const CLASS_SIGNING_METHOD = "class_agreements";

export const CLASS_INVESTOR_STATEMENT = (agreement: string, className: string, amount: string) =>
  `I have read the ${agreement} and agree to it for ${amount} in ${className}. Typing my full legal name is my signature and has the same effect as signing on paper.`;
export const CLASS_FUND_STATEMENT = (agreement: string, className: string, amount: string) =>
  `On behalf of the fund, I accept this investor's subscription of ${amount} in ${className} on the terms of the ${agreement}. Typing my full name is my signature and has the same effect as signing on paper.`;

export type ClassAgreementRow = {
  id: string;
  classKey: string;
  className: string;
  amountCents: number;
  status: string;
  sentAt: string | null;
  signedAt: string | null;
  signerName: string | null;
  fundSignedAt: string | null;
  fundSignerName: string | null;
};
export type ClassAgreementState =
  "not_sent" | "sent" | "signed" | "fully_signed" | "amount_changed";
export type ClassAgreementLine = {
  classKey: string;
  className: string;
  amountCents: number;
  state: ClassAgreementState;
  agreement: ClassAgreementRow | null;
};

export const CLASS_AGREEMENT_STATE_LABEL: Record<ClassAgreementState, string> = {
  not_sent: "Not sent yet",
  sent: "Sent, waiting for the investor",
  signed: "Signed by the investor",
  fully_signed: "Signed by the investor and the fund",
  amount_changed: "Amount changed, send a new agreement",
};

const live = (r: ClassAgreementRow) => r.status === "sent" || r.status === "signed";

/** One line per class the investor is in, with that class's own agreement and status. */
export function classAgreementLines(
  parts: ClassPart[],
  rows: ClassAgreementRow[],
  nameOf: (key: string) => string,
): ClassAgreementLine[] {
  return parts.map((p) => {
    const agreement = rows.find((r) => live(r) && r.classKey === p.classKey) ?? null;
    let state: ClassAgreementState = "not_sent";
    if (agreement) {
      if (agreement.amountCents !== p.amountCents) state = "amount_changed";
      else if (agreement.status === "sent") state = "sent";
      else state = agreement.fundSignedAt ? "fully_signed" : "signed";
    }
    return {
      classKey: p.classKey,
      className: agreement && state !== "amount_changed" ? agreement.className : nameOf(p.classKey),
      amountCents: p.amountCents,
      state,
      agreement,
    };
  });
}

/** Every class signed by the investor for its current amount. One signed class never stands in for another. */
export function classSigningComplete(lines: ClassAgreementLine[]): boolean {
  return (
    lines.length >= 2 && lines.every((l) => l.state === "signed" || l.state === "fully_signed")
  );
}

/**
 * Whether this investment signs class by class. A submitted investment keeps the way it was signed;
 * otherwise the fund's choice applies only to an investment already divided between classes.
 */
export function classSigningApplies(input: {
  mode: unknown;
  hasMultipleClasses: boolean;
  partCount: number;
  snapshot: unknown;
}): boolean {
  if (input.snapshot && typeof input.snapshot === "object")
    return (input.snapshot as Record<string, unknown>)["signingMethod"] === CLASS_SIGNING_METHOD;
  return (
    parseClassSigningMode(input.mode) === "per_class" &&
    input.hasMultipleClasses &&
    input.partCount >= 2
  );
}

export type ClassSendCheck =
  { ok: true; replace: "none" | "withdraw" | "replace" | "resend" } | { ok: false; error: string };
/** What sending a class's agreement does to the one already on file. A signed agreement for the same amount is never sent again. */
export function classSendCheck(
  line: ClassAgreementLine | undefined,
  splitAddsUp: boolean,
): ClassSendCheck {
  if (!line) return { ok: false, error: "This investor is not in that class." };
  if (!splitAddsUp)
    return {
      ok: false,
      error:
        "The class amounts no longer add up to the investment amount. Correct them before sending an agreement.",
    };
  if (line.state === "not_sent") return { ok: true, replace: "none" };
  if (line.state === "sent") return { ok: true, replace: "resend" };
  if (line.state === "amount_changed")
    return { ok: true, replace: line.agreement?.status === "signed" ? "replace" : "withdraw" };
  return { ok: false, error: "This class's agreement is already signed for this amount." };
}

/** The fund's last signature is also the approval, so it runs the usual approval checks first. */
export function fundSignCompletesAll(lines: ClassAgreementLine[], classKey: string): boolean {
  return lines.every((l) =>
    l.classKey === classKey ? l.state === "signed" : l.state === "fully_signed",
  );
}
