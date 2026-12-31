/**
 * Cash, cash & shares, and share distributions on top of the canonical
 * distribution batch/line engine. Never moves money or shares: it prepares
 * sheets/files and records what people confirm they did outside Harmonious.
 */
import { alignedName, beneficiaryDiffers } from "@/lib/distribution-alignment";
import { BANK_INFORMATION_HEADER, bankInformationRow } from "@/lib/distribution-bank-information";
import { csvSafeCell } from "@/lib/csv-safe";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import {
  proposeDistribution, distributionAuthority, distributionRole, destinationFromRow, distributionBatchRow, recordDistributionEvent,
  syncOpenLineDestinations,
} from "@/lib/distributions.server";
import { canActOnDistribution } from "@/lib/distributions-model";
import { isPayoutTiming, payoutDateGroups, payoutTimingError, payoutTimingLockedReason, payoutTimingValues } from "@/lib/distribution-payout-timing";
import { allocateShares, distributionFee, validateSetup, sheetApprovalSteps, type DistributionKind } from "@/lib/distributions-inkind-model";
import type { DistributionType } from "@/lib/distributions-model";

const db = () => supabaseAdmin as any;
const fail = (m: string): never => { throw new Error(m); };

export type InKindSetup = {
  offeringId: string;
  kind: DistributionKind;
  distributionType: DistributionType;
  title?: string | null | undefined;
  paymentDate?: string | null | undefined;
  cashCents?: number | null | undefined;
  shareIssuer?: string | null | undefined;
  shareClass?: string | null | undefined;
  shareCount?: number | null | undefined;
  sharePriceCents?: number | null | undefined;
  shareIsPublic?: boolean | null | undefined;
  shareCustodian?: string | null | undefined;
  harmoniousFeeCents?: number | null | undefined;
  custodianCostCents?: number | null | undefined;
  feeNote?: string | null | undefined;
  feePaidOn?: string | null | undefined;
  saleShareCount?: number | null | undefined;
  salePricePerShare?: number | null | undefined;
  payoutTiming?: string | null | undefined;
  payoutDates?: string[] | null | undefined;
  payoutTimingNote?: string | null | undefined;
  investorsChooseDate?: boolean | null | undefined;
};

export async function setupDistribution(userId: string, input: InKindSetup) {
  await distributionAuthority(userId, input.offeringId, "prepare");
  const problems = validateSetup({ kind: input.kind, cashCents: input.cashCents, shareCount: input.shareCount, sharePriceCents: input.sharePriceCents, issuer: input.shareIssuer, custodian: input.shareCustodian });
  if (problems.length) fail(problems.join(" "));
  // The manager's timing choice is optional here so older callers keep working; when given it must be complete.
  let timing: ReturnType<typeof payoutTimingValues> | null = null;
  if (input.payoutTiming) {
    const timingError = payoutTimingError({ timing: input.payoutTiming, dates: input.payoutDates, note: input.payoutTimingNote });
    if (timingError) fail(timingError);
    if (isPayoutTiming(input.payoutTiming)) timing = payoutTimingValues({ timing: input.payoutTiming, dates: input.payoutDates, note: input.payoutTimingNote });
  }
  const shareValue = input.kind === "cash" ? 0 : Math.round(Number(input.shareCount) * Number(input.sharePriceCents));
  const declared = input.kind === "shares" ? shareValue : Math.round(Number(input.cashCents));
  const fee = distributionFee(input.kind, input);
  if (input.kind !== "cash" && !input.feeNote?.trim()) fail("Explain the share fee quote (public/private, custodian costs).");

  const res: any = await proposeDistribution(userId, {
    offeringId: input.offeringId,
    distributionType: input.distributionType,
    declaredAmountCents: declared,
    title: input.title ?? null,
    paymentDate: timing?.plannedDate ?? input.paymentDate ?? null,
  });
  const batchId = String(res.batchId);

  const { error: be } = await db().from("distribution_batches").update({
    distribution_kind: input.kind,
    cash_amount_cents: input.kind === "shares" ? 0 : declared,
    share_issuer: input.kind === "cash" ? null : input.shareIssuer?.trim(),
    share_class: input.kind === "cash" ? null : input.shareClass?.trim() || null,
    share_count: input.kind === "cash" ? null : Number(input.shareCount),
    share_price_cents: input.kind === "cash" ? null : Number(input.sharePriceCents),
    share_is_public: input.kind === "cash" ? null : Boolean(input.shareIsPublic),
    share_custodian: input.kind === "cash" ? null : input.shareCustodian?.trim(),
    harmonious_fee_cents: fee.harmoniousFeeCents,
    custodian_cost_cents: fee.custodianCostCents,
    fee_note: input.feeNote?.trim() || (input.kind === "cash" ? "Standard cash distribution fee" : null),
    fee_quoted_by: userId,
    fee_approved_at: null,
    fee_paid_on: input.feePaidOn || null,
    fee_paid_recorded_by: input.feePaidOn ? userId : null,
    sale_share_count: input.saleShareCount ?? null,
    sale_price_per_share: input.salePricePerShare ?? null,
    ...(timing ? { payout_timing: timing.timing, payout_dates: timing.dates, payout_timing_note: timing.note } : {}),
    ...(input.investorsChooseDate == null ? {} : { investors_choose_date: input.investorsChooseDate }),
  }).eq("id", batchId);
  if (be) fail("Could not save the distribution details.");
  if (timing) await recordDistributionEvent({
    offeringId: input.offeringId, batchId, event: "distribution_payout_timing_set",
    detail: { timing: timing.timing, dates: timing.dates, note: timing.note }, actorUserId: userId, actorRole: "preparer",
  });
  // Only an already-paid fee is recorded as a deduction line (shown, never taken out); an unpaid fee is not deducted from payments here.
  if (fee.harmoniousFeeCents > 0 && input.feePaidOn) await db().from("distribution_deductions").insert({
    batch_id: batchId, kind: "harmonious_fee", label: "Harmonious distribution fee", amount_cents: fee.harmoniousFeeCents,
    paid_on: input.feePaidOn || null, note: input.feeNote?.trim() || null, created_by: userId,
  });

  const { data: lines } = await db().from("distribution_lines").select("id, gross_cents").eq("batch_id", batchId).order("created_at");
  const list = (lines ?? []) as any[];
  const shares = input.kind === "cash"
    ? { allocations: list.map((l) => ({ key: String(l.id), shares: 0 })), unallocated: 0 }
    : allocateShares(Number(input.shareCount), list.map((l) => ({ key: String(l.id), weight: Number(l.gross_cents) })));
  const byLine = new Map(shares.allocations.map((a) => [a.key, a.shares]));
  for (const l of list) {
    const s = byLine.get(String(l.id)) ?? 0;
    await db().from("distribution_lines").update({
      cash_cents: input.kind === "shares" ? 0 : Number(l.gross_cents),
      shares_allocated: input.kind === "cash" ? null : s,
      share_value_cents: input.kind === "cash" ? null : s * Number(input.sharePriceCents),
      payment_method: input.kind === "shares" ? "in_kind" : undefined,
    }).eq("id", l.id);
  }
  return { batchId, recipients: list.length, unallocatedShares: shares.unallocated };
}

/**
 * Record when the fund wants payments to go out. A schedule only: it never approves,
 * sends or schedules money, and each recorded payment still passes every existing check.
 */
export async function setDistributionPayoutTiming(userId: string, input: { batchId: string; timing: string; dates?: string[] | null | undefined; note?: string | null | undefined; investorsChoose?: boolean | null | undefined }) {
  const batch = await distributionBatchRow(input.batchId);
  const { role } = await distributionAuthority(userId, String(batch.offering_id), "prepare");
  const locked = payoutTimingLockedReason(String(batch.status));
  if (locked) fail(locked);
  const problem = payoutTimingError(input);
  if (problem) fail(problem);
  if (!isPayoutTiming(input.timing)) return fail("Choose when payments should go out.");
  const next = payoutTimingValues({ timing: input.timing, dates: input.dates, note: input.note });
  const before = { timing: (batch.payout_timing as string | null) ?? null, dates: ((batch.payout_dates as string[] | null) ?? []), note: (batch.payout_timing_note as string | null) ?? null, investorsChoose: batch.investors_choose_date !== false };
  const investorsChoose = input.investorsChoose ?? before.investorsChoose;
  if (before.timing === next.timing && before.note === next.note && before.dates.join() === next.dates.join() && before.investorsChoose === investorsChoose) return { ok: true, unchanged: true };
  const { error } = await db().from("distribution_batches").update({
    payout_timing: next.timing, payout_dates: next.dates, payout_timing_note: next.note, investors_choose_date: investorsChoose,
    // Keep the single planned date older screens read in step with the earliest chosen date.
    ...(next.timing === "set_dates" ? { payment_date: next.plannedDate } : {}),
  }).eq("id", input.batchId);
  if (error) fail("Could not save the payment timing.");
  await recordDistributionEvent({
    offeringId: String(batch.offering_id), batchId: input.batchId, event: "distribution_payout_timing_changed",
    detail: { from: before, to: { timing: next.timing, dates: next.dates, note: next.note, investorsChoose } }, actorUserId: userId, actorRole: role,
  });
  return { ok: true, unchanged: false };
}

const FEE_APPROVER_ROLES = ["super_admin", "executive", "cro"];

export async function approveDistributionFee(userId: string, batchId: string) {
  const batch = await distributionBatchRow(batchId);
  const { data: roles } = await db().from("user_roles").select("role").eq("user_id", userId);
  if (!((roles ?? []) as any[]).some((r) => FEE_APPROVER_ROLES.includes(String(r.role)))) fail("Only the CEO, CRO or a Super Admin can approve a distribution fee quote.");
  if (batch.fee_approved_at) return { ok: true };
  await db().from("distribution_batches").update({ fee_approved_by: userId, fee_approved_at: new Date().toISOString() }).eq("id", batchId);
  return { ok: true };
}

/** Staff correct the fee or record that the fund already paid it. Never moves money. */
export async function updateDistributionFee(userId: string, input: { batchId: string; feeCents: number; paidOn: string | null; saleShareCount?: number | null | undefined; salePricePerShare?: number | null | undefined }) {
  const batch = await distributionBatchRow(input.batchId);
  const { role } = await distributionRole(userId, String(batch.offering_id));
  if (role !== "harmonious") fail("Only Harmonious staff can change the distribution fee.");
  if (["approved", "executing", "completed"].includes(String(batch.status))) fail("This distribution is already approved, so its fee can't change.");
  const fee = distributionFee(String(batch.distribution_kind ?? "cash") as any, { harmoniousFeeCents: input.feeCents, custodianCostCents: Number(batch.custodian_cost_cents ?? 0) });
  const changed = fee.harmoniousFeeCents !== Number(batch.harmonious_fee_cents ?? 0);
  const { data: feeRows } = await db().from("distribution_deductions").select("id, paid_on").eq("batch_id", input.batchId).eq("kind", "harmonious_fee");
  const feeRow = ((feeRows ?? []) as any[])[0];
  if (feeRow && !feeRow.paid_on && String(batch.distribution_kind ?? "cash") === "cash") fail("This fee was taken out of the payments. Change it under Fees and deductions so each payment is recalculated.");
  const { error } = await db().from("distribution_batches").update({
    harmonious_fee_cents: fee.harmoniousFeeCents,
    ...(changed ? { fee_quoted_by: userId, fee_approved_at: null, fee_approved_by: null } : {}),
    fee_paid_on: input.paidOn, fee_paid_recorded_by: input.paidOn ? userId : null,
    ...(input.saleShareCount !== undefined || input.salePricePerShare !== undefined ? { sale_share_count: input.saleShareCount ?? null, sale_price_per_share: input.salePricePerShare ?? null } : {}),
  }).eq("id", input.batchId);
  if (error) fail("Could not save the fee.");
  // Keep the sheet's fee line in step: a paid fee is shown as paid; an unpaid fee isn't deducted, so no line.
  if (input.paidOn && fee.harmoniousFeeCents > 0) {
    if (feeRow) await db().from("distribution_deductions").update({ amount_cents: fee.harmoniousFeeCents, paid_on: input.paidOn }).eq("id", feeRow.id);
    else await db().from("distribution_deductions").insert({ batch_id: input.batchId, kind: "harmonious_fee", label: "Harmonious distribution fee", amount_cents: fee.harmoniousFeeCents, paid_on: input.paidOn, note: null, created_by: userId });
  } else if (feeRow) await db().from("distribution_deductions").delete().eq("id", feeRow.id);
  return { ok: true };
}

export type SaleDetailsInput = {
  batchId: string; shares: number | null; pricePerShare: number | null; proceedsCents: number | null;
  company: string | null; shareClass: string | null; saleDate: string | null; buyer: string | null;
  openingBalanceCents?: number | null | undefined; bankBalanceCents?: number | null | undefined; bankBalanceOn?: string | null | undefined;
};

/** Staff record the sale behind a distribution. Any two of shares/price/proceeds fill in the third. Record only. */
export async function saveSaleDetails(userId: string, input: SaleDetailsInput) {
  const batch = await distributionBatchRow(input.batchId);
  const { actor, role } = await distributionRole(userId, String(batch.offering_id));
  if (role === "investor") fail("Only Harmonious staff and this fund's managers can change the sale details.");
  if (["approved", "executing", "completed"].includes(String(batch.status))) fail("This distribution is already approved, so its sale details can't change.");
  const { completeSaleFigures } = await import("@/lib/distributions-inkind-model");
  const f = completeSaleFigures({ shares: input.shares, price: input.pricePerShare, proceedsCents: input.proceedsCents });
  const t = (v: string | null) => (v && v.trim() ? v.trim().slice(0, 200) : null);
  const { error } = await db().from("distribution_batches").update({
    sale_share_count: f.shares, sale_price_per_share: f.price, sale_proceeds_cents: f.proceedsCents,
    sale_company: t(input.company), sale_share_class: t(input.shareClass), sale_date: input.saleDate || null, sale_buyer: t(input.buyer),
    opening_balance_cents: input.openingBalanceCents ?? null, bank_balance_cents: input.bankBalanceCents ?? null, bank_balance_on: input.bankBalanceOn || null,
  }).eq("id", input.batchId);
  if (error) fail("Could not save the sale details.");
  await recordDistributionEvent({
    offeringId: String(batch.offering_id), batchId: input.batchId, event: "distribution_sale_details_saved",
    detail: { shares: f.shares, pricePerShare: f.price, proceedsCents: f.proceedsCents, saleDate: input.saleDate || null },
    actorUserId: actor.userId, actorRole: role,
  });
  return { ok: true, derived: f.derived };
}

async function loadSheet(batchId: string, actor: { userId: string; role: string }) {
  const batch = await distributionBatchRow(batchId);
  const { data: lines } = await db().from("distribution_lines").select("*").eq("batch_id", batchId).order("display_name");
  const list = (lines ?? []) as any[];
  // An open line recorded before the investor saved their bank details picks up their confirmed instruction now.
  await syncOpenLineDestinations(list, [{ id: batchId, status: String(batch.status) }], actor.userId, actor.role);
  const instrIds = [...new Set(list.map((l) => l.payment_instruction_id).filter(Boolean))];
  const { data: instr } = instrIds.length ? await db().from("investor_payment_instructions").select("*").in("id", instrIds) : { data: [] };
  const instrById = new Map(((instr ?? []) as any[]).map((i) => [String(i.id), i]));
  const { data: transfers } = await db().from("distribution_share_transfers").select("*").eq("batch_id", batchId).order("created_at");
  const totalGross = list.reduce((s, l) => s + Number(l.gross_cents ?? 0), 0);
  return { batch, list, instrById, transfers: (transfers ?? []) as any[], totalGross };
}

/** Distribution sheet for staff and that fund's managers. Account numbers masked. */
export async function distributionSheet(userId: string, batchId: string) {
  const batch = await distributionBatchRow(batchId);
  const { role } = await distributionRole(userId, String(batch.offering_id));
  if (role === "investor") fail("Only Harmonious staff and this fund's managers can see the distribution sheet.");
  const { list, instrById, transfers, totalGross } = await loadSheet(batchId, { userId, role });
  // Read recorded economic payment dates, never execution timestamps or planned dates.
  const payments: { distribution_line_id: string; sent_on: string | null }[] = [];
  for (let offset = 0; ; ) {
    const { data, error } = await db().from("distribution_payments")
      .select("distribution_line_id, sent_on").eq("batch_id", batchId)
      .in("status", ["submitted", "confirmed"]).order("id").range(offset, offset + 499);
    if (error) fail("Could not load actual distribution dates.");
    if (!data?.length) break;
    payments.push(...data);
    offset += data.length;
  }
  const sentDates = (lineId?: string) => [...new Set(payments
    .filter((p) => !lineId || p.distribution_line_id === lineId)
    .map((p) => p.sent_on).filter((d): d is string => Boolean(d)))].sort();
  const latestTransfer = new Map<string, any>();
  for (const t of transfers) latestTransfer.set(String(t.distribution_line_id), t);
  const deductions = await (await import("@/lib/distribution-deductions.server")).listDeductions(batchId);
  const offeringId = String(batch.offering_id);
  const [{ data: off }, { data: terms }, { data: otherLines }] = await Promise.all([
    db().from("offerings").select("name, legal_entity_name").eq("id", offeringId).maybeSingle(),
    db().from("waterfall_terms").select("carry_pct, return_of_capital_first").eq("offering_id", offeringId).is("class_id", null).order("version", { ascending: false }).limit(1),
    db().from("distribution_lines").select("position_id, gross_cents, batch_id, distribution_batches!inner(status, cancelled_at)").eq("offering_id", offeringId).neq("batch_id", batchId),
  ]);
  const prior = new Map<string, number>();
  for (const l of (otherLines ?? []) as any[]) {
    const st = String(l.distribution_batches?.status ?? "");
    if (!["approved", "executing", "completed"].includes(st) || l.distribution_batches?.cancelled_at || !l.position_id) continue;
    prior.set(String(l.position_id), (prior.get(String(l.position_id)) ?? 0) + Number(l.gross_cents ?? 0));
  }
  const ids = [batch.fee_approved_by, batch.manager_approved_by, batch.final_approved_by].filter(Boolean).map(String);
  const { data: people } = ids.length ? await db().from("profiles").select("user_id, legal_name, email").in("user_id", ids) : { data: [] };
  const nameOf = (id: unknown) => { if (!id) return null; const p = ((people ?? []) as any[]).find((x) => String(x.user_id) === String(id)); return p ? String(p.legal_name || p.email || "Harmonious") : "Harmonious"; };
  const t0 = ((terms ?? []) as any[])[0];
  const approvals = sheetApprovalSteps({
    preparedAt: (batch.prepared_at as string | null) ?? null,
    feeApprovedBy: batch.fee_approved_by ? String(batch.fee_approved_by) : null,
    feeApprovedAt: (batch.fee_approved_at as string | null) ?? null,
    managerApprovedBy: batch.manager_approved_by ? String(batch.manager_approved_by) : null,
    managerApprovedAt: (batch.manager_approved_at as string | null) ?? null,
    finalApprovedBy: batch.final_approved_by ? String(batch.final_approved_by) : null,
    finalApprovedAt: (batch.final_approved_at as string | null) ?? null,
    nameOf,
  });
  // Which investment each line belongs to, and whether bank details are waiting for Harmonious verification.
  const [{ data: sheetObs }, { data: pending }] = await Promise.all([
    db().from("investor_onboardings").select("*").eq("offering_id", offeringId).is("removed_at", null).is("merged_into_onboarding_id", null),
    db().from("investor_payment_instructions").select("investor_user_id, investment_profile_id").or(`offering_id.eq.${offeringId},offering_id.is.null`).eq("status", "pending_verification").is("revoked_at", null),
  ]);
  const onboardingFor = (l: any): string | null => {
    const o = ((sheetObs ?? []) as any[]).find((x) =>
      (l.position_id && String(x.position_id ?? "") === String(l.position_id)) ||
      (l.investment_profile_id && String(x.investment_profile_id ?? "") === String(l.investment_profile_id)) ||
      (l.investor_user_id && String(x.investor_user_id ?? "") === String(l.investor_user_id)));
    return o ? String(o.id) : null;
  };
  // The investor's name as their own record shows it: an individual's approved ID name, with the
  // name stored on this distribution kept beside it. Stored lines are never rewritten.
  const obRow = (l: any) => { const id = onboardingFor(l); return id ? ((sheetObs ?? []) as any[]).find((x) => String(x.id) === id) ?? null : null; };
  const sheetProfileIds = [...new Set(list.map((l) => l.investment_profile_id ?? obRow(l)?.investment_profile_id).filter(Boolean).map(String))];
  const sheetPersonIds = [...new Set(list.map((l) => obRow(l)?.person_id).filter(Boolean).map(String))];
  const [{ data: sheetProfiles }, verifiedNames] = await Promise.all([
    sheetProfileIds.length ? db().from("investment_profiles").select("id, profile_type, legal_name").in("id", sheetProfileIds) : Promise.resolve({ data: [] as any[] }),
    import("@/lib/distribution-identity.server").then((m) => m.verifiedNamesByPerson(sheetPersonIds)).catch(() => new Map<string, string>()),
  ]);
  const profileTypeById = new Map(((sheetProfiles ?? []) as any[]).map((p) => [String(p.id), String(p.profile_type ?? "")]));
  const legalNameById = new Map(((sheetProfiles ?? []) as any[]).map((p) => [String(p.id), String(p.legal_name ?? "").trim()]));
  const namesFor = (l: any) => {
    const ob = obRow(l);
    const type = profileTypeById.get(String(l.investment_profile_id ?? ob?.investment_profile_id ?? "")) ?? null;
    return alignedName(l.display_name, ob?.person_id ? verifiedNames.get(String(ob.person_id)) : null, type, legalNameById.get(String(l.investment_profile_id ?? ob?.investment_profile_id ?? "")) ?? null);
  };
  const sheetOnboardingRows = [...new Map(
    list.map(obRow).filter((o) => Boolean(o)).map((o) => [String(o.id), o]),
  ).values()] as any[];
  const { distributionOnboardingItems } = await import("@/lib/distribution-onboarding-items.server");
  const onboardingItemsById = await distributionOnboardingItems(sheetOnboardingRows);
  const inReview = (l: any) => ((pending ?? []) as any[]).some((i) =>
    l.investor_user_id ? String(i.investor_user_id ?? "") === String(l.investor_user_id) : !i.investor_user_id && l.investment_profile_id && String(i.investment_profile_id ?? "") === String(l.investment_profile_id));
  return {
    deductions,
    fundName: String(off?.legal_entity_name || off?.name || "Fund"),
    carry: t0 ? { pct: Number(t0.carry_pct), returnOfCapitalFirst: Boolean(t0.return_of_capital_first) } : null,
    approvals,
    batch: {
      id: String(batch.id), title: batch.title ?? null, status: String(batch.status), kind: String(batch.distribution_kind ?? "cash"),
      preparedAt: (batch.prepared_at as string | null) ?? null, actualSentDates: sentDates(),
      payoutTiming: (batch.payout_timing as string | null) ?? null, payoutDates: ((batch.payout_dates as string[] | null) ?? []),
      payoutTimingNote: (batch.payout_timing_note as string | null) ?? null, investorsChooseDate: batch.investors_choose_date !== false,
      paymentDate: batch.payment_date ?? null, cashCents: Number(batch.cash_amount_cents ?? batch.declared_amount_cents ?? 0),
      shareIssuer: batch.share_issuer, shareClass: batch.share_class, shareCount: batch.share_count == null ? null : Number(batch.share_count),
      sharePriceCents: batch.share_price_cents == null ? null : Number(batch.share_price_cents), shareIsPublic: batch.share_is_public,
      shareCustodian: batch.share_custodian, harmoniousFeeCents: Number(batch.harmonious_fee_cents ?? 0),
      custodianCostCents: Number(batch.custodian_cost_cents ?? 0), feeNote: batch.fee_note ?? null,
      feePaidOn: (batch.fee_paid_on as string | null) ?? null,
      saleShareCount: batch.sale_share_count == null ? null : Number(batch.sale_share_count),
      salePricePerShare: batch.sale_price_per_share == null ? null : Number(batch.sale_price_per_share),
      saleProceedsCents: batch.sale_proceeds_cents == null ? null : Number(batch.sale_proceeds_cents),
      saleCompany: (batch.sale_company as string | null) ?? null, saleShareClass: (batch.sale_share_class as string | null) ?? null,
      saleDate: (batch.sale_date as string | null) ?? null, saleBuyer: (batch.sale_buyer as string | null) ?? null,
      openingBalanceCents: batch.opening_balance_cents == null ? null : Number(batch.opening_balance_cents),
      bankBalanceCents: batch.bank_balance_cents == null ? null : Number(batch.bank_balance_cents), bankBalanceOn: (batch.bank_balance_on as string | null) ?? null,
      feeApproved: Boolean(batch.fee_approved_at), managerApproved: Boolean(batch.manager_approved_at), finalApproved: Boolean(batch.final_approved_at),
    },
    canApproveFee: role === "harmonious",
    // Fund managers enter sale details, investor amounts and investor bank details before approval.
    /** The fund's own manager (or Harmonious) runs reviews, bank-detail confirmation and payment recording, also after approval. */
    canRunDistribution: role === "manager" || role === "harmonious",
    canEnterDetails: canActOnDistribution(role, "prepare").allowed && !["approved", "executing", "completed", "superseded", "cancelled"].includes(String(batch.status)),
    offeringId,
    // Same people who may prepare a distribution; refused once payments are all recorded.
    canSetTiming: canActOnDistribution(role, "prepare").allowed && !payoutTimingLockedReason(String(batch.status)),
    isStaff: role === "harmonious",
    rows: list.map((l) => {
      const i = l.payment_instruction_id ? instrById.get(String(l.payment_instruction_id)) : null;
      const t = latestTransfer.get(String(l.id));
      return {
        actualSentDates: sentDates(String(l.id)), payoutDateChoice: (l.payout_date_choice as string | null) ?? null, payoutGroup: (l.payout_group as string | null) ?? null,
        lineId: String(l.id), investor: String(l.display_name ?? "Investor"),
        // Shown on screen; `investor` stays the name stored on the distribution for sheets and exports.
        shownName: namesFor(l).name, accountName: namesFor(l).accountName,
        holderDiffers: i && beneficiaryDiffers(i.beneficiary_name, [l.display_name, namesFor(l).name]) ? String(i.beneficiary_name) : null,
        onboardingId: onboardingFor(l),
        onboardingItems: (() => { const id = onboardingFor(l); return id ? onboardingItemsById.get(id) ?? [] : []; })(),
        enteredAmount: (l.entitlement_detail as any)?.enteredAmount
          ? { originalCents: Number((l.entitlement_detail as any).enteredAmount.originalGrossCents ?? 0), byRole: String((l.entitlement_detail as any).enteredAmount.role ?? ""), reason: (l.manual_adjustment_reason as string | null) ?? null }
          : null,
        bankDetailsInReview: l.payment_instruction_id ? false : inReview(l),
        ownershipPct: totalGross ? Math.round((Number(l.gross_cents) / totalGross) * 10000) / 100 : 0,
        cashCents: Number(l.cash_cents ?? (String(batch.distribution_kind ?? "cash") === "shares" ? 0 : l.gross_cents) ?? 0),
        shares: l.shares_allocated == null ? null : Number(l.shares_allocated),
        shareValueCents: l.share_value_cents == null ? null : Number(l.share_value_cents),
        withholdingCents: Number(l.withholding_cents ?? 0), netCents: Number(l.net_cents ?? 0),
        paidInCents: Number(l.contributed_cents ?? 0),
        priorDistributionsCents: l.position_id ? (prior.get(String(l.position_id)) ?? 0) : 0,
        destination: i ? `${i.bank_name ?? i.method} ${i.masked_account ?? ""}`.trim() : null,
        destinationVerified: Boolean(l.destination_verified),
        shareDestination: l.share_destination ?? null,
        paymentState: String(l.payment_state ?? "pending"),
        approvalState: String(l.approval_state ?? "draft"),
        shareTransfer: t ? String(t.event) : null,
      };
    }),
  };
}

/** Record the brokerage/custodian account where an investor's shares go. */
export async function setShareDestination(userId: string, lineId: string, destination: string) {
  const { data: line } = await db().from("distribution_lines").select("id, batch_id, offering_id").eq("id", lineId).maybeSingle();
  if (!line) fail("That distribution line was not found.");
  await distributionAuthority(userId, String(line.offering_id), "prepare");
  const d = destination.trim();
  if (d.length < 4) fail("Enter the brokerage or custodian account for these shares.");
  await db().from("distribution_lines").update({ share_destination: d }).eq("id", lineId);
  return { ok: true };
}

/** Wire/ACH list for Harmonious or the exact-fund manager to upload to the bank themselves. Every download is logged. */
export async function distributionBankFile(userId: string, batchId: string, lineIds?: string[] | null, paymentDate?: string | null) {
  const batch = await distributionBatchRow(batchId);
  const { role } = await distributionAuthority(userId, String(batch.offering_id), "execute");
  const batchApproved = ["approved", "executing"].includes(String(batch.status));
  const groupApprovalOpen = String(batch.status) === "final_approval";
  if (!batchApproved && !groupApprovalOpen) fail("The bank file is available only after final approval.");
  if (!batchApproved && !paymentDate && !lineIds?.length) fail("The whole distribution is not approved yet. Choose a payment date or selected investors.");
  if (String(batch.distribution_kind ?? "cash") === "shares") fail("A shares-only distribution has no cash to wire.");
  const { list, instrById } = await loadSheet(batchId, { userId, role });
  const cashRows = list.filter((l) => Number(l.net_cents) > 0 && Number(l.cash_cents ?? l.gross_cents) > 0);
  const ready = (l: any) => Boolean(l.destination_verified && l.payment_instruction_id);
  const lineApproved = (l: any) => batchApproved || String(l.approval_state ?? "") === "approved";
  let rows = cashRows;
  let skipped = 0;
  let unapprovedCount = 0;
  if (paymentDate) {
    if (lineIds?.length) fail("Choose either a payment date or selected investors.");
    // Re-derive the date group on the server. The browser only chooses which date to download.
    const paidIds = new Set<string>();
    for (let offset = 0; ; ) {
      const { data, error } = await db().from("distribution_payments")
        .select("distribution_line_id").eq("batch_id", batchId)
        .in("status", ["submitted", "confirmed"]).order("id").range(offset, offset + 499);
      if (error) fail("Could not check which investors have already been paid.");
      if (!data?.length) break;
      for (const payment of data as any[]) paidIds.add(String(payment.distribution_line_id));
      offset += data.length;
    }
    const groups = payoutDateGroups({
      timing: (batch.payout_timing as string | null) ?? null,
      dates: (batch.payout_dates as string[] | null) ?? [],
      // Evaluate the schedule as of the date being downloaded. A payment date
      // must not vanish just because UTC has rolled over while it is still today
      // for the fund team, or because an unpaid wire is being completed later.
      today: paymentDate,
      approved: true,
      lines: cashRows.map((l) => ({
        id: String(l.id),
        netCents: Number(l.net_cents ?? 0),
        bankReady: Boolean(l.destination_verified),
        paid: paidIds.has(String(l.id)) || ["submitted", "confirmed"].includes(String(l.payment_state)),
        choice: (l.payout_date_choice as string | null) ?? null,
        group: (l.payout_group as string | null) ?? null,
      })),
    });
    const wanted = new Set(groups.find((g) => g.date === paymentDate)?.lineIds ?? []);
    const chosen = cashRows.filter((l) => wanted.has(String(l.id)));
    if (chosen.length === 0) fail("No unpaid investors are scheduled for that payment date.");
    // A date file is for the approved part of that date's group. Other investors
    // keep their own requirements instead of blocking the wires that are ready.
    const approvedChosen = chosen.filter(lineApproved);
    unapprovedCount = chosen.length - approvedChosen.length;
    if (approvedChosen.length === 0) fail("None of the investors scheduled for that payment date has final approval yet.");
    rows = approvedChosen.filter(ready);
    skipped = chosen.length - rows.length;
    if (rows.length === 0) fail("None of the approved investors scheduled for that payment date has confirmed bank details yet. Confirm them before creating the bank file.");
  } else if (lineIds && lineIds.length) {
    // A group: only the chosen investors, leaving out anyone whose bank details are not confirmed yet.
    const wanted = new Set(lineIds.map(String));
    const chosen = cashRows.filter((l) => wanted.has(String(l.id)));
    if (chosen.length === 0) fail("None of the chosen investors has a cash payment in this distribution.");
    rows = chosen.filter(ready);
    skipped = chosen.length - rows.length;
    if (rows.length === 0) fail("None of the chosen investors has confirmed bank details yet. Confirm them before creating the bank file.");
  } else {
    const unverified = rows.filter((l) => !ready(l));
    if (unverified.length) fail(`${unverified.length} investor(s) have no verified wire instructions. Verify them, or tick the ready investors and download the bank file for just that group.`);
  }
  const unapproved = rows.filter((l) => !lineApproved(l));
  if (unapproved.length) fail(`${unapproved.length} investor(s) still need final approval before their bank file can be downloaded.`);
  await db().from("distribution_file_access").insert({ batch_id: batchId, file_kind: "bank_file", actor_user_id: userId });
  if (paymentDate || (lineIds && lineIds.length)) {
    await recordDistributionEvent({
      offeringId: String(batch.offering_id), batchId,
      event: paymentDate ? "distribution_bank_file_date_downloaded" : "distribution_bank_file_group_downloaded",
      detail: { ...(paymentDate ? { paymentDate } : {}), lineIds: rows.map((l) => String(l.id)), skipped },
      actorUserId: userId, actorRole: (await distributionRole(userId, String(batch.offering_id))).role,
    });
  }
  const esc = csvSafeCell;
  const header = ["Beneficiary", "Bank", "Routing / SWIFT", "Account", "Method", "Amount (USD)", "Reference"];
  // Keep every cell as text so Excel preserves leading zeroes in bank and account numbers.
  const bankRows: string[][] = [header, ...rows.map((l) => {
    const d = destinationFromRow(instrById.get(String(l.payment_instruction_id)));
    return [d.beneficiaryName ?? l.display_name, d.bankName, d.routingNumber ?? d.swift, d.accountNumber ?? d.custodianAccount, d.method, (Number(l.net_cents) / 100).toFixed(2), `DIST ${String(batch.batch_number ?? batchId).slice(0, 12)}`].map((value) => String(value ?? ""));
  })];
  // Bank account information sheet: the fields a bank asks for on an outgoing wire.
  const profileIds = [...new Set(rows.map((l) => l.investment_profile_id ?? instrById.get(String(l.payment_instruction_id))?.investment_profile_id).filter(Boolean).map(String))];
  const { data: profiles, error: profileError } = profileIds.length
    ? await db().from("investment_profiles").select("id, address_line1, address_line2, city, region, postal_code, country").in("id", profileIds)
    : { data: [], error: null };
  if (profileError) fail("Could not load the investors' addresses.");
  const profileById = new Map(((profiles ?? []) as any[]).map((p) => [String(p.id), p]));
  const { data: funds } = await db().from("offerings").select("id, name").in("id", [String(batch.offering_id)]);
  const fundName = ((funds ?? []) as any[])[0]?.name as string | undefined;
  const reference = `Distribution${fundName ? `, ${fundName}` : ""}`;
  const infoRows: string[][] = [[...BANK_INFORMATION_HEADER], ...rows.map((l) => {
    const instr = instrById.get(String(l.payment_instruction_id));
    const d = destinationFromRow(instr);
    const secured = (instr?.secured_details ?? {}) as Record<string, string | null>;
    const p = profileById.get(String(l.investment_profile_id ?? instr?.investment_profile_id ?? ""));
    return bankInformationRow({
      beneficiaryName: d.beneficiaryName, fallbackName: l.display_name ?? null,
      address: p ? { line1: p.address_line1, line2: p.address_line2, city: p.city, region: p.region, postalCode: p.postal_code, country: p.country } : null,
      bankName: d.bankName, bankAddress: secured["bankAddress"] ?? null,
      routingNumber: d.routingNumber, swift: d.swift, accountNumber: d.accountNumber, custodianAccount: d.custodianAccount,
      accountType: secured["accountType"] ?? null, furtherCredit: secured["furtherCredit"] ?? null,
      method: d.method, netCents: Number(l.net_cents ?? 0), reference,
    });
  })];
  const lines = bankRows.slice(1).map((row) => row.map(esc).join(","));
  const suffix = paymentDate ? `-${paymentDate}` : lineIds && lineIds.length ? "-group" : "";
  return { filename: `distribution-${String(batch.batch_number ?? batchId).slice(0, 12)}-bank-file${suffix}.csv`, csv: [header.map(esc).join(","), ...lines].join("\n"), bankRows, infoRows, count: rows.length, skipped, unapproved: unapprovedCount };
}

/** Record a custodian/transfer agent instruction or confirmation for one investor's shares. */
export async function recordShareTransfer(userId: string, input: { lineId: string; event: "instructed" | "confirmed" | "failed"; confirmationRef?: string | null | undefined; note?: string | null | undefined }) {
  const { data: line } = await db().from("distribution_lines").select("id, batch_id, offering_id, shares_allocated").eq("id", input.lineId).maybeSingle();
  if (!line) fail("That distribution line was not found.");
  const batch = await distributionBatchRow(String(line.batch_id));
  await distributionAuthority(userId, String(batch.offering_id), "execute");
  if (!["approved", "executing", "completed"].includes(String(batch.status))) fail("Share transfers can be recorded only after final approval.");
  if (!(Number(line.shares_allocated) > 0)) fail("This investor receives no shares.");
  if (input.event === "confirmed" && (input.confirmationRef ?? "").trim().length < 3) fail("Enter the custodian's confirmation reference.");
  const { error } = await db().from("distribution_share_transfers").insert({
    batch_id: batch.id, distribution_line_id: line.id, event: input.event, custodian: batch.share_custodian,
    shares: Number(line.shares_allocated), confirmation_ref: input.confirmationRef?.trim() || null, note: input.note?.trim() || null, actor_user_id: userId,
  });
  if (error) fail("Could not record the share transfer.");
  return { ok: true };
}

/** Funds' batches for the fund Distributions tab. */
export async function fundDistributions(userId: string, offeringId: string) {
  const { role } = await distributionRole(userId, offeringId);
  if (role === "investor") fail("Not available for this fund.");
  const { data } = await db().from("distribution_batches").select("id, title, status, distribution_kind, declared_amount_cents, share_count, share_issuer, payment_date, prepared_at, created_at, harmonious_fee_cents, fee_approved_at, fee_paid_on, payout_timing, payout_dates, payout_timing_note")
    .eq("offering_id", offeringId).order("created_at", { ascending: false });
  // A new distribution starts from the choice this fund made last time (dates are never carried over).
  const last = ((data ?? []) as any[]).find((b) => b.payout_timing);
  return { isStaff: role === "harmonious", lastTiming: last ? { timing: String(last.payout_timing), note: (last.payout_timing_note as string | null) ?? null } : null, batches: ((data ?? []) as any[]).map((b) => ({
    payoutTiming: (b.payout_timing as string | null) ?? null, payoutDates: ((b.payout_dates as string[] | null) ?? []), payoutTimingNote: (b.payout_timing_note as string | null) ?? null,
    id: String(b.id), title: b.title ?? null, status: String(b.status), kind: String(b.distribution_kind ?? "cash"),
    declaredCents: Number(b.declared_amount_cents ?? 0), shareCount: b.share_count == null ? null : Number(b.share_count),
    preparedAt: (b.prepared_at as string | null) ?? null,
    shareIssuer: b.share_issuer ?? null, paymentDate: b.payment_date ?? null, createdAt: String(b.created_at),
    feeCents: Number(b.harmonious_fee_cents ?? 0), feeApproved: Boolean(b.fee_approved_at), feePaidOn: (b.fee_paid_on as string | null) ?? null,
  })) };
}
