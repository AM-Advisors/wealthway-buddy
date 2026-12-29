/**
 * Who a fund manager's "Invite everyone who still owes something" action emails. Pure.
 * Imports never email investors, so a loaded investor hears nothing until someone presses this.
 * It only ever emails the investor's own recorded address, and never twice within the quiet period.
 */
export const INVITE_QUIET_DAYS = 7;
export const INVITE_BATCH_SIZE = 10;

const FINISHED_STAGES: ReadonlySet<string> = new Set(["closed", "declined", "cancelled"]);
/** An invitation in one of these states was turned off on purpose; only Harmonious replaces it. */
const TURNED_OFF: ReadonlySet<string> = new Set(["revoked", "disabled", "declined", "cancelled"]);

export type InviteCandidate = {
  onboardingId: string;
  name: string;
  hasEmail: boolean;
  /** The investor already has an account connected to this investment. */
  connected: boolean;
  removed: boolean;
  merged: boolean;
  testInvestor: boolean;
  stage: string | null;
  invitationStatus: string | null;
  /** Latest invitation actually sent for this investment, if any. */
  lastSentAt: string | null;
  /** At least one open step waits on the investor. */
  owesInvestorStep: boolean;
};

export type InviteDecision =
  | { send: true; group: "never_emailed" | "remind" }
  | { send: false; group: "no_email" }
  | { send: false; group: "skip"; reason: string };

export function inviteDecision(c: InviteCandidate, nowMs: number): InviteDecision {
  const skip = (reason: string): InviteDecision => ({ send: false, group: "skip", reason });
  if (c.removed || c.merged) return skip("No longer in this fund");
  if (c.testInvestor) return skip("Test investor");
  if (FINISHED_STAGES.has(String(c.stage ?? ""))) return skip("Investment finished");
  if (c.connected) return skip("Already has an account");
  if (!c.owesInvestorStep) return skip("Nothing waiting on the investor");
  if (TURNED_OFF.has(String(c.invitationStatus ?? ""))) return skip("Invitation turned off");
  if (!c.hasEmail) return { send: false, group: "no_email" };
  if (!c.lastSentAt) return { send: true, group: "never_emailed" };
  const sent = new Date(c.lastSentAt).getTime();
  if (Number.isFinite(sent) && nowMs - sent < INVITE_QUIET_DAYS * 86_400_000) return skip("Emailed in the last 7 days");
  return { send: true, group: "remind" };
}

export type InvitePreview = {
  neverEmailed: { onboardingId: string; name: string }[];
  remind: { onboardingId: string; name: string }[];
  noEmail: { onboardingId: string; name: string }[];
};

export function invitePreview(candidates: InviteCandidate[], nowMs: number): InvitePreview {
  const out: InvitePreview = { neverEmailed: [], remind: [], noEmail: [] };
  for (const c of candidates) {
    const d = inviteDecision(c, nowMs);
    const entry = { onboardingId: c.onboardingId, name: c.name };
    if (d.group === "never_emailed") out.neverEmailed.push(entry);
    else if (d.group === "remind") out.remind.push(entry);
    else if (d.group === "no_email") out.noEmail.push(entry);
  }
  const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name);
  out.neverEmailed.sort(byName); out.remind.sort(byName); out.noEmail.sort(byName);
  return out;
}

/** Split into small requests so a large fund never exceeds one request's limits. */
export function inviteBatches(ids: string[], size: number = INVITE_BATCH_SIZE): string[][] {
  const unique = [...new Set(ids)];
  const out: string[][] = [];
  for (let i = 0; i < unique.length; i += size) out.push(unique.slice(i, i + size));
  return out;
}
