/** Pure rules for emailing a saved amendment to the people who must sign it. One email per signer, never a bulk send. */
export const AMENDMENT_KINDS = ["date", "party", "amount"] as const;
export type AmendmentKind = (typeof AMENDMENT_KINDS)[number];
export const AMENDMENT_TITLE: Record<AmendmentKind, string> = {
  date: "Subscription agreement date amendment",
  party: "Subscription agreement party amendment",
  amount: "Subscription agreement amount amendment",
};
export type AmendmentEmailLog = { signerKey: string; outcome: string; at: string };
export type AmendmentEmailDecision = "send" | "already_sent" | "sent_today" | "no_email" | "already_signed";

export function amendmentEmailDecision(input: { email: string | null; alreadySigned: boolean; resend: boolean; priorSentAt: string[]; now?: Date }): AmendmentEmailDecision {
  if (input.alreadySigned) return "already_signed";
  if (!input.email?.trim()) return "no_email";
  const sent = input.priorSentAt.map((at) => Date.parse(at)).filter(Number.isFinite).sort((a, b) => b - a);
  if (!sent.length) return "send";
  if (!input.resend) return "already_sent";
  return (input.now ?? new Date()).getTime() - sent[0]! < 24 * 60 * 60 * 1000 ? "sent_today" : "send";
}

export const AMENDMENT_EMAIL_SKIP: Record<Exclude<AmendmentEmailDecision, "send">, string> = {
  already_sent: "Already emailed",
  sent_today: "Emailed in the last day",
  no_email: "No email on file",
  already_signed: "Already signed",
};
