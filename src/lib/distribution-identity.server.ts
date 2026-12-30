// Server-only: the identity checks and approved ID names a distribution reads, looked up the same
// way the investor record does (by the person record or the person's own login). Read-only.
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { checksForPerson, type OwnedCheck } from "@/lib/distribution-alignment";

const db = () => supabaseAdmin as any;
const CHUNK = 40;
const chunks = <T,>(list: T[]) => Array.from({ length: Math.ceil(list.length / CHUNK) }, (_, i) => list.slice(i * CHUNK, (i + 1) * CHUNK));

type CheckRow = OwnedCheck & { id_name?: string | null };

/** Newest-first login identity checks for each person, including those saved under their own login. */
export async function loginChecksByPerson(personIds: string[]) {
  const out = new Map<string, CheckRow[]>();
  const ids = [...new Set(personIds.filter(Boolean))];
  if (!ids.length) return out;
  const persons: any[] = [];
  const checks: CheckRow[] = [];
  for (const group of chunks(ids)) {
    const { data: people } = await db().from("persons").select("id, user_id").in("id", group);
    const rows = (people ?? []) as any[];
    persons.push(...rows);
    const users = [...new Set(rows.map((p) => p.user_id).filter(Boolean).map(String))];
    const ors = [`person_id.in.(${group.join(",")})`, users.length ? `user_id.in.(${users.join(",")})` : null].filter(Boolean);
    const { data } = await db().from("account_identity_checks")
      .select("id, person_id, user_id, status, decided_at, created_at, id_name:review_details->idDocument->>fullName")
      .or(ors.join(",")).order("created_at", { ascending: false });
    checks.push(...((data ?? []) as CheckRow[]));
  }
  const seen = new Set<string>();
  const unique = checks.filter((c: any) => (seen.has(String(c.id)) ? false : (seen.add(String(c.id)), true)))
    .sort((a, b) => String(b.created_at ?? "").localeCompare(String(a.created_at ?? "")));
  for (const p of persons) out.set(String(p.id), checksForPerson(unique, String(p.id), p.user_id ? String(p.user_id) : null));
  return out;
}

/** The name on each person's approved identity result: an approved investment check first, else the approved login check. */
export async function verifiedNamesByPerson(personIds: string[], loginChecks?: Map<string, CheckRow[]>) {
  const out = new Map<string, string>();
  const ids = [...new Set(personIds.filter(Boolean))];
  if (!ids.length) return out;
  for (const group of chunks(ids)) {
    const { data } = await db().from("kyc_verifications").select("person_id, verified_full_name, completed_at")
      .in("person_id", group).eq("status", "approved").not("completed_at", "is", null).order("completed_at", { ascending: false });
    for (const k of (data ?? []) as any[]) {
      const name = String(k.verified_full_name ?? "").trim();
      if (name && !out.has(String(k.person_id))) out.set(String(k.person_id), name);
    }
  }
  const checks = loginChecks ?? await loginChecksByPerson(ids);
  for (const id of ids) {
    if (out.has(id)) continue;
    const approved = (checks.get(id) ?? []).find((c) => String(c.status) === "approved" && String(c.id_name ?? "").trim());
    if (approved) out.set(id, String(approved.id_name).trim());
  }
  return out;
}
