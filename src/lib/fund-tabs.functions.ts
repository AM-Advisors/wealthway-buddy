import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/lib/require-auth";

const srv = () => import("@/lib/fund-tabs.server");
const fund = z.object({ fundId: z.string().uuid() });
const uuid = z.string().uuid();

const __auto = async <T,>(r: T, ref: { offeringId?: string; feeId?: string; documentId?: string }) => { await (await import("@/lib/fund-setup-extras.server")).autoCompleteAfterSave(ref); return r; };
export const investorGridFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).validator(fund.parse)
  .handler(async ({ data, context }) => { const s = await srv(); const access = await s.assertFund(context.userId, data.fundId); return s.investorGrid(data.fundId, undefined, access.staff); });

export const investorDetailFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).validator(fund.extend({ onboardingId: uuid }).parse)
  .handler(async ({ data, context }) => {
    const s = await srv(); const access = await s.assertFund(context.userId, data.fundId);
    // Independent reads run together; each one keeps its own authorization.
    const d = await s.db();
    const [detail, canApproveSubscription, reviewEvidence, canVerifyAccreditation] = await Promise.all([
      s.investorDetail(data.fundId, data.onboardingId),
      (async () => (await import("@/lib/investor-onboarding.server")).subscriptionApprovalAvailable(context.userId, data.onboardingId))(),
      (async () => (await import("./investor-review-evidence.server")).investorReviewEvidence(d, context.userId, data.fundId, data.onboardingId))(),
      (async () => (await import("./accreditation-review.server")).canVerify(context.userId, data.fundId))(),
    ]);
    return { ...detail, canManageTermAssociations: access.staff, canMarkTestInvestor: access.staff, canReviewFullKyc: !access.staff && access.manager, reviewEvidence, canApproveSubscription, canVerifyAccreditation };
  });

export const managerInvestorSignedCopyFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .validator(fund.extend({ onboardingId: uuid, signatureId: uuid }).parse)
  .handler(async ({ data, context }) => {
    const s = await srv();
    return (await import("./investor-review-evidence.server")).managerInvestorSignedCopy(await s.db(), context.userId, data);
  });

export const managerInvestorTaxFormFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .validator(fund.extend({ onboardingId: uuid, taxFormId: uuid }).parse)
  .handler(async ({ data, context }) => {
    const s = await srv();
    return (await import("./investor-review-evidence.server")).managerInvestorTaxForm(await s.db(), context.userId, data);
  });

export const sendSubscriptionSignNoticeFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .validator(fund.extend({ onboardingId: uuid, kind: z.enum(["subscription", "tax_form", "accreditation", "fund_documents"]).optional() }).parse)
  .handler(async ({ data, context }) => {
    const s = await srv();
    return (await import("./subscription-sign-notice.server")).sendSubscriptionSignNotice(await s.db(), context.userId, data);
  });

export const fundTeamFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).validator(fund.parse)
  .handler(async ({ data, context }) => { const s = await srv(); const a = await s.assertFund(context.userId, data.fundId); return { ...(await s.team(data.fundId)), staff: a.staff, me: context.userId }; });

export const saveTeamMemberFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .validator(fund.extend({
    id: uuid.nullable(),
    fullName: z.string().trim().min(2).max(200), email: z.string().trim().email().max(320).or(z.literal("")),
    phone: z.string().trim().max(40), company: z.string().trim().max(200),
    teamRole: z.enum(["gp", "manager", "member", "counsel", "auditor", "tax_preparer", "accountant"]),
    permissions: z.array(z.enum(["authorized_signatory", "view", "edit", "documents", "banking", "investors"])).max(10),
  }).parse)
  .handler(async ({ data, context }) => {
    const s = await srv(); await s.assertFund(context.userId, data.fundId);
    const d = await s.db();
    const row = { full_name: data.fullName, email: data.email || null, phone: data.phone || null, company: data.company || null, team_role: data.teamRole, permissions: data.permissions };
    if (data.id) {
      const { data: cur } = await d.from("fund_team_members").select("user_id").eq("id", data.id).maybeSingle();
      const confirm = (cur as any)?.user_id === context.userId ? { roles_confirmed_at: new Date().toISOString() } : {};
      const { error } = await d.from("fund_team_members").update({ ...row, ...confirm }).eq("id", data.id).eq("offering_id", data.fundId).is("removed_at", null);
      if (error) throw new Error("Couldn't save.");
    }
    let memberId = data.id;
    if (!data.id) {
      const { data: ins, error } = await d.from("fund_team_members").insert({ ...row, offering_id: data.fundId, created_by: context.userId }).select("id").single();
      if (error) throw new Error("Couldn't save.");
      memberId = (ins as any).id;
    }
    // A Manager/GP named on this fund is invited as its fund manager automatically (that fund only).
    const { autoInviteFundManager } = await import("@/lib/fund-manager-auto-invite.server");
    const managerInvite = await autoInviteFundManager({ actorId: context.userId, offeringId: data.fundId, email: data.email, name: data.fullName, source: "team", teamRole: data.teamRole });
    const { syncTeamMemberSignatory } = await import("@/lib/fund-signatories.server");
    const sync = await syncTeamMemberSignatory(context.userId, data.fundId, memberId!);
    // Everyone else on the team with an email gets one sign-up invitation (view access as recorded).
    const teamInvite = managerInvite.status === "invited" || managerInvite.status === "access_given"
      ? null
      : await (await import("@/lib/fund-signatories.server")).inviteTeamMember(context.userId, data.fundId, memberId!, false, !data.id).catch((e: Error) => ({ status: "failed" as const, note: e.message }));
    return { ok: true, memberId: memberId!, signerNote: sync.note, managerInvite: { status: managerInvite.status, note: managerInvite.note }, teamInvite };
  });

export const checkTeamInviteDeliveryFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).validator(fund.extend({ id: uuid }).parse)
  .handler(async ({ data, context }) => (await import("./team-invitation-status.server")).checkTeamInvitationDelivery(context.userId, data.fundId, data.id));

export const resendTeamInviteFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).validator(fund.extend({ id: uuid }).parse)
  .handler(async ({ data, context }) => {
    const s = await srv(); await s.assertFund(context.userId, data.fundId);
    return (await import("@/lib/fund-signatories.server")).inviteTeamMember(context.userId, data.fundId, data.id, true);
  });

export const removeTeamMemberFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).validator(fund.extend({ id: uuid }).parse)
  .handler(async ({ data, context }) => {
    const s = await srv(); await s.assertFund(context.userId, data.fundId);
    await (await s.db()).from("fund_team_members").update({ removed_at: new Date().toISOString(), removed_by: context.userId }).eq("id", data.id).eq("offering_id", data.fundId);
    await (await import("@/lib/fund-signatories.server")).syncTeamMemberSignatory(context.userId, data.fundId, data.id);
    return { ok: true };
  });

const pct = z.number().min(0).max(100).nullable();
export const setFeesFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .validator(fund.extend({ managementFeePct: pct, managementFeeBasis: z.string().max(200), carryPct: pct, hurdlePct: pct, notes: z.string().max(2000) }).parse)
  .handler(async ({ data, context }) => { const s = await srv(); await s.assertFund(context.userId, data.fundId); return __auto(await s.setFees(context.userId, data.fundId, data), { offeringId: data.fundId }); });

export const decideFeesFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).validator(z.object({ feeId: uuid, approve: z.boolean() }).parse)
  .handler(async ({ data, context }) => __auto(await (await srv()).decideFees(context.userId, data.feeId, data.approve), { feeId: data.feeId }));

export const listFundFilesFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).validator(fund.parse)
  .handler(async ({ data, context }) => { const s = await srv(); await s.assertFund(context.userId, data.fundId); const a = await (await import("@/lib/fund-setup.server")).setupActor(context.userId); return s.listFiles(data.fundId, a.isStaff || a.offeringIds.includes(data.fundId)); });

export const uploadFundFileFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .validator(fund.extend({ title: z.string().trim().min(1).max(200), category: z.string().max(40), fileName: z.string().min(1).max(200), contentType: z.string().max(120), base64: z.string().max(28_000_000) }).parse)
  .handler(async ({ data, context }) => { const s = await srv(); await s.assertFund(context.userId, data.fundId); return s.uploadFile(context.userId, data.fundId, data); });

export const deleteFundFileFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).validator(fund.extend({ id: uuid }).parse)
  .handler(async ({ data, context }) => { const s = await srv(); await s.assertFund(context.userId, data.fundId); return s.deleteFile(context.userId, data.fundId, data.id); });

export const setSignatureBoxesFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .validator(fund.extend({ id: uuid, boxes: z.array(z.object({ signer: z.string().trim().min(1).max(200), role: z.string().max(60), label: z.string().max(200) })).max(20) }).parse)
  .handler(async ({ data, context }) => { const s = await srv(); await s.assertFund(context.userId, data.fundId); return s.setSignatureBoxes(data.fundId, data.id, data.boxes); });

export const generateFundDocFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .validator(fund.extend({ templateKey: z.string().max(60), values: z.record(z.string(), z.string().max(2000)), onboardingId: uuid.nullable().optional() }).parse)
  .handler(async ({ data, context }) => {
    const s = await srv(); await s.assertFund(context.userId, data.fundId);
    const { renderTemplate } = await import("@/lib/fund-doc-templates");
    const governing = data.templateKey === "sl_combined"
      ? await (await import("@/lib/side-letter-governing.server")).loadSideLetterGoverningDocs(await s.db(), data.fundId, data.onboardingId ?? null)
      : undefined;
    const r = renderTemplate(data.templateKey, data.values, governing);
    return s.saveGenerated(context.userId, data.fundId, { templateKey: data.templateKey, ...r });
  });

export const fundBooksFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).validator(fund.parse)
  .handler(async ({ data, context }) => {
    const s = await srv();
    const { assertFundBankingRead } = await import("@/lib/fund-team-read.server");
    const access = await assertFundBankingRead(await s.db(), context.userId, data.fundId);
    const books = await s.books(data.fundId, access.staff);
    return { ...books, canCountFunding: await s.canCountFunding(context.userId, data.fundId) };
  });

export const tagTransactionFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .validator(fund.extend({ bankTransactionId: uuid, onboardingId: uuid.nullable(), assetLabel: z.string().max(200).nullable() }).parse)
  .handler(async ({ data, context }) => { const s = await srv(); await s.assertFund(context.userId, data.fundId); return s.tagTransaction(context.userId, data.fundId, data); });

export const categorizeTransactionFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .validator(fund.extend({ bankTransactionId: uuid, category: z.string().max(80).nullable() }).parse)
  .handler(async ({ data, context }) => {
    const { STATEMENT_CATEGORIES } = await import("@/lib/fund-books-model");
    if (data.category && !STATEMENT_CATEGORIES.includes(data.category)) throw new Error("Pick a category from the list.");
    const s = await srv(); await s.assertFund(context.userId, data.fundId); return s.categorizeTransaction(context.userId, data.fundId, data.bankTransactionId, data.category);
  });

export const categorizeTransactionsFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .validator(fund.extend({ bankTransactionIds: z.array(uuid).min(1).max(100), category: z.string().max(80).nullable() }).parse)
  .handler(async ({ data, context }) => {
    const { STATEMENT_CATEGORIES } = await import("@/lib/fund-books-model");
    if (data.category && !STATEMENT_CATEGORIES.includes(data.category)) throw new Error("Pick a category from the list.");
    const s = await srv(); await s.assertFund(context.userId, data.fundId); return s.categorizeTransactions(context.userId, data.fundId, data.bankTransactionIds, data.category);
  });

export const setTransactionVendorFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .validator(fund.extend({ bankTransactionIds: z.array(uuid).min(1).max(100), vendor: z.string().trim().max(120).nullable() }).parse)
  .handler(async ({ data, context }) => { const s = await srv(); await s.assertFund(context.userId, data.fundId); return s.setTransactionVendor(context.userId, data.fundId, data.bankTransactionIds, data.vendor); });

export const bankSuggestionsFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .validator(fund.extend({ ids: z.array(uuid).min(1).max(20) }).parse)
  .handler(async ({ data, context }) => { const s = await srv(); await s.assertFund(context.userId, data.fundId); return (await import("./bank-activity-suggestions.server")).bankSuggestions(data.fundId, data.ids); });

export const bankCompletionMatchesFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .validator(fund.extend({ sourceId: uuid }).parse)
  .handler(async ({ data, context }) => { const s = await srv(); await s.assertFund(context.userId, data.fundId); return (await import("./bank-activity-suggestions.server")).bankCompletionMatches(data.fundId, data.sourceId); });

export const approveBankSuggestionsFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .validator(fund.extend({ bulk: z.boolean(), approvals: z.array(z.object({ id: uuid, fingerprint: z.string().max(3000), values: z.object({ vendor: z.string().trim().min(1).max(120).optional(), category: z.string().max(80).optional(), investor: uuid.optional(), asset: z.string().max(200).optional() }) })).min(1).max(20) }).parse)
  .handler(async ({ data, context }) => { const s = await srv(); await s.assertFund(context.userId, data.fundId); return (await import("./bank-activity-suggestions.server")).approveBankSuggestions(context.userId, data.fundId, data.approvals, data.bulk); });

export const addLedgerEntryFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .validator(fund.extend({ entryDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), description: z.string().trim().min(2).max(300), category: z.string().max(80), direction: z.enum(["in", "out"]), amountCents: z.number().int().positive().max(1e13), bankTransactionId: uuid.nullable() }).parse)
  .handler(async ({ data, context }) => { const s = await srv(); await s.assertFund(context.userId, data.fundId); return s.addEntry(context.userId, data.fundId, data); });

export const voidLedgerEntryFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .validator(fund.extend({ id: uuid, reason: z.string().trim().min(3).max(500) }).parse)
  .handler(async ({ data, context }) => { const s = await srv(); await s.assertFund(context.userId, data.fundId); return s.voidEntry(context.userId, data.fundId, data.id, data.reason); });

export const lastRemindersFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).validator(fund.parse)
  .handler(async ({ data, context }) => { const s = await srv(); await s.assertFund(context.userId, data.fundId); return s.lastReminders(data.fundId); });

export const sendInvestorRemindersFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .validator(fund.extend({ onboardingIds: z.array(uuid).min(1).max(100) }).parse)
  .handler(async ({ data, context }) => { const s = await srv(); await s.assertFund(context.userId, data.fundId); return s.sendReminders(context.userId, data.fundId, data.onboardingIds); });

/** Fund EIN: only Harmonious staff and the fund's managers. The database RPC re-checks authority as the caller. */
export const fundEinFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .validator(fund.extend({ reveal: z.boolean().default(false) }).parse)
  .handler(async ({ data, context }) => {
    const s = await srv(); const a = await s.assertFund(context.userId, data.fundId);
    const d = await s.db();
    if (!a.staff) {
      const { fundMembershipAllows, fundAccessDb } = await import("@/lib/fund-access.server");
      const mgr = await fundMembershipAllows(await fundAccessDb(), context.userId, data.fundId, "manager");
      const { data: tm } = await d.from("fund_team_members").select("id").eq("user_id", context.userId).eq("offering_id", data.fundId).in("team_role", ["gp", "manager"]).is("removed_at", null).maybeSingle();
      if (!mgr && !tm) return { allowed: false as const };
    }
    const { data: row, error } = await (context.supabase as any).rpc("get_offering_entity_details", { p_offering_id: data.fundId }).maybeSingle();
    if (error) return { allowed: false as const };
    const r = (row ?? {}) as any;
    const ein = String(r.ein ?? "").replace(/\D/g, "");
    if (!ein) return { allowed: true as const, status: "not_recorded" as const };
    if (!a.staff && r.ein_review_status !== "approved") return { allowed: true as const, status: "in_review" as const };
    const fmt = `${ein.slice(0, 2)}-${ein.slice(2)}`;
    return { allowed: true as const, status: "recorded" as const, ein: data.reveal ? fmt : `••-•••${ein.slice(-4)}` };
  });

/** Account tab: approved financial statements, financial reviews and NAV for this fund (read-only). */
export const fundAccountFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).validator(fund.parse)
  .handler(async ({ data, context }) => {
    const s = await srv(); await s.assertFund(context.userId, data.fundId);
    // Financial statements, NAV and reviews are a paid service; a fund without it gets nothing back, not even counts.
    if (!(await (await import("@/lib/fund-paid-services.server")).fundServiceOpenFor(context.userId, data.fundId, "financial_statements"))) return { statements: [] as any[], reviews: [] as any[], nav: [] as any[], locked: true };
    const d = await s.db();
    const [st, rv, nav, rep] = await Promise.all([
      d.from("financial_statement_packages").select("id, period_type, period_start, period_end, status, approved_at").eq("offering_id", data.fundId).order("period_end", { ascending: false }).limit(24),
      d.from("financial_review_memos").select("id, title, period_start, period_end, status, decided_at").eq("offering_id", data.fundId).order("period_end", { ascending: false }).limit(24),
      d.from("nav_versions").select("id, as_of_date, period_label, status, net_asset_value_cents, cash_cents, investments_fair_value_cents, receivables_cents, other_assets_cents, total_liabilities_cents, nav_per_unit_cents").eq("offering_id", data.fundId).is("superseded_by_id", null).in("status", ["approved", "published"]).order("as_of_date", { ascending: true }).limit(24),
      d.from("fund_report_drafts").select("id, period_start, period_end, inputs, computed").eq("offering_id", data.fundId).eq("kind", "nav").eq("status", "approved").order("period_end", { ascending: true }).limit(24),
    ]);
    // Approved platform NAV reports feed the chart too; Harmonious NAV records win for the same date.
    const official = (nav.data ?? []) as any[];
    const dates = new Set(official.map((r) => String(r.as_of_date)));
    const fromReports = ((rep.data ?? []) as any[]).filter((r) => !dates.has(String(r.period_end))).map((r) => {
      const i = r.inputs ?? {}; const c = r.computed ?? {};
      return { id: r.id, as_of_date: r.period_end, period_label: null, status: "approved", net_asset_value_cents: c.navCents ?? 0,
        cash_cents: i.cash ?? 0, investments_fair_value_cents: i.investments_fv ?? 0, receivables_cents: i.receivables ?? 0, other_assets_cents: i.other_assets ?? 0,
        total_liabilities_cents: c.liabilitiesCents ?? i.liabilities ?? 0, nav_per_unit_cents: c.navPerUnitCents ?? null };
    });
    const merged = [...official, ...fromReports].sort((a, b) => String(a.as_of_date).localeCompare(String(b.as_of_date))).slice(-24);
    return { statements: (st.data ?? []) as any[], reviews: (rv.data ?? []) as any[], nav: merged, locked: false };
  });

export const investorLevelsFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).validator(fund.parse)
  .handler(async ({ data, context }) => { const s = await srv(); await s.assertFund(context.userId, data.fundId); return s.investorLevels(data.fundId); });

/** Subscription packet PDF (subscription-packet.server.ts): staff or this fund's managers; read-only, logged, no wire details. */
export const downloadSubscriptionPacketFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).validator(fund.parse)
  .handler(async ({ data, context }) => {
    const s = await srv(); await s.assertFund(context.userId, data.fundId);
    const d = await s.db();
    const { buildSubscriptionPacket } = await import("@/lib/subscription-packet.server");
    const r = await buildSubscriptionPacket(d, { fundId: data.fundId });
    await d.from("offering_audit_events").insert({ offering_id: data.fundId, actor_id: context.userId, event_type: "subscription_packet_downloaded", summary: "Subscription packet downloaded", changes: { included: r.included, missing: r.missing } }).then(() => null, () => null);
    return { fileName: r.fileName, base64: Buffer.from(r.bytes).toString("base64"), missing: r.missing, pages: null };
  });


export const assignBankLineFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .validator(fund.extend({ bankTransactionId: uuid, investor: uuid.nullable(), asset: z.string().max(200).nullable(), vendor: z.string().trim().max(120).nullable(), expected: z.object({ investor: uuid.nullable(), asset: uuid.nullable(), label: z.string().nullable(), vendor: z.string().nullable() }) }).parse)
  .handler(async ({ data, context }) => {
    const s = await srv(); await s.assertFund(context.userId, data.fundId);
    if ([data.investor, data.asset, data.vendor].filter(Boolean).length > 1) throw new Error("Choose one vendor, investor or asset.");
    if (data.vendor) {
      await (await import("./bank-line-assignment.server")).saveBankAssignment(context.userId, data.fundId, data.bankTransactionId, { investor: null, asset: null, label: null, vendor: data.vendor }, data.expected);
      return { ok: true, funding: "label_only", note: null };
    }
    return s.tagTransaction(context.userId, data.fundId, { bankTransactionId: data.bankTransactionId, onboardingId: data.investor, assetLabel: data.asset, expected: data.expected });
  });

export const bankAssignmentConflictsFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .validator(fund.extend({ after: uuid.nullable() }).parse)
  .handler(async ({ data, context }) => {
    const s = await srv(); await s.assertFund(context.userId, data.fundId);
    const { data: rows, error } = await (await s.db()).rpc("read_bank_assignment_conflicts", { p_fund: data.fundId, p_after: data.after });
    if (error) throw new Error("Couldn't load conflicting assignments. Try again.");
    return (rows ?? []) as any[];
  });
