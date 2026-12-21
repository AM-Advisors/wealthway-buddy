/** Exact-investment links only: a person's real investment must remain visible. */
export async function testApplicationIds(db: any, offeringId: string): Promise<Set<string>> {
  const ids = new Set<string>();
  let offset = 0;
  for (;;) {
    const { data, error } = await db.from("investor_onboardings")
      .select("id, application_id").eq("offering_id", offeringId)
      .eq("is_test_investor", true).order("id").range(offset, offset + 199);
    if (error) throw new Error("Test investor visibility could not be checked. Please try again.");
    const rows = (data ?? []) as { application_id: string | null }[];
    if (!rows.length) return ids;
    for (const row of rows) if (row.application_id) ids.add(row.application_id);
    offset += rows.length;
  }
}