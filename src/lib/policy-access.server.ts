/** Server-side visibility and signing authority for role-specific platform policies. */
type PolicyAccessDb = { from: (table: string) => any };

export function policiesVisibleTo<T extends { kind: string }>(documents: T[], canSignMigration: boolean): T[] {
  return documents.filter((document) => document.kind !== "migration" || canSignMigration);
}

/** A migration agreement belongs only to a manager who is an active signatory on that same fund. */
export async function canSignFundMigrationAgreement(db: PolicyAccessDb, userId: string, signatoryDb: PolicyAccessDb = db): Promise<boolean> {
  const managers = await db.from("fund_managers").select("offering_id").eq("user_id", userId);
  if (managers.error) throw new Error("Fund manager access could not be checked.");
  const fundIds = [...new Set(
    ((managers.data ?? []) as any[])
      .map((row) => String(row.offering_id ?? ""))
      .filter(Boolean),
  )];
  if (!fundIds.length) return false;

  const signatories = await signatoryDb.from("fund_signatories")
    .select("offering_id, persons!inner(user_id)")
    .in("offering_id", fundIds)
    .eq("status", "active")
    .eq("persons.user_id", userId);
  if (signatories.error) throw new Error("Fund signing authority could not be checked.");
  return ((signatories.data ?? []) as any[]).some((row) =>
    fundIds.includes(String(row.offering_id ?? "")) && row.persons?.user_id === userId,
  );
}
