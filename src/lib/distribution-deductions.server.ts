/**
 * Fees, deductions and carried interest on a draft distribution. Unpaid fees come out of
 * cash before the split; already-paid fees are recorded only. Carry follows the fund's
 * waterfall_terms (return of capital per LP first, then carry_pct to the GP).
 * Never moves money.
 */
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { distributionRole, distributionBatchRow, refreshBatchTotals } from "@/lib/distributions.server";
import { allocateShares, distributionFee, lpWaterfall, poolAfterDeductions, type DeductionItem, type DistributionKind } from "@/lib/distributions-inkind-model";

const db = () => supabaseAdmin as any;
const fail = (m: string): never => { throw new Error(m); };
const LOCKED = ["approved", "executing", "completed"];

export async function listDeductions(batchId: string) {
  const { data } = await db().from("distribution_deductions").select("kind, label, amount_cents, paid_on, note, payee").eq("batch_id", batchId).order("created_at");
  return ((data ?? []) as any[]).map((d) => ({ kind: d.kind, label: String(d.label), amountCents: Number(d.amount_cents), paidOn: d.paid_on ?? null, note: d.note ?? null, payee: d.payee ?? null })) as DeductionItem[];
}

async function carryBps(offeringId: string) {
  const { data } = await db().from("waterfall_terms").select("carry_pct, return_of_capital_first").eq("offering_id", offeringId).is("class_id", null).order("version", { ascending: false }).limit(1);
  const t = (data ?? [])[0];
  return t ? Math.round(Number(t.carry_pct) * 100) : null;
}

export async function saveDeductions(userId: string, input: {
  batchId: string; cashAvailableCents: number; items: DeductionItem[];
  saleShareCount?: number | null | undefined; salePricePerShare?: number | null | undefined;
}) {
  const batch = await distributionBatchRow(input.batchId);
  const { role } = await distributionRole(userId, String(batch.offering_id));
  if (role !== "harmonious") fail("Only Harmonious staff can change fees on a distribution.");
  if (LOCKED.includes(String(batch.status))) fail("This distribution is already approved, so its fees can't change.");
  const kind = String(batch.distribution_kind ?? "cash") as DistributionKind;
  if (kind !== "cash") fail("Fees and carry here apply to cash distributions.");

  const manual = input.items.filter((i) => i.kind !== "carry");
  const carryOverride = input.items.find((i) => i.kind === "carry" && i.note?.trim());
  const { poolCents } = poolAfterDeductions(input.cashAvailableCents, manual);
  const overrideCents = carryOverride ? Math.max(0, carryOverride.amountCents) : 0;
  const pool = poolCents - overrideCents;
  if (pool <= 0) fail("Fees left nothing to distribute. Check the amounts.");

  const { data: lines } = await db().from("distribution_lines").select("id, position_id, contributed_cents, commitment_cents, withholding_cents, fee_cents").eq("batch_id", input.batchId).order("created_at");
  const list = (lines ?? []) as any[];
  if (!list.length) fail("This distribution has no investors.");
  // Draft lines use current contributed capital (corrections made after the draft was started count).
  const positionIds = list.map((l) => l.position_id).filter(Boolean);
  if (positionIds.length) {
    const { data: ev } = await db().from("commitment_events").select("position_id, amount_cents").in("position_id", positionIds).eq("event_type", "contribution");
    const sum = new Map<string, number>();
    for (const e of (ev ?? []) as any[]) sum.set(String(e.position_id), (sum.get(String(e.position_id)) ?? 0) + Number(e.amount_cents));
    for (const l of list) if (l.position_id && sum.has(String(l.position_id)) && sum.get(String(l.position_id)) !== Number(l.contributed_cents)) {
      l.contributed_cents = sum.get(String(l.position_id));
      await db().from("distribution_lines").update({ contributed_cents: l.contributed_cents }).eq("id", l.id);
    }
  }
  const useContrib = list.some((l) => Number(l.contributed_cents) > 0);
  const split = allocateShares(pool, list.map((l) => ({ key: String(l.id), weight: Number(useContrib ? l.contributed_cents : l.commitment_cents) })));
  const byLine = new Map(split.allocations.map((a) => [a.key, a.shares]));

  // Prior distributions per position, from approved or later batches of this fund.
  const { data: prior } = await db().from("distribution_lines").select("position_id, gross_cents, distribution_batches!inner(status, offering_id)")
    .eq("distribution_batches.offering_id", batch.offering_id).in("distribution_batches.status", LOCKED).neq("batch_id", input.batchId);
  const priorBy = new Map<string, number>();
  for (const p of (prior ?? []) as any[]) priorBy.set(String(p.position_id), (priorBy.get(String(p.position_id)) ?? 0) + Number(p.gross_cents ?? 0));

  const bps = carryOverride ? 0 : await carryBps(String(batch.offering_id));
  let lpTotal = 0, gpTotal = 0;
  for (const l of list) {
    const share = byLine.get(String(l.id)) ?? 0;
    const w = lpWaterfall({ amountCents: share, contributedCents: Number(l.contributed_cents), priorDistributedCents: priorBy.get(String(l.position_id)) ?? 0, carryBps: bps ?? 0 });
    lpTotal += w.lpCents; gpTotal += w.gpCents;
    const { error } = await db().from("distribution_lines").update({
      gross_cents: w.lpCents, cash_cents: w.lpCents,
      net_cents: w.lpCents - Number(l.withholding_cents ?? 0) - Number(l.fee_cents ?? 0),
    }).eq("id", l.id);
    if (error) fail("Could not update an investor's amount.");
  }

  const hf = manual.find((i) => i.kind === "harmonious_fee");
  const fee = distributionFee("cash", { harmoniousFeeCents: hf?.amountCents ?? 0 });
  const feeChanged = fee.harmoniousFeeCents !== Number(batch.harmonious_fee_cents ?? 0);
  const { error: be } = await db().from("distribution_batches").update({
    declared_amount_cents: lpTotal, cash_amount_cents: input.cashAvailableCents,
    harmonious_fee_cents: fee.harmoniousFeeCents, fee_paid_on: hf?.paidOn ?? null, fee_paid_recorded_by: hf?.paidOn ? userId : null,
    ...(feeChanged ? { fee_quoted_by: userId, fee_approved_by: null, fee_approved_at: fee.needsApproval ? null : new Date().toISOString() } : {}),
    ...(input.saleShareCount !== undefined || input.salePricePerShare !== undefined ? { sale_share_count: input.saleShareCount ?? null, sale_price_per_share: input.salePricePerShare ?? null } : {}),
  }).eq("id", input.batchId);
  if (be) fail("Could not save the distribution.");

  const carryRow = carryOverride
    ? { ...carryOverride, label: "Carried interest to the general partner" }
    : { kind: "carry" as const, label: "Carried interest to the general partner", amountCents: gpTotal, paidOn: null, note: bps == null ? "No carry terms on file" : `${bps / 100}% after return of capital (fund agreement)` };
  await db().from("distribution_deductions").delete().eq("batch_id", input.batchId);
  const rows = [...manual.filter((i) => i.amountCents > 0), carryRow].map((i) => ({
    batch_id: input.batchId, kind: i.kind, label: i.label.trim() || i.kind, amount_cents: Math.max(0, i.amountCents), paid_on: i.paidOn, note: i.note?.trim() || null, payee: i.payee?.trim() || null, created_by: userId,
  }));
  const { error: de } = await db().from("distribution_deductions").insert(rows);
  if (de) fail("Could not save the fees.");
  await refreshBatchTotals(input.batchId);
  return { toInvestorsCents: lpTotal, carryCents: overrideCents || gpTotal };
}
