/**
 * Fund Regulatory tab: Form D / Blue Sky filings (from close filings and
 * recorded setup filings), state franchise fees and a computed regulatory
 * calendar. Record-only: nothing here files or pays anything.
 */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/lib/require-auth";
import type { FundFilingOverview } from "@/lib/regulatory-filings-model";
import {
  annualFeeBatchSchema,
  annualFeeCompletedOn,
  annualFeePaymentUploadSchema,
  annualFeeTitle,
  type AnnualFeeRecord,
} from "@/lib/annual-fees";

const srv = () => import("@/lib/fund-tabs.server");
const fund = z.object({ fundId: z.string().uuid() });
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable();

export type CalendarItem = { date: string; title: string; detail: string; kind: "form_d" | "blue_sky" | "franchise" | "other"; done: boolean };

const addDays = (d: string, n: number) => { const x = new Date(d + "T00:00:00Z"); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
const addYears = (d: string, n: number) => { const x = new Date(d + "T00:00:00Z"); x.setUTCFullYear(x.getUTCFullYear() + n); return x.toISOString().slice(0, 10); };

export type RegulatoryData = { staff: boolean; filings: any[]; fees: AnnualFeeRecord[]; calendar: CalendarItem[]; filingStatus: FundFilingOverview | null };
export const fundRegulatoryFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).validator((v: unknown) => fund.parse(v))
  .handler(async ({ data, context }): Promise<RegulatoryData> => {
    const s = await srv(); const a = await s.assertFund(context.userId, data.fundId); const d = await s.db();
    const [{ data: closeF }, { data: setupF }, { data: fees }, { data: reqs }] = await Promise.all([
      d.from("fund_close_filings").select("id, close_request_id, filing_type, jurisdiction, status, investor_count, amount_cents, fee_cents, fee_needs_review, is_amendment, confirmation_number, filed_on, prepared_at").eq("offering_id", data.fundId).order("prepared_at", { ascending: false }),
      d.from("fund_regulatory_filings").select("id, filing_type, filing_kind, state, filing_date, accession_number, notes").eq("offering_id", data.fundId).is("removed_at", null),
      d.from("fund_franchise_fees").select("*").eq("offering_id", data.fundId).is("removed_at", null).order("fee_year", { ascending: false, nullsFirst: false }).order("due_date", { ascending: true, nullsFirst: false }).order("id", { ascending: true }),
      d.from("fund_close_requests").select("id, target_date, created_at").eq("offering_id", data.fundId),
    ]);
    const filings = [
      ...((closeF ?? []) as any[]).map((f) => ({
        id: f.id, source: "close", type: f.filing_type === "form_d" ? (f.is_amendment ? "Form D amendment" : "Form D") : "Blue Sky", jurisdiction: f.filing_type === "form_d" ? "SEC" : f.jurisdiction,
        status: f.status, investors: f.investor_count, amountCents: f.amount_cents, feeCents: f.filing_type === "form_d" ? 16000 : f.fee_cents, feeNeedsReview: f.filing_type !== "form_d" && f.fee_needs_review,
        filedOn: f.filed_on, confirmation: f.confirmation_number,
      })),
      ...((setupF ?? []) as any[]).map((f) => ({
        id: f.id, source: "setup", type: /form.?d/i.test(f.filing_type) ? "Form D" : "Blue Sky", jurisdiction: f.state || "SEC", status: f.filing_date ? "filed" : "recorded",
        investors: null, amountCents: null, feeCents: null, feeNeedsReview: false, filedOn: f.filing_date, confirmation: f.accession_number,
      })),
    ];
    const reqDate = new Map(((reqs ?? []) as any[]).map((r) => [r.id, r.target_date || String(r.created_at).slice(0, 10)]));
    const cal: CalendarItem[] = [];
    const formDs = ((closeF ?? []) as any[]).filter((f) => f.filing_type === "form_d");
    for (const f of formDs) {
      const first = reqDate.get(f.close_request_id);
      if (first) cal.push({ date: addDays(first, 15), title: f.is_amendment ? "Form D amendment due" : "Form D due", detail: "15 days after first sale (estimated from close date)", kind: "form_d", done: f.status === "filed" || f.status === "not_required" });
    }
    for (const f of ((closeF ?? []) as any[]).filter((x) => x.filing_type !== "form_d")) {
      const first = reqDate.get(f.close_request_id);
      if (first) cal.push({ date: addDays(first, 15), title: `${f.jurisdiction} Blue Sky notice due`, detail: "Most states: 15 days after first sale in the state. Harmonious confirms.", kind: "blue_sky", done: f.status === "filed" || f.status === "not_required" });
    }
    const filingStatus = await (await import("@/lib/regulatory-tracker.server")).fundStatusFor(d, data.fundId);
    const st = filingStatus?.status;
    if (st?.formD.dueOn && st.formD.stage !== "not_needed" && !((closeF ?? []) as any[]).some((f) => f.filing_type === "form_d" && reqDate.get(f.close_request_id))) {
      cal.push({ date: st.formD.dueOn, title: "Form D due", detail: "15 days after the recorded date of first sale", kind: "form_d", done: st.formD.stage === "filed" });
    }
    if (st?.formD.dueOn) for (const code of st.blueSky.required) {
      if (((closeF ?? []) as any[]).some((f) => f.filing_type === "blue_sky" && f.jurisdiction === code && reqDate.get(f.close_request_id))) continue;
      cal.push({ date: st.formD.dueOn, title: `${code} Blue Sky notice due`, detail: "Estimated from the fund's first sale. Most states: 15 days after the first sale in the state. Harmonious confirms.", kind: "blue_sky", done: !st.blueSky.outstanding.includes(code) });
    }
    const lastFiledD = [...formDs.filter((f) => f.filed_on).map((f) => f.filed_on), ...((setupF ?? []) as any[]).filter((f) => /form.?d/i.test(f.filing_type) && f.filing_date).map((f) => f.filing_date)].sort().pop();
    if (lastFiledD) cal.push({ date: addYears(lastFiledD, 1), title: "Annual Form D amendment", detail: "Due yearly while the offering is ongoing", kind: "form_d", done: false });
    const feeRows = (fees ?? []) as Array<Omit<AnnualFeeRecord, "has_payment_pdf"> & { file_path: string | null }>;
    for (const f of feeRows) if (f.due_date) cal.push({ date: f.due_date, title: annualFeeTitle(f), detail: f.description || "Recorded annual state or service fee", kind: "franchise", done: !!annualFeeCompletedOn(f) });
    const sf = await (await import("@/lib/state-filings.functions")).loadStateFilings(d, data.fundId, context.userId, a.staff);
    for (const r of sf.rows) if (r.applies && r.nextDue) cal.push({ date: r.nextDue, title: `${r.state} ${r.rule?.filing ?? "yearly state filing"}`, detail: `${r.nextYear} filing year${r.rule?.feeCents != null ? `, about $${(r.rule.feeCents / 100).toLocaleString()}` : ", fee varies"}`, kind: "franchise", done: false });
    cal.sort((x, y) => x.date.localeCompare(y.date));
    const feeDtos: AnnualFeeRecord[] = feeRows.map(({ file_path, ...fee }) => ({
      ...fee,
      has_payment_pdf: Boolean(file_path),
    }));
    return { staff: a.staff, filings, fees: feeDtos, calendar: cal, filingStatus };
  });

export const saveAnnualFeesFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .validator((value: unknown) => annualFeeBatchSchema.parse(value))
  .handler(async ({ data, context }) => {
    const s = await srv();
    await s.assertFund(context.userId, data.fundId);
    const { saveAnnualFeeBatch } = await import("@/lib/annual-fees.server");
    return saveAnnualFeeBatch(await s.db(), context.userId, data);
  });

export const uploadAnnualFeePaymentFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .validator((value: unknown) => annualFeePaymentUploadSchema.parse(value))
  .handler(async ({ data, context }) => {
    const s = await srv();
    await s.assertFund(context.userId, data.fundId);
    const { uploadAnnualFeePayment } = await import("@/lib/annual-fees.server");
    return uploadAnnualFeePayment(await s.db(), data);
  });

export const openAnnualFeePaymentFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .validator(fund.extend({ id: z.string().uuid() }).parse)
  .handler(async ({ data, context }) => {
    const s = await srv();
    await s.assertFund(context.userId, data.fundId);
    const { openAnnualFeePayment } = await import("@/lib/annual-fees.server");
    return openAnnualFeePayment(await s.db(), data.fundId, data.id);
  });

export const saveFranchiseFeeFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .validator(fund.extend({ id: z.string().uuid().nullable(), state: z.string().trim().min(2).max(40), description: z.string().max(200), amountCents: z.number().int().min(0).max(1e10), dueDate: day, filedOn: day, confirmation: z.string().max(100), linkUrl: z.string().max(1000).refine((v) => !v || /^https?:\/\//i.test(v), "Use a link starting with https://").optional() }).parse)
  .handler(async ({ data, context }) => {
    const s = await srv(); await s.assertFund(context.userId, data.fundId); const d = await s.db();
    const row = { state: data.state.toUpperCase(), description: data.description || null, amount_cents: data.amountCents, due_date: data.dueDate, filed_on: data.filedOn, confirmation_number: data.confirmation || null, link_url: data.linkUrl || null };
    const q = data.id
      ? d.from("fund_franchise_fees").update(row).eq("id", data.id).eq("offering_id", data.fundId).is("removed_at", null)
      : d.from("fund_franchise_fees").insert({ ...row, offering_id: data.fundId, recorded_by: context.userId });
    const { error } = await q; if (error) throw new Error("Couldn't save.");
    return { ok: true };
  });

export const removeFranchiseFeeFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).validator(fund.extend({ id: z.string().uuid() }).parse)
  .handler(async ({ data, context }) => {
    const s = await srv(); await s.assertFund(context.userId, data.fundId);
    await (await s.db()).from("fund_franchise_fees").update({ removed_at: new Date().toISOString(), removed_by: context.userId }).eq("id", data.id).eq("offering_id", data.fundId).is("filed_on", null).is("paid_on", null);
    return { ok: true };
  });

/** Blue Sky per-state summary: sold investors (test/merged excluded) grouped by state, with recorded filings. Read-only. */
export const fundBlueSkySummaryFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).validator((v: unknown) => fund.parse(v))
  .handler(async ({ data, context }) => {
    const s = await srv(); await s.assertFund(context.userId, data.fundId); const d = await s.db();
    const t = await import("@/lib/regulatory-tracker.server");
    const { investmentAmountCents } = await import("@/lib/investment-amounts");
    const { blueSkySummary } = await import("@/lib/blue-sky-summary");
    const [sold, recs] = await Promise.all([t.soldInvestors(d, [data.fundId]), t.filingRecords(d, [data.fundId])]);
    const ids = sold.map((o: any) => o.id);
    const { data: dates } = ids.length ? await d.from("investor_onboardings").select("id, investment_date, accepted_at, created_at").in("id", ids) : { data: [] as any[] };
    const dm = new Map(((dates ?? []) as any[]).map((x) => [x.id, x.investment_date ?? x.accepted_at ?? x.created_at]));
    return blueSkySummary(
      sold.map((o: any) => ({ id: o.id, name: o.investment_profiles?.legal_name ?? "Investor", region: o.persons?.region ?? null, amountCents: investmentAmountCents(o) ?? 0, joinedOn: dm.get(o.id) ?? null, closedOn: o.closed_at ?? null })),
      [...recs.close.filter((f: any) => f.filing_type === "blue_sky").map((f: any) => ({ state: f.jurisdiction, status: f.status, filedOn: f.filed_on, confirmation: null })),
       ...recs.recorded.filter((f: any) => f.filing_type === "blue_sky").map((f: any) => ({ state: f.state, status: "filed", filedOn: f.filing_date, confirmation: null }))],
    );
  });
