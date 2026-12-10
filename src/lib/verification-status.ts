/**
 * One shared reader for identity (KYC) and screening (AML) status.
 * Pure and display-only: it never writes, approves or widens access.
 *
 * The verified person record is the source of truth. The older per-fund
 * application copy is only a fallback when the person record is unreadable
 * or has no result yet.
 */
export type CanonicalStatus = "approved" | "review" | "declined" | "pending";

const APPROVED = ["approved", "clear", "passed", "verified", "complete", "completed"];
const DECLINED = ["declined", "rejected", "failed", "match", "hit"];
const REVIEW = ["review", "needs_review", "in_review", "manual_review", "flagged", "submitted", "info_requested"];

export function canonicalVerificationStatus(status: string | null | undefined): CanonicalStatus {
  const s = String(status ?? "").trim().toLowerCase();
  if (APPROVED.includes(s)) return "approved";
  if (DECLINED.includes(s)) return "declined";
  if (REVIEW.includes(s)) return "review";
  return "pending";
}

/** Display only: do not offer repeat outside verification for an approved identity. */
export function showOutsideVerification(status: string | null | undefined) {
  return status != null && canonicalVerificationStatus(status) !== "approved";
}

/** Person record wins whenever it holds a real result; otherwise use the application copy. */
export function effectiveCheckStatus(
  personStatus: string | null | undefined,
  applicationStatus: string | null | undefined,
): CanonicalStatus {
  const person = canonicalVerificationStatus(personStatus);
  if (person !== "pending") return person;
  return canonicalVerificationStatus(applicationStatus);
}

export function identityCleared(kyc: CanonicalStatus, aml: CanonicalStatus) {
  return kyc === "approved" && aml === "approved";
}

/** Same words on every screen. Managers never see screening match detail. */
export const VERIFICATION_LABEL: Record<CanonicalStatus, string> = {
  approved: "Approved",
  review: "Needs review",
  declined: "Declined",
  pending: "Not started",
};

/** Display-only refinements that keep useful wording; the canonical status is unchanged. */
const IN_PROGRESS = ["in_progress", "started", "processing", "pending_provider"];
const INFO_NEEDED = ["info_requested", "more_info_needed", "more_information_needed", "resubmission_requested", "sent_back"];

/** The raw value when it carries wording the four canonical labels would lose. */
export function verificationDetail(status: string | null | undefined): string | null {
  const s = String(status ?? "").trim().toLowerCase();
  return IN_PROGRESS.includes(s) || INFO_NEEDED.includes(s) ? s : null;
}

/** One label for any stored identity/screening value. Never shows raw values. A detail from the source record wins when given. */
export function verificationLabel(status: string | null | undefined, detail?: string | null): string {
  const s = String(detail ?? status ?? "").trim().toLowerCase();
  if (IN_PROGRESS.includes(s)) return "In progress";
  if (INFO_NEEDED.includes(s)) return "More information needed";
  return VERIFICATION_LABEL[canonicalVerificationStatus(status)];
}

/** Detail from whichever source supplied the effective status. */
function effectiveDetail(personStatus: string | null | undefined, applicationStatus: string | null | undefined, effective: CanonicalStatus) {
  const source = canonicalVerificationStatus(personStatus) !== "pending" ? personStatus : (verificationDetail(personStatus) ? personStatus : applicationStatus);
  const d = verificationDetail(source);
  return d && canonicalVerificationStatus(d) === effective ? d : null;
}

type PersonRow = { user_id: string | null; kyc_status: string | null; aml_status: string | null; merged_into_person_id?: string | null };

/** Index person results by login account, ignoring merged-away duplicates. */
export function personStatusByUser(rows: PersonRow[] | null | undefined) {
  const map = new Map<string, { kyc: string | null; aml: string | null }>();
  for (const row of rows ?? []) {
    if (!row.user_id || row.merged_into_person_id) continue;
    const prev = map.get(row.user_id);
    // If several persons share a login, keep the strongest verified result.
    if (prev && canonicalVerificationStatus(prev.kyc) === "approved") continue;
    map.set(row.user_id, { kyc: row.kyc_status, aml: row.aml_status });
  }
  return map;
}

/** Return the application with kyc/aml replaced by the canonical status. */
export function withCanonicalVerification<T extends { user_id: string; kyc_status?: string | null; aml_status?: string | null }>(
  app: T,
  persons: Map<string, { kyc: string | null; aml: string | null }>,
): T & { kyc_status: StoredStatus; aml_status: StoredStatus; kyc_status_detail: string | null; aml_status_detail: string | null } {
  const p = persons.get(app.user_id);
  const kyc = effectiveCheckStatus(p?.kyc, app.kyc_status);
  const aml = effectiveCheckStatus(p?.aml, app.aml_status);
  return {
    ...app,
    kyc_status: toStored(kyc),
    aml_status: toStored(aml),
    kyc_status_detail: effectiveDetail(p?.kyc, app.kyc_status, kyc),
    aml_status_detail: effectiveDetail(p?.aml, app.aml_status, aml),
  };
}

/** Existing screens use the stored vocabulary; keep it so badges look the same. */
export type StoredStatus = "approved" | "review" | "declined" | "not_started";
export function toStored(s: CanonicalStatus): StoredStatus {
  return s === "pending" ? "not_started" : s;
}

/** Load canonical person results for the given login accounts. Unreadable rows fall back safely. */
export async function loadPersonStatuses(supabase: any, userIds: string[]) {
  if (!userIds.length) return personStatusByUser([]);
  // Callers pass only accounts they already reached through RLS (e.g. their
  // own fund's applications). Fund managers cannot read persons directly, so
  // on the server read just these status columns with the admin client.
  let data: any[] | null = null;
  if (typeof window === "undefined") {
    try {
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const res = await (supabaseAdmin as any).from("persons")
        .select("user_id, kyc_status, aml_status, merged_into_person_id").in("user_id", userIds);
      if (!res.error) data = res.data;
    } catch { data = null; }
  }
  if (!data) {
    const res = await supabase.from("persons")
      .select("user_id, kyc_status, aml_status, merged_into_person_id").in("user_id", userIds);
    data = res.data;
  }
  const map = personStatusByUser(data ?? []);
  return applyLoginChecks(map, await loadLoginChecks(userIds));
}

/** Latest login identity check status per account. Server-only read of status alone, for accounts the caller already reached. */
async function loadLoginChecks(userIds: string[]): Promise<{ user_id: string; status: string | null }[]> {
  if (typeof window !== "undefined" || !userIds.length) return [];
  try {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data } = await (supabaseAdmin as any).from("account_identity_checks")
      .select("user_id, status, created_at").in("user_id", userIds).order("created_at", { ascending: false });
    return (data ?? []) as any[];
  } catch { return []; }
}

/** The person's login check is their one identity check: its real result wins for ID. Screening stays on the person record. */
export function applyLoginChecks(
  map: Map<string, { kyc: string | null; aml: string | null }>,
  checks: { user_id: string; status: string | null }[],
) {
  const seen = new Set<string>();
  for (const c of checks) {
    if (!c.user_id || seen.has(c.user_id)) continue; // newest first
    seen.add(c.user_id);
    const s = String(c.status ?? "").toLowerCase();
    if (canonicalVerificationStatus(s) === "pending" && !verificationDetail(s)) continue;
    const prev = map.get(c.user_id);
    map.set(c.user_id, { kyc: s, aml: prev?.aml ?? null });
  }
  return map;
}

/**
 * Display-only: replace each application's stored kyc/aml copy with the
 * canonical person result. Rows without user_id use fallbackUserId.
 * Unreadable person rows fall back to the stored copy; nothing is written.
 */
export async function canonicalizeApplications<T extends Record<string, any>>(supabase: any, apps: T[] | null | undefined, fallbackUserId?: string): Promise<T[]> {
  const list = (apps ?? []) as T[];
  if (!list.length) return list;
  const uid = (a: T) => (a["user_id"] as string | undefined) ?? fallbackUserId ?? "";
  let persons: Map<string, { kyc: string | null; aml: string | null }>;
  try {
    persons = await loadPersonStatuses(supabase, [...new Set(list.map(uid).filter(Boolean))]);
  } catch {
    return list;
  }
  const out = list.map((a) => {
    const merged = withCanonicalVerification({ ...a, user_id: uid(a) } as any, persons);
    return { ...a, kyc_status: merged.kyc_status, aml_status: merged.aml_status, kyc_status_detail: merged.kyc_status_detail, aml_status_detail: merged.aml_status_detail };
  });
  const { canonicalizeApplicationFunding } = await import("@/lib/funding-canonical");
  return canonicalizeApplicationFunding(supabase, out);
}

/** One plain-language identity + screening line wherever a roster shows KYC/AML.
 * Display only: it never decides authority and never shows screening detail. */
export function identityScreeningSummary(
  kyc: string | null | undefined,
  aml: string | null | undefined,
): { ok: boolean; label: string } {
  const k = canonicalVerificationStatus(kyc);
  const a = canonicalVerificationStatus(aml);
  if (k === "approved" && a === "approved") return { ok: true, label: "Identity and screening approved" };
  if (k === "declined" || a === "declined") return { ok: false, label: "Check needs review" };
  if (k === "review" && a === "review") return { ok: false, label: "ID check and screening under review" };
  if (k === "approved") return { ok: false, label: "ID approved · screening under review" };
  if (a === "approved") return { ok: false, label: "Screening clear · ID check under review" };
  if (verificationDetail(kyc) || verificationDetail(aml)) return { ok: false, label: "In progress" };
  if (k === "review" || a === "review") return { ok: false, label: "Under review" };
  return { ok: false, label: "Not started" };
}
