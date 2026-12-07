import { canonicalizeApplications } from "@/lib/verification-status";
import { canonicalFundIds, liveLegacyApplications } from "@/lib/legacy-application-supersede";
/**
 * Server side of the Action Center (server-only module).
 *
 * Every item is read straight from the workflow record that owns it. Nothing is
 * written, no status is duplicated, and no due date appears unless the source
 * record actually holds one.
 *
 * Scope is resolved here, from the reader's own relationship records - the
 * browser never says which investor, fund, client or delegation it wants. A
 * collector that finds no relationship returns nothing at all.
 */

import { canonicalInvestmentAttention, investmentAttentionStep, type CanonicalInvestmentHome } from "@/lib/attention-investment";
import {
  ATTENTION_GAPS,
  buildAttentionItem,
  groupAttention,
  safeItems,
  plainStatus,
  type AttentionGap,
  type AttentionItem,
  type AttentionResult,
} from "@/lib/attention-model";
import { canAct } from "@/lib/delegated-access.server";
import {
  companyFeeProposalItems,
  companyInvoiceItems,
  OPEN_INVOICE_STATES,
  SETTLED_INVOICE_STATES,
} from "@/lib/company-actions";
import type { WorkspaceKind } from "@/lib/session-resolution";

const LIMIT = 100;

const rows = <T = any>(res: { data: any; error: any }): T[] => {
  if (res.error) throw new Error(res.error.message);
  return (res.data ?? []) as T[];
};

/** A source that fails (missing table, tightened policy) must not blank the page. */
async function safely<T>(load: () => Promise<T[]>): Promise<T[]> {
  try {
    return await load();
  } catch {
    return [];
  }
}

type Ctx = { userId: string; supabase: any };

type Names = { funds: Map<string, string>; clients: Map<string, string> };

async function names(s: any): Promise<Names> {
  const [offerings, clients] = await Promise.all([
    safely(async () => rows(await s.from("offerings").select("id, name"))),
    safely(async () => rows(await s.from("clients").select("id, name"))),
  ]);
  return {
    funds: new Map((offerings as any[]).map((f) => [f.id, f.name as string])),
    clients: new Map((clients as any[]).map((c) => [c.id, c.name as string])),
  };
}

const done = (value: unknown) => value === "approved" || value === "settled" || value === "verified";

/* ------------------------------------------------------------------ investor */

async function investorItems(ctx: Ctx, n: Names): Promise<AttentionItem[]> {
  const s = ctx.supabase;
  const out: AttentionItem[] = [];

  // One item per open investment, deep-linked to its next step.
  const investments = await safely(async () =>
    rows(
      await s
        .from("investor_onboardings")
        .select("id, offering_id, stage, funding_status, approved_to_fund_at, investor_reports_sent_at, updated_at")
        .eq("investor_user_id", ctx.userId)
        .not("stage", "in", "(closed,declined,cancelled)")
        .limit(LIMIT),
    ),
  );
  const approvedFunds = (investments as any[]).filter((i) => i.approved_to_fund_at).map((i) => i.offering_id as string);
  let release: Map<string, { available: boolean }> | null = null;
  if (approvedFunds.length) {
    try { release = await (await import("@/lib/wire-release.server")).wireReleaseStates(approvedFunds); } catch { release = null; }
  }
  // Same next step as the investor home card (and the investment page). The
  // stage-only rule below is used only if that read is unavailable.
  let home: Map<string, CanonicalInvestmentHome> | null = null;
  if ((investments as any[]).length) {
    try {
      const { investorDashboard } = await import("@/lib/dashboards.server");
      const d = await investorDashboard(ctx.userId);
      home = new Map((d.investments as any[]).map((i) => [String(i.id), i as CanonicalInvestmentHome]));
    } catch {
      home = null;
    }
  }
  for (const inv of investments as any[]) {
    const rel = release?.get(inv.offering_id);
    const canon = home?.get(String(inv.id));
    const step = canon
      ? canonicalInvestmentAttention(canon)
      : investmentAttentionStep({ ...inv, instructions_available: rel?.available === true });
    if (!step) continue;
    const fundName = n.funds.get(inv.offering_id) ?? null;
    out.push(
      buildAttentionItem({
        id: `investor-investment:${inv.id}`,
        source: "investor.investment",
        workspace: "investor" as WorkspaceKind,
        group: step.waiting ? "harmonious_working" : "needs_you",
        severity: step.waiting ? "info" : "action",
        title: `Complete your investment${fundName ? ` in ${fundName}` : ""}`,
        workflowState: String(inv.stage),
        status: step.status,
        sourceTable: "investor_onboardings",
        sourceId: inv.id,
        href: `/investment/${inv.id}?step=${step.step}`,
        at: inv.updated_at ?? null,
        fundName,
      }),
    );
  }

  const applications = await safely(async () =>
    rows(
      await s
        .from("investor_applications")
        .select(
          "id, offering_id, status, current_step, kyc_status, aml_status, accreditation_status, documents_status, funding_status, updated_at",
        )
        .eq("user_id", ctx.userId)
        .limit(LIMIT),
    ),
  );

  // A fund with a current investment record (any stage) is owned by that
  // record - the item above, or nothing once closed. The older application row
  // for the same fund must not add its own accreditation/funding prompts.
  const ownedFunds = await safely(async () =>
    rows(
      await s
        .from("investor_onboardings")
        .select("offering_id")
        .eq("investor_user_id", ctx.userId)
        .limit(500),
    ),
  );
  const ownedFundIds = canonicalFundIds(ownedFunds as any[]);
  const liveApplications = liveLegacyApplications(applications as any[], ownedFunds as any[]);

  for (const a of (await canonicalizeApplications(s, liveApplications, ctx.userId)) as any[]) {
    const fundName = n.funds.get(a.offering_id) ?? null;
    const base = {
      workspace: "investor" as WorkspaceKind,
      sourceTable: "investor_applications",
      sourceId: a.id,
      href: "/my-funds",
      at: a.updated_at ?? null,
      fundName,
    };

    if (!done(a.kyc_status)) {
      out.push(
        buildAttentionItem({
          ...base,
          id: `investor-kyc:${a.id}`,
          source: "investor.identity",
          group: (a.kyc_status === "pending" || a.kyc_status === "review") ? "harmonious_working" : "needs_you",
          severity: (a.kyc_status === "pending" || a.kyc_status === "review") ? "info" : "action",
          title: "Identity verification",
          workflowState: String(a.kyc_status ?? "kyc_required"),
          status:
            (a.kyc_status === "pending" || a.kyc_status === "review")
              ? plainStatus("kyc_pending")
              : plainStatus("kyc_required"),
          href: "/onboarding/kyc",
        }),
      );
    }

    if (!done(a.aml_status) && done(a.kyc_status)) {
      out.push(
        buildAttentionItem({
          ...base,
          id: `investor-aml:${a.id}`,
          source: "investor.screening",
          group: "harmonious_working",
          severity: "info",
          title: "Screening",
          workflowState: String(a.aml_status ?? "aml_pending"),
          status: plainStatus("aml_pending"),
        }),
      );
    }

    if (!done(a.accreditation_status)) {
      const pending = a.accreditation_status === "pending";
      out.push(
        buildAttentionItem({
          ...base,
          id: `investor-accreditation:${a.id}`,
          source: "investor.accreditation",
          group: pending ? "harmonious_working" : "needs_you",
          severity: pending ? "info" : "action",
          title: "Accreditation",
          workflowState: String(a.accreditation_status ?? "accreditation_required"),
          status: plainStatus(pending ? "accreditation_pending" : "accreditation_required"),
          href: "/onboarding/accreditation",
        }),
      );
    }

    if (a.funding_status && !done(a.funding_status)) {
      const working = a.funding_status === "processing";
      out.push(
        buildAttentionItem({
          ...base,
          id: `investor-funding:${a.id}`,
          source: "investor.funding",
          group: working ? "harmonious_working" : "needs_you",
          severity: working ? "info" : "action",
          title: fundName ? `Funding · ${fundName}` : "Funding",
          workflowState: String(a.funding_status),
          href: "/onboarding/funding",
        }),
      );
    }
  }

  const applicationIds = (applications as any[]).map((a) => a.id);
  const supersededIds = new Set(
    (applications as any[]).filter((a) => a.offering_id && ownedFundIds.has(String(a.offering_id))).map((a) => a.id),
  );

  if (applicationIds.length) {
    const verifications = await safely(async () =>
      rows(
        await s
          .from("kyc_verifications")
          .select(
            "id, application_id, person_id, status, harmonious_decision, document_expired, document_expiration_date, updated_at",
          )
          .in("application_id", applicationIds)
          .limit(LIMIT),
      ),
    );
    // A review flag on a leftover per-investment check is stale once the person's one ID check is approved.
    const { identityApprovedPersons } = await import("@/lib/person-verification.server");
    const idApproved = await safely(async () => [...(await identityApprovedPersons((verifications as any[]).map((v) => v.person_id).filter(Boolean)))]);
    const idApprovedSet = new Set(idApproved as string[]);
    for (const v of verifications as any[]) {
      if (!v.document_expired && v.harmonious_decision !== "review_required") continue;
      if (!v.document_expired && v.person_id && idApprovedSet.has(v.person_id)) continue;
      // A review flag on a superseded record is stale; an expired ID is still a real fact.
      if (!v.document_expired && supersededIds.has(v.application_id)) continue;
      out.push(
        buildAttentionItem({
          id: `investor-id-document:${v.id}`,
          source: "investor.identity.document",
          workspace: "investor",
          group: v.document_expired ? "needs_you" : "harmonious_working",
          severity: v.document_expired ? "critical" : "info",
          title: "Government ID",
          workflowState: v.document_expired ? "kyc_expired" : "review_required",
          sourceTable: "kyc_verifications",
          sourceId: v.id,
          href: "/onboarding/kyc",
          at: v.updated_at ?? null,
          ...(v.document_expiration_date
            ? {
                dueDate: String(v.document_expiration_date),
                dueDateSource: "kyc_verifications.document_expiration_date",
              }
            : {}),
        }),
      );
    }

    const accreditations = await safely(async () =>
      rows(
        await s
          .from("accreditation_records")
          .select("id, application_id, status, expires_at, updated_at")
          .in("application_id", applicationIds)
          .limit(LIMIT),
      ),
    );
    for (const r of accreditations as any[]) {
      if (r.status !== "verified" || !r.expires_at) continue;
      out.push(
        buildAttentionItem({
          id: `investor-accreditation-expiry:${r.id}`,
          source: "investor.accreditation.expiry",
          workspace: "investor",
          group: "waiting_third_party",
          severity: "info",
          title: "Accreditation expiry",
          workflowState: "verified",
          status: "Your accreditation is on file and has an expiry date",
          sourceTable: "accreditation_records",
          sourceId: r.id,
          href: "/onboarding/accreditation",
          at: r.updated_at ?? null,
          dueDate: String(r.expires_at),
          dueDateSource: "accreditation_records.expires_at",
        }),
      );
    }
  }

  const signers = await safely(async () =>
    rows(
      await s
        .from("document_signature_signers")
        .select("id, offering_id, status, required, signed_at, last_event_at, updated_at")
        .eq("signer_user_id", ctx.userId)
        .limit(LIMIT),
    ),
  );
  // An open investment's own item already leads to its Sign step, so an
  // outstanding signature for that fund is not listed a second time.
  const openInvestmentFunds = new Set((investments as any[]).map((i) => String(i.offering_id)));
  for (const sg of signers as any[]) {
    const state = String(sg.status ?? "pending");
    const outstanding = state === "pending" || state === "sent";
    if (!outstanding && state !== "signed") continue;
    if (outstanding && sg.offering_id && openInvestmentFunds.has(String(sg.offering_id))) continue;
    out.push(
      buildAttentionItem({
        id: `investor-signature:${sg.id}`,
        source: "investor.signature",
        workspace: "investor",
        group: outstanding ? "needs_you" : "recently_completed",
        severity: outstanding ? "action" : "info",
        title: "Agreement signature",
        workflowState: state,
        status: outstanding ? plainStatus("out_for_signature") : plainStatus("signed"),
        sourceTable: "document_signature_signers",
        sourceId: sg.id,
        href: "/documents",
        at: sg.last_event_at ?? sg.signed_at ?? sg.updated_at ?? null,
        fundName: sg.offering_id ? (n.funds.get(sg.offering_id) ?? null) : null,
      }),
    );
  }

  const callLines = await safely(async () =>
    rows(
      await s
        .from("capital_call_lines")
        .select("id, offering_id, status, due_date, updated_at")
        .eq("investor_user_id", ctx.userId)
        .limit(LIMIT),
    ),
  );
  for (const line of callLines as any[]) {
    const state = String(line.status ?? "");
    if (state === "received" || state === "cancelled") continue;
    out.push(
      buildAttentionItem({
        id: `investor-call:${line.id}`,
        source: "investor.capital_call",
        workspace: "investor",
        group: "needs_you",
        severity: "action",
        title: "Capital call",
        workflowState: state || "published",
        status: plainStatus(state || "published"),
        sourceTable: "capital_call_lines",
        sourceId: line.id,
        href: "/capital",
        at: line.updated_at ?? null,
        fundName: line.offering_id ? (n.funds.get(line.offering_id) ?? null) : null,
        ...(line.due_date
          ? { dueDate: String(line.due_date), dueDateSource: "capital_call_lines.due_date" }
          : {}),
      }),
    );
  }

  const expected = await safely(async () =>
    rows(
      await s
        .from("expected_fundings")
        .select("id, offering_id, status, expected_by, updated_at")
        .eq("investor_user_id", ctx.userId)
        .limit(LIMIT),
    ),
  );
  for (const e of expected as any[]) {
    const state = String(e.status ?? "");
    if (state === "settled" || state === "cancelled") continue;
    const working = state === "processing" || state === "matched";
    out.push(
      buildAttentionItem({
        id: `investor-expected:${e.id}`,
        source: "investor.transfer",
        workspace: "investor",
        group: working ? "harmonious_working" : "needs_you",
        severity: working ? "info" : "action",
        title: "Transfer",
        workflowState: state || "awaiting_wire",
        status: plainStatus(working ? "processing" : "awaiting_wire"),
        sourceTable: "expected_fundings",
        sourceId: e.id,
        href: "/capital",
        at: e.updated_at ?? null,
        fundName: e.offering_id ? (n.funds.get(e.offering_id) ?? null) : null,
        ...(e.expected_by
          ? { dueDate: String(e.expected_by), dueDateSource: "expected_fundings.expected_by" }
          : {}),
      }),
    );
  }

  const statements = await safely(async () =>
    rows(
      await s
        .from("investor_statements")
        .select("id, offering_id, status, period_end, published_at, updated_at")
        .eq("investor_user_id", ctx.userId)
        .eq("status", "published")
        .order("published_at", { ascending: false })
        .limit(5),
    ),
  );
  for (const st of statements as any[]) {
    out.push(
      buildAttentionItem({
        id: `investor-statement:${st.id}`,
        source: "investor.statement",
        workspace: "investor",
        group: "recently_completed",
        severity: "info",
        title: st.period_end ? `Statement to ${st.period_end}` : "Investor statement",
        workflowState: "published",
        status: "Your statement is available",
        sourceTable: "investor_statements",
        sourceId: st.id,
        href: "/investor-reporting",
        at: st.published_at ?? st.updated_at ?? null,
        fundName: st.offering_id ? (n.funds.get(st.offering_id) ?? null) : null,
      }),
    );
  }

  const taxDocs = await safely(async () =>
    rows(
      await s
        .from("fund_tax_documents")
        .select("id, offering_id, doc_type, tax_year, review_status, updated_at")
        .eq("investor_user_id", ctx.userId)
        .order("updated_at", { ascending: false })
        .limit(5),
    ),
  );
  for (const d of taxDocs as any[]) {
    out.push(
      buildAttentionItem({
        id: `investor-tax-doc:${d.id}`,
        source: "investor.tax_document",
        workspace: "investor",
        group: "recently_completed",
        severity: "info",
        title: `${d.doc_type ?? "Tax document"}${d.tax_year ? ` ${d.tax_year}` : ""}`,
        workflowState: String(d.review_status ?? "available"),
        status: "Your tax document is available",
        sourceTable: "fund_tax_documents",
        sourceId: d.id,
        href: "/documents",
        at: d.updated_at ?? null,
        fundName: d.offering_id ? (n.funds.get(d.offering_id) ?? null) : null,
      }),
    );
  }

  out.push(...(await safely(() => preparedInvestorItems(ctx, investments as any[], n))));
  return out;
}

/* -------------------------------------------------------------- fund manager */

async function fundManagerItems(ctx: Ctx, n: Names): Promise<AttentionItem[]> {
  const s = ctx.supabase;
  const out: AttentionItem[] = [];

  const managed = await safely(async () => {
    const { exactManagerFundIds, fundAccessDb } = await import("@/lib/fund-access.server");
    return (await exactManagerFundIds(await fundAccessDb(), ctx.userId)).map((offering_id) => ({ offering_id }));
  });
  // Own fund setup requests (RLS limits to the reader's firm).
  const requests = await safely(async () =>
    rows(
      await s
        .from("fund_requests")
        .select("id, fund_name, status, updated_at, created_by")
        .eq("created_by", ctx.userId)
        .in("status", ["submitted", "sow_issued"])
        .limit(LIMIT),
    ),
  );
  for (const r of requests as any[]) {
    out.push(
      buildAttentionItem({
        id: `manager-fund-request:${r.id}`,
        source: "manager.fund_request",
        workspace: "fund_manager",
        group: "harmonious_working",
        severity: "info",
        title: `Setting up ${r.fund_name}`,
        workflowState: String(r.status),
        status: "Harmonious is reviewing your fund request",
        sourceTable: "fund_requests",
        sourceId: r.id,
        href: `/manager/fund-setup/${r.id}`,
        at: r.updated_at ?? null,
      }),
    );
  }

  const fundIds = [...new Set((managed as any[]).map((m) => String(m.offering_id)))];
  if (!fundIds.length) return out;

  const fundName = (id: string | null) => (id ? (n.funds.get(id) ?? null) : null);

  // Home and the fund overview share these canonical setup actions. Each read
  // is still authorized for the exact managed fund; a failed source stays isolated.
  const setupGroups = await Promise.all(fundIds.map((offeringId) => safely(async () => {
    const { data: entity } = await s.rpc("get_offering_entity_details", { p_offering_id: offeringId }).maybeSingle();
    const overview = await (await import("@/lib/fund-setup-canonical.server")).fundSetupOverview(ctx.userId, offeringId, Boolean((entity as any)?.ein));
    const { managerSetupWork } = await import("@/lib/fund-manager-responsibility");
    return managerSetupWork(overview.statuses).map((item) => ({ offeringId, item }));
  })));
  for (const { offeringId, item } of setupGroups.flat()) {
    const href = item.area === "documents"
      ? `/manager/fund/${offeringId}/documents`
      : item.area === "banking"
        ? `/manager/fund-banking/${offeringId}`
        : `/manager/fund/${offeringId}/settings`;
    out.push(buildAttentionItem({
      id: `manager-setup:${offeringId}:${item.id}`,
      source: "manager.fund_setup",
      workspace: "fund_manager",
      group: "needs_you",
      severity: "action",
      title: item.title,
      workflowState: "setup_in_progress",
      status: item.review ? "Fund setup is ready for your review" : "Fund setup needs information from you",
      sourceTable: "offerings",
      sourceId: offeringId,
      href,
      at: null,
      fundId: offeringId,
      fundName: fundName(offeringId),
    }));
  }

  const { CLOSED_ONBOARDING_STAGES, belongsInWorkQueue, onboardingInvestorName, onboardingWaitingStatus, managerOnboardingFundTurn } = await import(
    "@/lib/manager-onboarding-attention"
  );
  const onboardings = (
    await safely(async () =>
      rows(
        await s
          .from("investor_onboardings")
          .select("id, offering_id, application_id, stage, funding_status, person_id, investment_profile_id, executed_snapshot, last_activity_at, updated_at")
          .in("offering_id", fundIds)
          .eq("is_test_investor", false)
          .is("closed_at", null)
          .is("removed_at", null)
          .is("merged_into_onboarding_id", null)
          .not("stage", "in", `(${CLOSED_ONBOARDING_STAGES.join(",")})`)
          .limit(LIMIT),
      ),
    )
  ).filter((o: any) => belongsInWorkQueue(o));
  // Names for investors in funds this reader manages (rows above are already
  // limited to those funds); managers have no direct read on person records.
  const personIds = [...new Set((onboardings as any[]).map((o) => o.person_id).filter(Boolean))];
  const profileIds = [...new Set((onboardings as any[]).map((o) => o.investment_profile_id).filter(Boolean))];
  const people = new Map<string, any>();
  const profiles = new Map<string, any>();
  if (personIds.length || profileIds.length) {
    try {
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const d = supabaseAdmin as any;
      const [pp, pr] = await Promise.all([
        personIds.length
          ? d.from("persons").select("id, preferred_name, legal_first_name, legal_last_name, email").in("id", personIds)
          : { data: [] },
        profileIds.length ? d.from("investment_profiles").select("id, legal_name, display_label").in("id", profileIds) : { data: [] },
      ]);
      for (const p of (pp.data ?? []) as any[]) people.set(p.id, p);
      for (const p of (pr.data ?? []) as any[]) profiles.set(p.id, p);
    } catch {
      /* names are display-only; fall back below */
    }
  }
  const signedApplicationIds = new Set<string>();
  for (const o of onboardings as any[]) {
    const stage = String(o.stage ?? "");
    // One source of truth: the investment's own record. Once the investor has
    // signed (executed snapshot saved), the next move is the fund's, never the investor's.
    const fundTurn = managerOnboardingFundTurn(stage, o.executed_snapshot != null);
    if (fundTurn && o.application_id) signedApplicationIds.add(String(o.application_id));
    out.push(
      buildAttentionItem({
        id: `manager-onboarding:${o.id}`,
        source: "manager.onboarding",
        workspace: "fund_manager",
        group: fundTurn ? "needs_you" : "waiting_third_party",
        severity: fundTurn ? "action" : "info",
        title: onboardingInvestorName(profiles.get(o.investment_profile_id), people.get(o.person_id)),
        workflowState: stage,
        status: fundTurn ? (await import("@/lib/investment-lifecycle")).SIGNING_PHASE_LABEL.awaiting_countersign : onboardingWaitingStatus(stage),
        sourceTable: "investor_onboardings",
        sourceId: o.id,
        href: `/manager/fund/${o.offering_id}/investor/${o.id}`,
        at: o.last_activity_at ?? o.updated_at ?? null,
        fundId: o.offering_id, fundName: fundName(o.offering_id),
      }),
    );
  }

  const calls = await safely(async () =>
    rows(
      await s
        .from("capital_calls")
        .select("id, offering_id, status, due_date, title, updated_at")
        .in("offering_id", fundIds)
        .not("status", "in", "(closed,cancelled,superseded)")
        .limit(LIMIT),
    ),
  );
  for (const c of calls as any[]) {
    const state = String(c.status ?? "");
    out.push(
      buildAttentionItem({
        id: `manager-call:${c.id}`,
        source: "manager.capital_call",
        workspace: "fund_manager",
        group: state === "published" ? "waiting_third_party" : "harmonious_working",
        severity: "info",
        title: c.title ? `Capital call · ${c.title}` : "Capital call",
        workflowState: state,
        status:
          state === "published"
            ? "Issued: waiting for investor transfers"
            : plainStatus(state),
        sourceTable: "capital_calls",
        sourceId: c.id,
        href: "/manager/capital",
        at: c.updated_at ?? null,
        fundId: c.offering_id, fundName: fundName(c.offering_id),
        ...(c.due_date ? { dueDate: String(c.due_date), dueDateSource: "capital_calls.due_date" } : {}),
      }),
    );
  }

  const reconciliations = await safely(async () =>
    rows(
      await s
        .from("bank_reconciliations")
        .select("id, offering_id, status, updated_at")
        .in("offering_id", fundIds)
        .not("status", "in", "(reconciled,posted)")
        .limit(LIMIT),
    ),
  );
  for (const r of reconciliations as any[]) {
    out.push(
      buildAttentionItem({
        id: `manager-reconciliation:${r.id}`,
        source: "manager.reconciliation",
        workspace: "fund_manager",
        group: "harmonious_working",
        severity: "info",
        title: "Bank transfer being confirmed",
        workflowState: String(r.status ?? ""),
        sourceTable: "bank_reconciliations",
        sourceId: r.id,
        href: "/manager/capital",
        at: r.updated_at ?? null,
        fundName: fundName(r.offering_id),
      }),
    );
  }

  const navs = await safely(async () =>
    rows(
      await s
        .from("nav_versions")
        .select("id, offering_id, status, as_of_date, updated_at")
        .in("offering_id", fundIds)
        .order("updated_at", { ascending: false })
        .limit(20),
    ),
  );
  for (const v of navs as any[]) {
    const state = String(v.status ?? "");
    const finished = state === "approved" || state === "published";
    out.push(
      buildAttentionItem({
        id: `manager-nav:${v.id}`,
        source: "manager.nav",
        workspace: "fund_manager",
        group: finished ? "recently_completed" : "harmonious_working",
        severity: "info",
        title: v.as_of_date ? `NAV as at ${v.as_of_date}` : "NAV",
        workflowState: state,
        status: finished ? "Approved" : "Harmonious is preparing this valuation",
        sourceTable: "nav_versions",
        sourceId: v.id,
        href: "/manager/reporting",
        at: v.updated_at ?? null,
        fundName: fundName(v.offering_id),
      }),
    );
  }

  const reports = await safely(async () =>
    rows(
      await s
        .from("financial_reports")
        .select("id, offering_id, status, period_end, updated_at")
        .in("offering_id", fundIds)
        .order("updated_at", { ascending: false })
        .limit(20),
    ),
  );
  for (const r of reports as any[]) {
    const state = String(r.status ?? "");
    const published = state === "published";
    out.push(
      buildAttentionItem({
        id: `manager-report:${r.id}`,
        source: "manager.reporting",
        workspace: "fund_manager",
        group: published ? "recently_completed" : "harmonious_working",
        severity: "info",
        title: r.period_end ? `Reporting to ${r.period_end}` : "Financial reporting",
        workflowState: state,
        status: published ? "Published" : "Harmonious is preparing your reporting",
        sourceTable: "financial_reports",
        sourceId: r.id,
        href: "/manager/reporting",
        at: r.updated_at ?? null,
        fundName: fundName(r.offering_id),
        ...(r.period_end
          ? { dueDate: String(r.period_end), dueDateSource: "financial_reports.period_end" }
          : {}),
      }),
    );
  }

  const distributions = await safely(async () =>
    rows(
      await s
        .from("distribution_batches")
        .select("id, offering_id, status, payment_date, title, updated_at")
        .in("offering_id", fundIds)
        .order("updated_at", { ascending: false })
        .limit(20),
    ),
  );
  for (const d of distributions as any[]) {
    const state = String(d.status ?? "");
    const finished = state === "completed";
    out.push(
      buildAttentionItem({
        id: `manager-distribution:${d.id}`,
        source: "manager.distribution",
        workspace: "fund_manager",
        group: finished ? "recently_completed" : "harmonious_working",
        severity: state === "manager_approval" ? "action" : "info",
        title: d.title ? `Distribution · ${d.title}` : "Distribution",
        workflowState: state,
        status:
          state === "manager_approval"
            ? "Waiting for your approval"
            : finished
              ? "Paid and recorded"
              : "Harmonious is working on this distribution",
        sourceTable: "distribution_batches",
        sourceId: d.id,
        href: "/manager/distributions",
        at: d.updated_at ?? null,
        fundId: d.offering_id, fundName: fundName(d.offering_id),
      }),
    );
  }

  // Countersignatures: only after Box confirms the investor signed, only for
  // the named signatory who is still assigned to that fund.
  const managedIds = new Set((managed as any[]).map((m) => m.offering_id));
  const countersign = await safely(async () =>
    rows(
      await s
        .from("document_signature_signers")
        .select("id, signature_id, offering_id, offering_document_id, status, updated_at, application_id")
        .eq("signer_user_id", ctx.userId)
        .eq("role_key", "fund_manager")
        .eq("status", "sent")
        .limit(LIMIT),
    ),
  );
  const { supabaseAdmin: adminDb } = await import("@/integrations/supabase/client.server");
  const { managerApprovedSigned } = await import("@/lib/investor-document-review.server");
  for (const c of countersign as any[]) {
    if (!managedIds.has(c.offering_id)) continue;
    if (c.application_id && signedApplicationIds.has(String(c.application_id))) {
      const ob = (onboardings as any[]).find((o) => String(o.application_id) === String(c.application_id));
      if (ob) { const i = out.findIndex((x) => x.id === `manager-onboarding:${ob.id}`); if (i >= 0) out.splice(i, 1); }
    }
    // Approve or decline first; the countersignature opens only after approval.
    const approved = await (async () => { try {
      const { data: inv } = await (adminDb as any).from("document_signature_signers").select("signed_at").eq("signature_id", c.signature_id).eq("role_key", "investor").maybeSingle();
      const { data: ob } = await (adminDb as any).from("investor_onboardings").select("id").eq("application_id", c.application_id).is("removed_at", null).maybeSingle();
      return ob ? await managerApprovedSigned(adminDb, ob.id, c.offering_document_id, inv?.signed_at ?? null) : false;
    } catch { return false; } })();
    if (approved !== true) {
      out.push(buildAttentionItem({
        id: `manager-signed-review:${c.id}`, source: "manager.countersign", workspace: "fund_manager", group: "needs_you", severity: "action",
        title: `Investor signed | approve or decline | ${fundName(c.offering_id) ?? "Fund"}`, workflowState: "awaiting_fund_manager",
        status: "The investor has signed. Approve or decline under Approvals.", sourceTable: "document_signature_signers", sourceId: c.id,
        href: `/manager/fund/${c.offering_id}/approvals`, at: c.updated_at ?? null, fundId: c.offering_id, fundName: fundName(c.offering_id),
      }));
      continue;
    }
    out.push(
      buildAttentionItem({
        id: `manager-countersign:${c.id}`,
        source: "manager.countersign",
        workspace: "fund_manager",
        group: "needs_you",
        severity: "action",
        title: `Signature required | ${fundName(c.offering_id) ?? "Fund"}`,
        workflowState: "awaiting_fund_manager",
        status: "The investor has signed. Review & countersign.",
        sourceTable: "document_signature_signers",
        sourceId: c.id,
        href: `/manager/countersign/${c.id}`,
        at: c.updated_at ?? null,
        fundId: c.offering_id, fundName: fundName(c.offering_id),
      }),
    );
  }

  // Prepared-investor workflow: drafts to send and exact-signatory countersigning.
  out.push(...(await safely(() => preparedManagerItems(ctx, fundIds, fundName))));
  return out;
}

/* ------------------------------------------------------------------- company */

async function companyItems(ctx: Ctx, n: Names): Promise<AttentionItem[]> {
  const s = ctx.supabase;
  const out: AttentionItem[] = [];

  const [memberships, capAccess] = await Promise.all([
    safely(async () => rows(await s.from("client_users").select("client_id").is("revoked_at", null).eq("user_id", ctx.userId))),
    safely(async () =>
      rows(
        await s
          .from("cap_holder_access")
          .select("client_id, revoked_at")
          .eq("user_id", ctx.userId),
      ),
    ),
  ]);
  const clientIds = [
    ...new Set([
      ...(memberships as any[]).map((m) => String(m.client_id)),
      ...(capAccess as any[]).filter((c) => !c.revoked_at).map((c) => String(c.client_id)),
    ]),
  ];
  if (!clientIds.length) return out;

  const clientName = (id: string | null) => (id ? (n.clients.get(id) ?? null) : null);

  // Cap table started but no securities recorded yet.
  const setupCompanies = await safely(async () =>
    rows(await s.from("ct_companies").select("id, name, client_id, updated_at").in("client_id", clientIds).eq("is_demo", false).limit(LIMIT)),
  );
  if ((setupCompanies as any[]).length) {
    const secs = await safely(async () =>
      rows(await s.from("ct_securities").select("company_id").in("company_id", (setupCompanies as any[]).map((c) => c.id)).limit(1000)),
    );
    const withSecs = new Set((secs as any[]).map((x) => x.company_id));
    for (const c of setupCompanies as any[]) {
      if (withSecs.has(c.id)) continue;
      out.push(
        buildAttentionItem({
          id: `company-captable-setup:${c.id}`,
          source: "company.cap_table_setup",
          workspace: "company",
          group: "needs_you",
          severity: "action",
          title: "Complete cap table setup",
          workflowState: "no_securities",
          status: "Add stakeholders and issue securities to show ownership",
          sourceTable: "ct_companies",
          sourceId: c.id,
          href: "/client/cap-table/securities",
          at: c.updated_at ?? null,
          clientName: clientName(c.client_id),
        }),
      );
    }
  }

  const intakes = await safely(async () =>
    rows(
      await s
        .from("client_intake_requests")
        .select("id, client_id, status, summary, updated_at")
        .in("client_id", clientIds)
        .limit(LIMIT),
    ),
  );
  for (const r of intakes as any[]) {
    const state = String(r.status ?? "");
    if (state === "converted" || state === "declined") continue;
    out.push(
      buildAttentionItem({
        id: `company-intake:${r.id}`,
        source: "company.service_request",
        workspace: "company",
        group: state === "scoped" ? "needs_you" : "harmonious_working",
        severity: state === "scoped" ? "action" : "info",
        title: r.summary ? `Service request · ${r.summary}` : "Service request",
        workflowState: state,
        status:
          state === "scoped"
            ? "Harmonious has scoped this, your approval is needed"
            : "Harmonious is reviewing your request",
        sourceTable: "client_intake_requests",
        sourceId: r.id,
        href: "/client/services",
        at: r.updated_at ?? null,
        clientName: clientName(r.client_id),
      }),
    );
  }

  // Billing and fee proposals belong to the client engagement, so they are
  // read only for clients this person is a member of (client_users) - never
  // for cap-table-only access. The database policy enforces the same scope.
  const engagementClientIds = [...new Set((memberships as any[]).map((m) => String(m.client_id)))];
  if (engagementClientIds.length) {
    const [invoices, requests, catalog] = await Promise.all([
      safely(async () =>
        rows(
          await s
            .from("invoices")
            .select("id, client_id, status, number, due_date, client_approved_at, updated_at")
            .in("client_id", engagementClientIds)
            .in("status", [...OPEN_INVOICE_STATES, ...SETTLED_INVOICE_STATES])
            .limit(LIMIT),
        ),
      ),
      safely(async () =>
        rows(
          await s
            .from("service_requests")
            .select("id, client_id, service_key, status, updated_at")
            .in("client_id", engagementClientIds)
            .limit(LIMIT),
        ),
      ),
      safely(async () => rows(await s.from("service_catalog").select("key, name"))),
    ]);
    const catalogName = new Map((catalog as any[]).map((c) => [String(c.key), String(c.name)]));
    const serviceName = (key: string | null) =>
      (key && catalogName.get(key)) || String(key ?? "service").replace(/_/g, " ");
    out.push(...companyInvoiceItems(invoices as any[], clientName));
    out.push(...companyFeeProposalItems(requests as any[], serviceName, clientName));
  }

  const companies = await safely(async () =>
    rows(await s.from("ct_companies").select("id, client_id").in("client_id", clientIds)),
  );
  const companyIds = (companies as any[]).map((c) => String(c.id));
  if (companyIds.length) {
    const exceptions = await safely(async () =>
      rows(
        await s
          .from("ct_concierge_exceptions")
          .select("id, company_id, status, question, updated_at")
          .in("company_id", companyIds)
          .neq("status", "resolved")
          .limit(LIMIT),
      ),
    );
    for (const e of exceptions as any[]) {
      out.push(
        buildAttentionItem({
          id: `company-cap-exception:${e.id}`,
          source: "company.cap_table_question",
          workspace: "company",
          group: "needs_you",
          severity: "action",
          title: "Cap table question",
          workflowState: String(e.status ?? "open"),
          status: "Harmonious has a question about your cap table",
          sourceTable: "ct_concierge_exceptions",
          sourceId: e.id,
          href: "/client/cap-table",
          at: e.updated_at ?? null,
        }),
      );
    }

    const cases = await safely(async () =>
      rows(
        await s
          .from("ct_concierge_cases")
          .select("id, company_id, stage, review_status, target_date, updated_at")
          .in("company_id", companyIds)
          .limit(LIMIT),
      ),
    );
    for (const c of cases as any[]) {
      const review = String(c.review_status ?? "");
      const waitingOnFounder = review === "sent_for_review";
      out.push(
        buildAttentionItem({
          id: `company-cap-case:${c.id}`,
          source: "company.cap_table_migration",
          workspace: "company",
          group: waitingOnFounder ? "needs_you" : "harmonious_working",
          severity: waitingOnFounder ? "action" : "info",
          title: "Cap table preparation",
          workflowState: review || String(c.stage ?? ""),
          status: waitingOnFounder
            ? "Harmonious has prepared your cap table for your review"
            : "Harmonious is preparing your cap table",
          sourceTable: "ct_concierge_cases",
          sourceId: c.id,
          href: "/client/cap-table",
          at: c.updated_at ?? null,
          ...(c.target_date
            ? { dueDate: String(c.target_date), dueDateSource: "ct_concierge_cases.target_date" }
            : {}),
        }),
      );
    }
  }

  return out;
}

/* -------------------------------------------------------------- professional */

/**
 * A professional sees one section per delegation, never a blended list. Each
 * client's items are fetched only after `canAct` proves this delegation carries
 * the matching read permission, and the delegation id travels with every item
 * so nothing can be shown outside the context that authorized it.
 */
async function professionalItems(ctx: Ctx): Promise<AttentionItem[]> {
  const s = ctx.supabase;
  const out: AttentionItem[] = [];

  const delegations = await safely(async () =>
    rows(
      await s
        .from("delegations")
        .select("id, principal_user_id, status, acceptance_state, expires_at, updated_at")
        .eq("delegate_user_id", ctx.userId)
        .limit(50),
    ),
  );

  for (const d of delegations as any[]) {
    // The stored acceptance states are awaiting_acceptance / renewal_required
    // (the old check compared against "pending", which is never stored).
    if (d.acceptance_state === "awaiting_acceptance" || d.acceptance_state === "renewal_required") {
      out.push(
        buildAttentionItem({
          id: `professional-acceptance:${d.id}`,
          source: "professional.acceptance",
          workspace: "professional",
          group: "needs_you",
          severity: "action",
          title: "Delegation awaiting your acceptance",
          workflowState: String(d.acceptance_state),
          status: "A client has asked you to act for them",
          sourceTable: "delegations",
          sourceId: d.id,
          href: "/professional/acceptance",
          at: d.updated_at ?? null,
          delegationId: d.id,
        }),
      );
      continue;
    }
    if (d.status !== "active") continue;
    // Only accepted (or acceptance-not-required) delegations carry authority.
    if (d.acceptance_state !== "accepted" && d.acceptance_state !== "not_required") continue;

    const decision = await canAct(ctx.userId, "view_compliance_status", {
      type: "person",
      id: String(d.principal_user_id),
    });
    if (!decision.allowed || decision.delegationId !== d.id) continue;

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const person = await safely(async () =>
      rows(
        await (supabaseAdmin as any)
          .from("profiles")
          .select("user_id, legal_name")
          .eq("user_id", d.principal_user_id)
          .limit(1),
      ),
    );
    const onBehalfOf = ((person as any[])[0]?.legal_name as string | undefined) ?? "Your client";

    const applications = await safely(async () =>
      rows(
        await (supabaseAdmin as any)
          .from("investor_applications")
          .select("id, offering_id, kyc_status, accreditation_status, updated_at")
          .eq("user_id", d.principal_user_id)
          .limit(20),
      ),
    );
    const principalFunds = await safely(async () =>
      rows(
        await (supabaseAdmin as any)
          .from("investor_onboardings")
          .select("offering_id")
          .eq("investor_user_id", d.principal_user_id)
          .limit(500),
      ),
    );
    const principalLive = liveLegacyApplications(applications as any[], principalFunds as any[]);
    for (const a of (await canonicalizeApplications(supabaseAdmin, principalLive, d.principal_user_id)) as any[]) {
      if (done(a.kyc_status) && done(a.accreditation_status)) continue;
      out.push(
        buildAttentionItem({
          id: `professional-compliance:${d.id}:${a.id}`,
          source: "professional.compliance",
          workspace: "professional",
          group: "waiting_third_party",
          severity: "info",
          title: "Client verification outstanding",
          workflowState: done(a.kyc_status) ? "accreditation_required" : "kyc_required",
          status: done(a.kyc_status)
            ? "Accreditation evidence is still needed from your client"
            : "Identity verification is still needed from your client",
          sourceTable: "investor_applications",
          sourceId: a.id,
          href: "/professional/profiles",
          at: a.updated_at ?? null,
          delegationId: d.id,
          onBehalfOf,
        }),
      );
    }
  }

  return out;
}

/* -------------------------------------------------------------------- entry */

/**
 * Builds the Action Center for one workspace. The workspace itself is settled
 * by the caller from the reader's own relationship records.
 */
export async function attentionFor(ctx: Ctx, workspace: WorkspaceKind): Promise<AttentionResult> {
  const gaps: AttentionGap[] = [];
  let items: AttentionItem[] = [];

  if (workspace === "operations") {
    // Operations keeps its own precise work queue; the Action Center does not
    // duplicate it.
    return {
      workspace,
      groups: groupAttention([]),
      gaps: [
        {
          area: "Operations",
          message: "Operations work is shown in the Operations work queue.",
        },
      ],
      generatedAt: new Date().toISOString(),
    };
  }

  const n = await names(ctx.supabase);

  if (workspace === "investor") {
    // Investors are not shown internal "not configured yet" notes; they read as a to-do.
    items = await investorItems(ctx, n);
  } else if (workspace === "fund_manager") {
    items = await fundManagerItems(ctx, n);
    gaps.push(ATTENTION_GAPS["tax_operations"]!, ATTENTION_GAPS["regulatory"]!);
  } else if (workspace === "company") {
    items = await companyItems(ctx, n);
  } else if (workspace === "professional") {
    items = await professionalItems(ctx);
  }

  return {
    workspace,
    groups: groupAttention(safeItems(items)),
    gaps,
    generatedAt: new Date().toISOString(),
  };
}


/* ------------------------------------------------ prepared investor workflow */

async function preparedInvestorItems(ctx: Ctx, investments: any[], n: Names): Promise<AttentionItem[]> {
  if (!investments.length) return [];
  const { supabaseAdmin: db } = await import("@/integrations/supabase/client.server");
  const { loadProvenance } = await import("@/lib/prepared-investor.server");
  const out: AttentionItem[] = [];
  for (const inv of investments) {
    const { data: ob } = await db.from("investor_onboardings").select("id, offering_id, invitation_id, investor_user_id").eq("id", inv.id).maybeSingle();
    if (!ob || (ob as any).investor_user_id !== ctx.userId) continue;
    const fundName = n.funds.get((ob as any).offering_id) ?? null;
    const { prov } = await loadProvenance(db, ob as any);
    if (Object.values(prov).some((p) => p.status === "prepared")) {
      out.push(buildAttentionItem({
        id: `investor-confirm-info:${inv.id}`, source: "investor.prepared_info", workspace: "investor" as WorkspaceKind,
        group: "needs_you", severity: "action", title: `Confirm your investment information${fundName ? ` - ${fundName}` : ""}`,
        workflowState: "prepared", status: "Some information was provided for you. Please review it.",
        sourceTable: "investor_prep_drafts", sourceId: inv.id, href: `/onboard/i/${inv.id}#confirm`, at: inv.updated_at ?? null, fundName,
      }));
    }
    const { data: snaps } = await db.from("investor_document_snapshots").select("id, document_id, version, status").eq("onboarding_id", inv.id).eq("status", "prepared");
    for (const sn of (snaps ?? []) as any[]) {
      out.push(buildAttentionItem({
        id: `investor-review-doc:${inv.id}:${sn.document_id}`, source: "investor.document_review", workspace: "investor" as WorkspaceKind,
        group: "needs_you", severity: "action", title: `Review investment document${fundName ? ` - ${fundName}` : ""}`,
        workflowState: "prepared", status: `Version ${sn.version} is ready for your review`,
        sourceTable: "investor_document_snapshots", sourceId: sn.id, href: `/onboard/i/${inv.id}#documents-review`, at: inv.updated_at ?? null, fundName,
      }));
    }
  }
  return out;
}

async function preparedManagerItems(ctx: Ctx, fundIds: string[], fundName: (id: string | null) => string | null): Promise<AttentionItem[]> {
  const s = ctx.supabase;
  const out: AttentionItem[] = [];
  const drafts = rows(await s.from("investor_prep_drafts").select("id, offering_id, display_name, email, updated_at").in("offering_id", fundIds).eq("status", "draft").limit(LIMIT));
  for (const d of drafts as any[]) {
    out.push(buildAttentionItem({
      id: `manager-prep-draft:${d.id}`, source: "manager.prepared_draft", workspace: "fund_manager", group: "needs_you", severity: "action",
      title: `Investor draft ready to send | ${d.display_name || d.email}`, workflowState: "draft", status: "Prepared but not sent",
      sourceTable: "investor_prep_drafts", sourceId: d.id, href: `/manager/funds/${d.offering_id}?tab=investors`, at: d.updated_at ?? null, fundId: d.offering_id, fundName: fundName(d.offering_id),
    }));
  }
  // Countersign: only rows naming this exact user as the configured fund signatory, in a fund they still manage.
  const { supabaseAdmin: db } = await import("@/integrations/supabase/client.server");
  const { data: mine } = await db.from("document_signature_signers").select("id, signature_id, application_id, offering_id, offering_document_id, status")
    .eq("signer_user_id", ctx.userId).eq("role_key", "fund_manager").in("status", ["waiting", "sent"]).in("offering_id", fundIds).limit(LIMIT);
  for (const m of (mine ?? []) as any[]) {
    const { data: inv } = await db.from("document_signature_signers").select("status, signed_at").eq("signature_id", m.signature_id).or("role_key.is.null,role_key.in.(investor,named_signer)").order("signing_order").limit(1).maybeSingle();
    if ((inv as any)?.status !== "signed") continue;
    const { data: ob } = await db.from("investor_onboardings").select("id").eq("application_id", m.application_id).is("removed_at", null).maybeSingle();
    const { managerApprovedSigned } = await import("@/lib/investor-document-review.server");
    if (!ob || !(await managerApprovedSigned(db, (ob as any).id, m.offering_document_id, (inv as any)?.signed_at ?? null))) continue;
    const { data: doc } = await db.from("offering_documents").select("title, countersigner_user_id").eq("id", m.offering_document_id).maybeSingle();
    if ((doc as any)?.countersigner_user_id !== ctx.userId) continue;
    out.push(buildAttentionItem({
      id: `manager-countersign:${m.signature_id}`, source: "manager.countersign", workspace: "fund_manager", group: "needs_you", severity: "action",
      title: `Countersign ${(doc as any)?.title ?? "investment document"}`, workflowState: "awaiting_fund_manager", status: "The investor has signed. Your signature is required.",
      sourceTable: "document_signatures", sourceId: m.signature_id, href: `/manager/countersign/${m.id}`, at: null, fundId: m.offering_id, fundName: fundName(m.offering_id),
    }));
  }
  return out;
}
