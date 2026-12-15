/**
 * Commitment changes and the Subscription Agreement. Pure rules shared by the
 * investor record save, the agreement record views and the PDFs. A signed copy
 * is never rewritten: each change is an append-only entry beside it.
 */
export const AMOUNT_FIELDS = ["requested_amount_cents", "commitment_amount_cents", "accepted_amount_cents"] as const;

export function amountFieldsChanged(changed: Record<string, unknown>): boolean {
  return AMOUNT_FIELDS.some((f) => f in changed);
}

/** After signing or funding, Harmonious must say why an amount changed. Null when the save may go ahead. */
export function amountReasonProblem(input: { isStaff: boolean; windowOpen: boolean; amountChanged: boolean; reason?: string | null | undefined }): string | null {
  if (!input.isStaff || !input.amountChanged || input.windowOpen) return null;
  return String(input.reason ?? "").trim().length >= 3 ? null : "Add a short reason for the amount change. This investor has already signed or sent money, so the reason is kept with their Subscription Agreement.";
}

export function isSubscriptionAgreementCategory(category: unknown): boolean {
  return String(category ?? "").toLowerCase().includes("subscription");
}

export const usdCents = (cents: number | null | undefined) =>
  cents == null ? "Not recorded" : new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(Number(cents) / 100);

export type CommitmentUpdateView = {
  id: string; previousCents: number | null; newCents: number; at: string;
  agreementTitle: string | null; agreementSigned: boolean; reason: string | null;
};

/** One line for lists. Never names the staff member. */
export function commitmentUpdateLine(u: Pick<CommitmentUpdateView, "newCents" | "at">): string {
  return `Commitment updated to ${usdCents(u.newCents)} on ${new Date(u.at).toLocaleDateString("en-US", { timeZone: "America/Chicago" })}`;
}

/** Investors see only changes made after they signed, without the internal reason. */
export function commitmentUpdatesFor(rows: CommitmentUpdateView[], audience: "investor" | "team"): CommitmentUpdateView[] {
  return audience === "team" ? rows : rows.filter((r) => r.agreementSigned).map((r) => ({ ...r, reason: null }));
}

export const SUBSCRIPTION_SIGNING_METHODS = ["questionnaire", "signing_window"] as const;
export type SubscriptionSigningMethod = (typeof SUBSCRIPTION_SIGNING_METHODS)[number];
export const SUBSCRIPTION_SIGNING_LABELS: Record<SubscriptionSigningMethod, { title: string; detail: string }> = {
  questionnaire: { title: "In the questionnaire and final step", detail: "Investors sign with the questionnaire statements and confirm at Submit subscription. No separate signing window opens for the Subscription Agreement." },
  signing_window: { title: "In a separate signing window", detail: "Investors open the Subscription Agreement in a signing window and sign it there." },
};
export function parseSubscriptionSigningMethod(v: unknown): SubscriptionSigningMethod | null {
  return (SUBSCRIPTION_SIGNING_METHODS as readonly string[]).includes(String(v)) ? (v as SubscriptionSigningMethod) : null;
}
