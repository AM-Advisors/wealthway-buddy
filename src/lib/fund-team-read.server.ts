import { allowsFundLevel } from "@/lib/fund-access";
import { listedAuditorReadAccess, type AuditorReadAccess } from "@/lib/fund-team-access";

const NONE: AuditorReadAccess = { banking: false, documents: false };

/** Current read capabilities from this login's own active auditor entry on one exact fund. */
export async function auditorReadAccess(db: any, userId: string, fundId: string): Promise<AuditorReadAccess> {
  const { data, error } = await db
    .from("fund_team_members")
    .select("user_id, removed_at, team_role, permissions")
    .eq("offering_id", fundId)
    .eq("user_id", userId)
    .eq("team_role", "auditor")
    .is("removed_at", null);
  if (error) throw new Error("Fund team access could not be checked. Please try again.");
  return ((data ?? []) as any[]).reduce((access, row) => {
    const current = listedAuditorReadAccess(row, userId);
    return { banking: access.banking || current.banking, documents: access.documents || current.documents };
  }, NONE);
}

export async function requireAuditorRead(
  db: any,
  userId: string,
  fundId: string,
  permission: keyof AuditorReadAccess,
): Promise<AuditorReadAccess> {
  const access = await auditorReadAccess(db, userId, fundId);
  if (!access[permission]) {
    throw new Error(permission === "banking"
      ? "You do not have access to this fund's banking and books."
      : "You do not have access to this fund's documents.");
  }
  return access;
}

/** Existing managers and staff keep their read access; a linked auditor needs the explicit banking permission. */
export async function assertFundBankingRead(db: any, userId: string, fundId: string): Promise<{ staff: boolean }> {
  const { fundAccessFor } = await import("@/lib/fund-access.server");
  const access = await fundAccessFor(db, userId, fundId, "manage");
  if (allowsFundLevel(access, "manage")) return { staff: access.staff };
  await requireAuditorRead(db, userId, fundId, "banking");
  return { staff: false };
}
