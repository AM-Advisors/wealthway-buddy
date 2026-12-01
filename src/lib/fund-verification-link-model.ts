/**
 * Fund verification link sessions: pure projection of identity-check sessions
 * started from a fund's own verification link (offerings.didit_workflow_id)
 * against the fund's investor records. Display only; never changes a record.
 */
export type LinkSessionState = "on_fund" | "needs_adding" | "in_progress" | "not_investor" | "closed";

export type LinkSessionEvent = { sessionId: string; status: string | null; receivedAt: string };

export type LinkSessionInput = {
  sessionId: string;
  events: LinkSessionEvent[];
  onFund: boolean;
  dismissed: boolean;
};

const FINISHED = new Set(["approved", "in review", "declined", "resubmitted"]);
const OPEN = new Set(["in progress", "not started"]);
/** An unfinished session counts as still open for this long after its last activity. */
export const OPEN_WINDOW_DAYS = 7;

export function latestEvent(events: LinkSessionEvent[]): LinkSessionEvent | null {
  return events.reduce<LinkSessionEvent | null>((m, e) => (!m || e.receivedAt > m.receivedAt ? e : m), null);
}

/** Finished status wins over a later "expired" notice: a completed check never becomes "closed". */
export function sessionStatus(events: LinkSessionEvent[]): string | null {
  const finished = [...events].filter((e) => FINISHED.has(String(e.status ?? "").toLowerCase())).sort((a, b) => (a.receivedAt < b.receivedAt ? 1 : -1))[0];
  return finished?.status ?? latestEvent(events)?.status ?? null;
}

export function classifyLinkSession(s: LinkSessionInput, now: Date = new Date()): LinkSessionState {
  if (s.onFund) return "on_fund";
  const status = String(sessionStatus(s.events) ?? "").toLowerCase();
  if (FINISHED.has(status)) return s.dismissed ? "not_investor" : "needs_adding";
  if (s.dismissed) return "not_investor";
  const last = latestEvent(s.events);
  if (OPEN.has(status) && last && now.getTime() - new Date(last.receivedAt).getTime() < OPEN_WINDOW_DAYS * 86_400_000) return "in_progress";
  return "closed";
}

export const LINK_STATE_LABEL: Record<LinkSessionState, string> = {
  on_fund: "On the fund",
  needs_adding: "Finished, not on the fund",
  in_progress: "Opened, not finished",
  not_investor: "Marked not an investor",
  closed: "Expired or never started",
};

export function countLinkStates(states: LinkSessionState[]): Record<LinkSessionState, number> {
  const out: Record<LinkSessionState, number> = { on_fund: 0, needs_adding: 0, in_progress: 0, not_investor: 0, closed: 0 };
  for (const s of states) out[s] += 1;
  return out;
}

/** Statuses that should open a staff follow-up when nobody on the fund holds the session. */
export function needsFollowUp(status: string | null | undefined): boolean {
  return FINISHED.has(String(status ?? "").toLowerCase());
}

/** Staff may add someone from the link once they finished, or started and gave a first and last name. */
export function canAddFromLink(status: string | null | undefined, hasName: boolean): boolean {
  if (needsFollowUp(status)) return true;
  return hasName && String(status ?? "").toLowerCase() === "in progress";
}

export type FundPerson = { onboardingId: string; name: string; email: string | null; firstName: string | null; lastName: string | null };
const normName = (v: unknown) => String(v ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z]/g, "");

/**
 * The person already on the fund that a link session belongs to: same email, or
 * same last name with a matching first name. Returns null when none or several match,
 * so staff never link a check to a guessed person.
 */
export function matchFundPerson(det: { email: string | null; firstName: string | null; lastName: string | null }, people: FundPerson[]): FundPerson | null {
  const email = det.email?.trim().toLowerCase();
  if (email) {
    const byEmail = people.filter((p) => p.email?.trim().toLowerCase() === email);
    if (new Set(byEmail.map((p) => p.onboardingId)).size === 1) return byEmail[0]!;
    if (byEmail.length > 1) return null;
  }
  const first = normName(det.firstName), last = normName(det.lastName);
  if (!first || !last) return null;
  const byName = people.filter((p) => { const pf = normName(p.firstName), pl = normName(p.lastName); return !!pf && pl === last && first.startsWith(pf); });
  return new Set(byName.map((p) => p.onboardingId)).size === 1 ? byName[0]! : null;
}

export type AutoLinkCandidate = { sessionId: string; status: string | null; linked: boolean; dismissed: boolean; details: { email: string | null; firstName: string | null; lastName: string | null } };

/**
 * Automatic links between finished link sessions and investors already on the fund.
 * Only unambiguous pairs: the session matches exactly one person (matchFundPerson),
 * that record has no check yet, and no other finished session matches the same record.
 * `onlyOnboardingId` / `onlySessionId` narrow the result to one side.
 */
export function planAutoLinks(
  sessions: AutoLinkCandidate[], people: FundPerson[], withCheck: Set<string>,
  opts: { onlyOnboardingId?: string; onlySessionId?: string } = {},
): Array<{ sessionId: string; onboardingId: string }> {
  const open = people.filter((p) => !withCheck.has(p.onboardingId));
  const pairs = sessions
    .filter((x) => !x.linked && !x.dismissed && needsFollowUp(x.status))
    .map((x) => ({ sessionId: x.sessionId, m: matchFundPerson(x.details, people) }))
    .filter((x): x is { sessionId: string; m: FundPerson } => !!x.m && open.some((p) => p.onboardingId === x.m!.onboardingId));
  const claims = new Map<string, number>();
  for (const p of pairs) claims.set(p.m.onboardingId, (claims.get(p.m.onboardingId) ?? 0) + 1);
  return pairs
    .filter((p) => claims.get(p.m.onboardingId) === 1)
    .filter((p) => (!opts.onlyOnboardingId || p.m.onboardingId === opts.onlyOnboardingId) && (!opts.onlySessionId || p.sessionId === opts.onlySessionId))
    .map((p) => ({ sessionId: p.sessionId, onboardingId: p.m.onboardingId }));
}
