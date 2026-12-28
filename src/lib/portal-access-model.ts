/**
 * Who passes the portal "you were invited" hold screen. Display gate only:
 * every page still checks access on the server. Exact relationship rows only,
 * never email guesses.
 */
export type PortalAccessFacts = {
  roles: readonly string[];
  fundAccessRows: number;
  applications: number;
  /** Active client memberships (e.g. view-only access from a listed contact). */
  clientMemberships: number;
  /** Login-linked, not-removed entries on a fund's Team page. */
  fundTeamEntries: number;
  /** Active Fund Team Access grants to this login. */
  sharedFundGrants: number;
  /** Exact-email, live paperwork helper/contact assignments, never fund-wide authority. */
  participantAssignments?: number;
  /** Exact-email, live control-person or active signer relationships, never fund-wide authority. */
  controlOrSignerAssignments?: number;
};

export function portalAllowed(f: PortalAccessFacts): boolean {
  return f.roles.length > 0 || f.fundAccessRows > 0 || f.applications > 0
    || f.clientMemberships > 0 || f.fundTeamEntries > 0 || f.sharedFundGrants > 0
    || (f.participantAssignments ?? 0) > 0 || (f.controlOrSignerAssignments ?? 0) > 0;
}

export type PortalConnectionMode = "full" | "invitations";

/**
 * Manager-only logins still accept invitations, but do not rescan investor
 * records on every portal check. Any investor or staff role keeps the full pass.
 */
export function portalConnectionMode(roles: readonly string[]): PortalConnectionMode {
  return roles.length > 0 && roles.every((role) => role === "fund_manager") ? "invitations" : "full";
}
