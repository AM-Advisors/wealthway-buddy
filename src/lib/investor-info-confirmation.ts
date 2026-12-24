/**
 * Asking investors to confirm their information before a distribution. Pure and
 * investor-safe: it only asks. Nothing here verifies, approves, holds or pays anything.
 */
export interface ConfirmationInvestor {
  removedAt: string | null;
  mergedInto: string | null;
  isTest: boolean;
  fundedCents: number;
  acceptedAt: string | null;
  closedAt: string | null;
}

/** Investors who hold a place in the fund: funded, accepted or closed, never removed, merged or test. */
export function confirmationEligible(o: ConfirmationInvestor): boolean {
  if (o.removedAt || o.mergedInto || o.isTest) return false;
  return o.fundedCents > 0 || Boolean(o.acceptedAt) || Boolean(o.closedAt);
}

export interface ConfirmationRecord {
  requestedAt: string;
  lastEmailedAt: string | null;
  emailOutcome: string | null;
  confirmedAt: string | null;
  /** Harmonious released the payment hold with a recorded reason. */
  holdOverriddenAt?: string | null;
}

/**
 * An investor who was asked and has not confirmed has their distribution payment wait,
 * unless Harmonious released the hold with a reason. Investors never asked are not held.
 */
export function confirmationHoldsPayment(latest: ConfirmationRecord | null | undefined): boolean {
  return Boolean(latest) && !latest!.confirmedAt && !latest!.holdOverriddenAt;
}

export const CONFIRMATION_HOLD_MESSAGE = "This investor was asked to confirm their information and has not confirmed yet. Their payment waits until they confirm, or Harmonious releases the hold with a reason.";

export function overrideReasonProblem(reason: string): string | null {
  return reason.trim().length < 10 ? "Enter a reason of at least 10 characters for releasing the hold." : null;
}

export type ConfirmationState = "not_asked" | "asked" | "confirmed";

export function confirmationState(latest: ConfirmationRecord | null | undefined): ConfirmationState {
  if (!latest) return "not_asked";
  return latest.confirmedAt ? "confirmed" : "asked";
}

export function confirmationStateLabel(state: ConfirmationState): string {
  if (state === "confirmed") return "Confirmed";
  if (state === "asked") return "Waiting for investor";
  return "Not asked yet";
}

const sameDay = (iso: string | null | undefined, now: Date) => Boolean(iso) && String(iso).slice(0, 10) === now.toISOString().slice(0, 10);

/** How long a confirmation stays current before "Ask all investors" asks that investor again. */
export const CONFIRMATION_FRESH_DAYS = 30;

/** Why one investor cannot be emailed right now, or null when they can. */
export function askProblem(latest: ConfirmationRecord | null | undefined, now = new Date()): string | null {
  if (!latest) return null;
  if (latest.emailOutcome === "sent" && sameDay(latest.lastEmailedAt, now)) return "This investor was already emailed today. You can send again tomorrow.";
  if (latest.confirmedAt && sameDay(latest.confirmedAt, now)) return "This investor confirmed their information today.";
  return null;
}

/** Whether "Ask all investors" should include this investor. Recent confirmations are left alone. */
export function includedInAskAll(latest: ConfirmationRecord | null | undefined, now = new Date()): boolean {
  if (askProblem(latest, now)) return false;
  if (latest?.confirmedAt) {
    const ageDays = (now.getTime() - new Date(latest.confirmedAt).getTime()) / 86_400_000;
    return ageDays >= CONFIRMATION_FRESH_DAYS;
  }
  return true;
}

export function confirmationSummary(counts: { total: number; confirmed: number; asked: number }): string {
  if (counts.total === 0) return "This fund has no investors to ask yet.";
  const waiting = counts.asked;
  const notAsked = counts.total - counts.confirmed - counts.asked;
  const parts = [`${counts.confirmed} of ${counts.total} confirmed`];
  if (waiting) parts.push(`${waiting} waiting for the investor`);
  if (notAsked) parts.push(`${notAsked} not asked yet`);
  return parts.join(" · ");
}

/** One line of the details an investor is asked to confirm. Blank values read "Not on file". */
export function detailLine(label: string, value: string | null | undefined): { label: string; value: string; missing: boolean } {
  const v = String(value ?? "").trim();
  return { label, value: v || "Not on file", missing: !v };
}

export function addressLine(p: { address_line1?: string | null; address_line2?: string | null; city?: string | null; region?: string | null; postal_code?: string | null; country?: string | null } | null | undefined): string {
  if (!p) return "";
  const cityLine = [p.city, [p.region, p.postal_code].filter(Boolean).join(" ")].filter(Boolean).join(", ");
  return [p.address_line1, p.address_line2, cityLine, p.country].map((s) => String(s ?? "").trim()).filter(Boolean).join(", ");
}

export interface CopyChoice { email: string; name: string }

/** Fund team members who may receive the summary copy: active entries with an email, one per address. */
export function copyChoices(team: Array<{ email?: string | null; full_name?: string | null; removed_at?: string | null }>): CopyChoice[] {
  const seen = new Map<string, CopyChoice>();
  for (const m of team) {
    const email = String(m.email ?? "").trim().toLowerCase();
    if (!email || m.removed_at || seen.has(email)) continue;
    seen.set(email, { email, name: String(m.full_name ?? "").trim() || email });
  }
  return [...seen.values()].sort((a, b) => a.name.localeCompare(b.name));
}

/** Copies go only to people already on this fund's team; anything else is refused, never dropped silently. */
export function resolveCopyRecipients(requested: string[] | null | undefined, choices: CopyChoice[]): { recipients: CopyChoice[]; problem: string | null } {
  const wanted = [...new Set((requested ?? []).map((e) => String(e).trim().toLowerCase()).filter(Boolean))];
  const recipients = wanted.map((e) => choices.find((c) => c.email === e)).filter((c): c is CopyChoice => Boolean(c));
  return recipients.length === wanted.length
    ? { recipients, problem: null }
    : { recipients: [], problem: "Copies can only go to people on this fund's team. Add them to the fund team first." };
}

/** One line per asked investor for the team summary. Names and missing items only, never a personal link. */
export function copySummaryLines(rows: Array<{ name: string; outcome: string; items: string[] }>): string[] {
  const status = (o: string) => (o === "sent" ? "Emailed" : o === "no_email" ? "Not emailed, no email on file" : o === "opted_out" ? "Not emailed, opted out of emails" : "Not emailed, the email did not go out");
  return [...rows].sort((a, b) => a.name.localeCompare(b.name))
    .map((r) => `${r.name}: ${status(r.outcome)}. ${r.items.length ? `Still needs: ${r.items.join(", ")}` : "Nothing missing"}`);
}
