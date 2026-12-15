/**
 * Read-only fallback for one investment row that is not yet connected to a person: fills
 * row.persons from the login's single own person (never a guess between several).
 * Reads never create or link; saving details or the investor's own steps do that.
 */
import { singleOwnPersonByUser } from "@/lib/person-resolution";

export async function fillOwnPerson<T extends { persons?: unknown; investor_user_id?: string | null } | null | undefined>(db: any, row: T, columns: string): Promise<T> {
  if (!row || row.persons || !row.investor_user_id) return row;
  const cols = [...new Set(["user_id", ...columns.split(",").map((c) => c.trim()).filter(Boolean)])].join(", ");
  const { data } = await db.from("persons").select(cols).eq("user_id", row.investor_user_id).is("merged_into_person_id", null).limit(2);
  (row as any).persons = singleOwnPersonByUser(((data ?? []) as any[])).get(row.investor_user_id) ?? null;
  return row;
}
