/**
 * Fund record check (Harmonious staff only): reads what is recorded for each investor in one fund
 * and reports where records disagree. Reading never changes anything. The one write here refreshes
 * saved to-do lists from current records; it sends no email and moves no step, approval or money.
 */
import { assertStaff, readinessForMany, saveReadinessSummary } from "@/lib/investor-onboarding.server";
import { fundRecordCheck, TODO_STALE_MS, type CheckInvestment } from "@/lib/fund-record-check-model";

async function db() { return (await import("@/integrations/supabase/client.server")).supabaseAdmin as any; }
function fail(m: string): never { throw new Error(m); }
const text = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);
const cents = (v: unknown) => (v === null || v === undefined ? null : Number(v));
const CHUNK = 150;

async function inChunks<T>(ids: string[], run: (slice: string[]) => Promise<{ data: T[] | null }>) {
  const out: T[] = [];
  for (let i = 0; i < ids.length; i += CHUNK) out.push(...((await run(ids.slice(i, i + CHUNK))).data ?? []));
  return out;
}

async function liveInvestments(d: any, fundId: string) {
  const { data, error } = await d.from("investor_onboardings")
    .select("id, investment_profile_id, investor_user_id, person_id, stage, funding_status, funded_amount_cents, requested_amount_cents, commitment_amount_cents, is_test_investor")
    .eq("offering_id", fundId).is("removed_at", null).is("merged_into_onboarding_id", null).not("stage", "in", "(declined,cancelled)").order("id").limit(2000);
  if (error) fail("This fund's investors couldn't be loaded. Try again.");
  return ((data ?? []) as any[]).filter((r) => !r.is_test_investor);
}

export async function fundRecordCheckView(userId: string, fundId: string) {
  await assertStaff(userId);
  const d = await db();
  const rows = await liveInvestments(d, fundId);
  const ids = rows.map((r) => String(r.id));
  const profileIds = [...new Set(rows.map((r) => r.investment_profile_id).filter(Boolean).map(String))];
  const personIds = [...new Set(rows.map((r) => r.person_id).filter(Boolean).map(String))];
  const userIds = [...new Set(rows.map((r) => r.investor_user_id).filter(Boolean).map(String))];

  const [profiles, persons, checks, rels, companyChecks, summaries, signedSnap, priorDocs, { data: lines }, { data: batches }] = await Promise.all([
    inChunks<any>(profileIds, (s) => d.from("investment_profiles").select("id, profile_type, legal_name, display_label, tax_id_type, trust_registered, couple_mode, type_confirmed_at").in("id", s)),
    inChunks<any>(personIds, (s) => d.from("persons").select("id, email, legal_first_name, legal_last_name, kyc_status, aml_status").in("id", s)),
    inChunks<any>(userIds, (s) => d.from("account_identity_checks").select("user_id").eq("status", "approved").in("user_id", s)),
    inChunks<any>(profileIds, (s) => d.from("investment_profile_relationships").select("profile_id").eq("role", "joint_owner").neq("status", "removed").in("profile_id", s)),
    inChunks<any>(profileIds, (s) => d.from("entity_check_results").select("profile_id").in("profile_id", s)),
    inChunks<any>(ids, (s) => d.from("onboarding_readiness_summaries").select("onboarding_id, computed_at, checklist").in("onboarding_id", s)),
    inChunks<any>(ids, (s) => d.from("investor_onboardings").select("id").not("executed_snapshot", "is", null).in("id", s)),
    inChunks<any>(ids, (s) => d.from("prior_signed_documents").select("onboarding_id").in("onboarding_id", s)),
    d.from("bank_statement_lines").select("matched_onboarding_id, amount_cents").eq("offering_id", fundId).not("matched_onboarding_id", "is", null).limit(5000),
    d.from("distribution_batches").select("id, title, version, status, total_gross_cents").eq("offering_id", fundId).is("superseded_at", null).is("cancelled_at", null).is("completed_at", null).order("created_at", { ascending: false }).limit(1),
  ]);
  const batch = ((batches ?? []) as any[])[0] ?? null;
  const { data: distLines } = batch ? await d.from("distribution_lines").select("investment_profile_id, investor_user_id, contributed_cents, gross_cents, display_name").eq("batch_id", batch.id).limit(5000) : { data: [] };

  const verifiedNames = await (await import("@/lib/distribution-identity.server")).verifiedNamesByPerson(personIds).catch(() => new Map<string, string>());
  const profile = new Map(profiles.map((p) => [String(p.id), p]));
  const person = new Map(persons.map((p) => [String(p.id), p]));
  const checked = new Set(checks.map((c) => String(c.user_id)));
  const count = (list: any[], key: string) => list.reduce((m, r) => m.set(String(r[key]), (m.get(String(r[key])) ?? 0) + 1), new Map<string, number>());
  const owners = count(rels, "profile_id");
  const lookups = count(companyChecks, "profile_id");
  const summary = new Map(summaries.map((s) => [String(s.onboarding_id), s]));
  const signed = new Set([...signedSnap.map((r) => String(r.id)), ...priorDocs.map((r) => String(r.onboarding_id))]);
  const bank = new Map<string, number>();
  for (const l of (lines ?? []) as any[]) bank.set(String(l.matched_onboarding_id), (bank.get(String(l.matched_onboarding_id)) ?? 0) + Math.abs(Number(l.amount_cents ?? 0)));
  const dist = new Map(((distLines ?? []) as any[]).filter((l) => l.investment_profile_id).map((l) => [String(l.investment_profile_id), l]));

  const investments: CheckInvestment[] = rows.map((r) => {
    const p = r.investment_profile_id ? profile.get(String(r.investment_profile_id)) : null;
    const pe = r.person_id ? person.get(String(r.person_id)) : null;
    const sm = summary.get(String(r.id));
    const list = (Array.isArray(sm?.checklist) ? sm.checklist : []) as any[];
    const line = r.investment_profile_id ? dist.get(String(r.investment_profile_id)) : null;
    return {
      onboardingId: String(r.id),
      name: text(p?.legal_name) ?? text(p?.display_label) ?? ([pe?.legal_first_name, pe?.legal_last_name].filter(Boolean).join(" ") || "Unnamed investor"),
      profileType: p?.profile_type ?? null, stage: String(r.stage ?? ""),
      fundedCents: Number(r.funded_amount_cents ?? 0), requestedCents: cents(r.requested_amount_cents), commitmentCents: cents(r.commitment_amount_cents),
      hasLogin: Boolean(r.investor_user_id), hasEmail: Boolean(text(pe?.email)), hasSignedPaper: signed.has(String(r.id)),
      identityApproved: pe?.kyc_status === "approved", screeningApproved: pe?.aml_status === "approved",
      loginCheckApproved: Boolean(r.investor_user_id && checked.has(String(r.investor_user_id))),
      typeConfirmed: Boolean(p?.type_confirmed_at), taxIdType: p?.tax_id_type ?? null, trustRegistered: p?.trust_registered ?? null, coupleMode: p?.couple_mode ?? null,
      jointOwners: p ? (owners.get(String(p.id)) ?? 0) : 0, companyChecks: p ? (lookups.get(String(p.id)) ?? 0) : 0,
      bankMatchedCents: bank.has(String(r.id)) ? (bank.get(String(r.id)) ?? 0) : null,
      todoRefreshedAt: sm?.computed_at ?? null,
      blocks: list.filter((c) => c?.state === "blocked" && text(c?.reason)).map((c) => String(c.reason)),
      openItems: list.filter((c) => c?.state && c.state !== "done" && c.key !== "acceptance" && c.key !== "exceptions").map((c) => String(c.label)),
      distribution: line ? { basisCents: Number(line.contributed_cents ?? 0), grossCents: Number(line.gross_cents ?? 0), name: line.display_name ?? null, signInNotCarried: !line.investor_user_id && Boolean(r.investor_user_id) } : null,
      verifiedName: r.person_id ? verifiedNames.get(String(r.person_id)) ?? null : null,
    };
  });
  return {
    ...fundRecordCheck(investments, Date.now()),
    distribution: batch ? { title: String(batch.title ?? "Distribution"), version: Number(batch.version ?? 1), grossCents: Number(batch.total_gross_cents ?? 0), lines: ((distLines ?? []) as any[]).length } : null,
    checkedAt: new Date().toISOString(),
  };
}

/**
 * Refresh a few out-of-date to-do lists from current records. Saves the list only: no step moves,
 * no documents are prepared, nothing is emailed. Call again while `remaining` is above zero.
 */
export async function refreshFundTodoLists(userId: string, fundId: string) {
  await assertStaff(userId);
  const d = await db();
  const rows = await liveInvestments(d, fundId);
  const saved = await inChunks<any>(rows.map((r) => String(r.id)), (s) => d.from("onboarding_readiness_summaries").select("onboarding_id, computed_at").in("onboarding_id", s));
  const at = new Map(saved.map((s) => [String(s.onboarding_id), Date.parse(s.computed_at)]));
  const cutoff = Date.now() - TODO_STALE_MS;
  const stale = rows.filter((r) => !(Number(at.get(String(r.id))) > cutoff)).map((r) => String(r.id));
  const batchIds = stale.slice(0, 6);
  if (!batchIds.length) return { refreshed: 0, remaining: 0 };
  const { data: full } = await d.from("investor_onboardings").select("*").in("id", batchIds);
  const list = (full ?? []) as any[];
  const results = await readinessForMany(list);
  await Promise.all(results.map(({ result }, idx) => saveReadinessSummary(list[idx], result)));
  return { refreshed: list.length, remaining: Math.max(0, stale.length - list.length) };
}
