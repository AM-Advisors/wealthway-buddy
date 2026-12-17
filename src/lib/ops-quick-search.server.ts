import { combinePeopleHits, peopleSearchFilter } from "./ops-quick-search";

async function db() {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  return supabaseAdmin;
}
async function assertStaff(uid: string) {
  const { OPS_STAFF_ROLES } = await import("@/lib/ops-capabilities");
  const d = await db();
  const { data } = await d.from("user_roles").select("role").eq("user_id", uid);
  const roles = (data ?? []).map((r) => r.role);
  if (!roles.some((r) => (OPS_STAFF_ROLES as readonly string[]).includes(r)))
    throw new Error("Staff only");
  return roles;
}

export async function searchRecords(userId: string, q: string) {
  await assertStaff(userId);
  const s = q.replace(/[%,()]/g, " ").trim();
  if (!s || !peopleSearchFilter(s, ["email"])) return { funds: [], clients: [], people: [] };
  const d = await db();
  const [funds, clients, people, profiles, team, contacts] = await Promise.all([
    d.from("offerings").select("id, name, is_open").ilike("name", `%${s}%`).order("name").limit(5),
    d.from("clients").select("id, name").ilike("name", `%${s}%`).order("name").limit(5),
    d
      .from("persons")
      .select("id, user_id, legal_first_name, legal_last_name, preferred_name, email")
      .is("merged_into_person_id", null)
      .or(
        `and(${peopleSearchFilter(s, ["email", "secondary_email", "legal_first_name", "legal_last_name", "preferred_name"])})`,
      )
      .order("updated_at", { ascending: false })
      .order("id")
      .limit(20),
    d
      .from("profiles")
      .select("user_id, legal_name, email")
      .or(`and(${peopleSearchFilter(s, ["legal_name", "email"])})`)
      .order("user_id")
      .limit(20),
    d
      .from("fund_team_members")
      .select("id, user_id, full_name, email, offering_id, team_role")
      .is("removed_at", null)
      .or(`and(${peopleSearchFilter(s, ["full_name", "email"])})`)
      .order("id")
      .limit(20),
    d
      .from("client_contacts")
      .select("id, user_id, full_name, email, client_id")
      .is("deactivated_at", null)
      .or(`and(${peopleSearchFilter(s, ["full_name", "email"])})`)
      .order("id")
      .limit(20),
  ]);
  if ([funds, clients, people, profiles, team, contacts].some((result) => result.error))
    throw new Error("Search is unavailable. Please try again.");
  const personName = (p: {
    preferred_name: string | null;
    legal_first_name: string | null;
    legal_last_name: string | null;
  }) =>
    [p.preferred_name, [p.legal_first_name, p.legal_last_name].filter(Boolean).join(" ")].find(
      (v: string | null) => !!v?.trim(),
    ) || "";
  return {
    funds: (funds.data ?? []).map((f) => ({
      id: f.id,
      name: f.name,
      open: !!f.is_open,
    })),
    clients: (clients.data ?? []).map((c) => ({ id: c.id, name: c.name ?? "" })),
    people: combinePeopleHits([
      (people.data ?? []).map((p) => ({
        id: p.id,
        userId: p.user_id ?? null,
        name: personName(p),
        email: p.email ?? "",
        url: `/ops/people/${p.user_id ?? p.id}`,
        detail: p.user_id ? "Account" : "Person record · no login yet",
      })),
      (profiles.data ?? []).map((p) => ({
        id: `profile:${p.user_id}`,
        userId: p.user_id,
        name: p.legal_name ?? "",
        email: p.email ?? "",
        url: `/ops/people/${p.user_id}`,
        detail: "Account",
      })),
      (team.data ?? []).map((p) => ({
        id: `team:${p.id}`,
        userId: p.user_id ?? null,
        name: p.full_name ?? "",
        email: p.email ?? "",
        url: p.user_id
          ? `/ops/people/${p.user_id}`
          : ["gp", "manager"].includes(p.team_role)
            ? `/ops/fund-manager/${p.offering_id}?who=t%3A${p.id}`
            : `/ops/fund/${p.offering_id}?tab=team`,
        detail: ["gp", "manager"].includes(p.team_role) ? "Fund manager" : "Fund team",
      })),
      (contacts.data ?? []).map((p) => ({
        id: `contact:${p.id}`,
        userId: p.user_id ?? null,
        name: p.full_name ?? "",
        email: p.email ?? "",
        url: p.user_id ? `/ops/people/${p.user_id}` : `/ops/clients/${p.client_id}`,
        detail: "Client contact",
      })),
    ]),
  };
}
