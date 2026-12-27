import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { checkBelongsToInvestor, type AccountCheckSubject, type ManagerInvestorSubject, type ManagerVerificationScope } from "@/lib/manager-verification-model";

const db = () => supabaseAdmin as any;

/** Resolve the investor after checking exact-fund authority. Staff may use the same scoped read for a manager preview. */
export async function assertManagerInvestor(uid: string, scope: ManagerVerificationScope): Promise<ManagerInvestorSubject> {
  const { requireFundAccess } = await import("@/lib/fund-access.server");
  await requireFundAccess(db(), uid, scope.fundId, "manager");
  const { data: row, error } = await db().from("investor_onboardings")
    .select("id, offering_id, person_id, investor_user_id, application_id, removed_at")
    .eq("id", scope.onboardingId).maybeSingle();
  if (error) throw new Error("Investor verification access could not be checked. Please try again.");
  if (!row || row.offering_id !== scope.fundId || row.removed_at) throw new Error("That investor is not in this fund.");
  return row as ManagerInvestorSubject;
}

/** Re-check both the fund relationship and the exact person/account before returning or changing a check. */
export async function assertManagerVerificationCheck(uid: string, scope: ManagerVerificationScope, checkId: string): Promise<{ subject: ManagerInvestorSubject; check: any }> {
  const subject = await assertManagerInvestor(uid, scope);
  const { data: check, error } = await db().from("account_identity_checks").select("*").eq("id", checkId).maybeSingle();
  if (error) throw new Error("The identity check could not be loaded. Please try again.");
  if (!check) throw new Error("Identity check not found.");
  if (!checkBelongsToInvestor(subject, check as AccountCheckSubject)) throw new Error("That identity check does not belong to this investor.");
  return { subject, check };
}

/** Full evidence for this investor only. There is deliberately no manager-wide identity queue. */
export async function managerInvestorChecks(uid: string, scope: ManagerVerificationScope): Promise<any[]> {
  const subject = await assertManagerInvestor(uid, scope);
  const personPromise = subject.person_id
    ? db().from("persons").select("id, legal_first_name, legal_middle_name, legal_last_name, email").eq("id", subject.person_id).maybeSingle()
    : Promise.resolve({ data: null, error: null });
  let query = db().from("account_identity_checks")
    .select("id, user_id, person_id, status, decision_summary, review_details, warnings, decision_note, created_at, updated_at, decided_at")
    .order("updated_at", { ascending: false }).limit(20);
  if (subject.person_id && subject.investor_user_id) query = query.or(`person_id.eq.${subject.person_id},user_id.eq.${subject.investor_user_id}`);
  else if (subject.person_id) query = query.eq("person_id", subject.person_id);
  else if (subject.investor_user_id) query = query.eq("user_id", subject.investor_user_id);
  else return [];
  const [{ data: rows, error }, { data: person, error: personError }] = await Promise.all([query, personPromise]);
  if (error || personError) throw new Error("Identity checks could not be loaded. Please try again.");
  return ((rows ?? []) as any[]).filter((r) => checkBelongsToInvestor(subject, r)).map((r) => ({
    ...r,
    email: person?.email ?? "Investor",
    samePerson: [],
    personId: subject.person_id,
    personLegalName: [person?.legal_first_name, person?.legal_middle_name, person?.legal_last_name].filter(Boolean).join(" ") || null,
    idFullName: r.review_details?.idDocument?.fullName ?? null,
  }));
}
