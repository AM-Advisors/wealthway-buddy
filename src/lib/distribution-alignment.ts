/**
 * One answer for an investor's name and identity on the investor record and on a distribution.
 * Pure rules only: nothing here approves, clears, pays or rewrites a stored record.
 */
export interface OwnedCheck { person_id?: unknown; user_id?: unknown; status?: unknown; decided_at?: unknown; created_at?: unknown }

const same = (a: unknown, b: unknown) => Boolean(a) && Boolean(b) && String(a) === String(b);

/**
 * A person's login identity checks: those attached to the person record, plus those saved under
 * the person's own login. Order is kept (pass newest first) so a later result is never skipped.
 */
export function checksForPerson<T extends OwnedCheck>(checks: T[], personId: string | null, personUserId: string | null): T[] {
  if (!personId) return [];
  return checks.filter((c) => same(c.person_id, personId) || (!c.person_id && same(c.user_id, personUserId)));
}

const tokens = (value: unknown) => String(value ?? "").toLowerCase().replace(/[^a-z0-9\s]/g, " ").split(/\s+/).filter(Boolean);
const tokenMatch = (a: string, b: string) => a === b || (Math.min(a.length, b.length) >= 3 && (a.startsWith(b) || b.startsWith(a)));

/** Same person allowing middle names and short forms: first and last names agree. */
export function sameNamedPerson(a: unknown, b: unknown) {
  const x = tokens(a), y = tokens(b);
  if (!x.length || !y.length) return false;
  if (x.join(" ") === y.join(" ")) return true;
  return tokenMatch(x[0]!, y[0]!) && x[x.length - 1] === y[y.length - 1];
}

const squashed = (value: unknown) => tokens(value).join("");

/**
 * The name to show for a distribution line. An individual's line takes the name on their
 * approved ID. A company, trust, joint or retirement account shows its recorded legal name, the
 * same one the investor record shows, and never a person's ID name. The stored name is returned
 * as the account name only when it reads differently beyond punctuation and spacing.
 */
export function alignedName(stored: unknown, verified: unknown, profileType: unknown, legalName?: unknown): { name: string; accountName: string | null } {
  const kept = String(stored ?? "").trim() || "Investor";
  const id = String(verified ?? "").trim();
  if (String(profileType ?? "") !== "individual") {
    const legal = String(legalName ?? "").trim();
    if (!legal) return { name: kept, accountName: null };
    return { name: legal, accountName: squashed(legal) === squashed(kept) ? null : kept };
  }
  if (!id) return { name: kept, accountName: null };
  return { name: id, accountName: tokens(id).join(" ") === tokens(kept).join(" ") ? null : kept };
}

/**
 * Who is investing, for lists of investors: the legal name of the company, trust, joint or
 * retirement account, with the contact person alongside; an individual is shown by their own name.
 */
export function investingPartyName(input: { profileType?: unknown; legalName?: unknown; personName?: unknown; email?: unknown }): { name: string; contact: string | null } {
  const person = String(input.personName ?? "").trim();
  const legal = String(input.legalName ?? "").trim();
  const individual = !input.profileType || String(input.profileType) === "individual";
  if (individual || !legal) return { name: person || legal || String(input.email ?? "").trim() || "Investor", contact: null };
  return { name: legal, contact: person && squashed(person) !== squashed(legal) ? person : null };
}

/**
 * True when the bank account holder reads as someone other than the investor. Never a block:
 * a person confirms it. A joint or company name that contains the holder's name counts as the same.
 */
export function beneficiaryDiffers(beneficiary: unknown, investorNames: unknown[]) {
  const b = tokens(beneficiary);
  if (!b.length) return false;
  for (const candidate of investorNames) {
    const n = tokens(candidate);
    if (!n.length) continue;
    if (sameNamedPerson(beneficiary, candidate)) return false;
    if (b.every((t) => n.some((x) => tokenMatch(t, x)))) return false;
    if (n.every((t) => b.some((x) => tokenMatch(t, x)))) return false;
  }
  return investorNames.some((n) => tokens(n).length > 0);
}

/** The single live person record a login owns, or null when there is none or more than one. */
export function onlyPersonFor(persons: { id: unknown; merged_into_person_id?: unknown }[]): string | null {
  const live = persons.filter((p) => p.id && !p.merged_into_person_id);
  return live.length === 1 ? String(live[0]!.id) : null;
}
