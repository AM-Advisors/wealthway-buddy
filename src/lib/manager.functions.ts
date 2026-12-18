import { canonicalizeApplicationFunding, canonicalizeOnboardingFunding } from "@/lib/funding-canonical";
import { signatureConfirmed } from "@/lib/signature-confirmed";
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { requireSupabaseAuth } from "@/lib/require-auth";
import { isReconciledFunding } from "@/lib/funding-status";
import { loadPersonStatuses, withCanonicalVerification } from "@/lib/verification-status";

async function assertReviewer(supabase: any, userId: string) {
  const { data, error } = await supabase
    .from("user_roles")
    .select("role")
    .eq("user_id", userId)
    .in("role", ["admin", "fund_manager"]);
  if (error) throw new Error(error.message);
  const roles = (data ?? []).map((r: any) => r.role as string);
  if (roles.length > 0) return roles;
  // Someone on a fund's manager list is a reviewer for that fund even without the platform-wide role.
  const { exactManagerFundIds, fundAccessDb } = await import("@/lib/fund-access.server");
  if ((await exactManagerFundIds(await fundAccessDb(), userId)).length > 0) return ["fund_manager"];
  throw new Error("Forbidden: reviewer access required.");
}

/**
 * Older unlinked applications that a current investment in this fund has
 * replaced, and that hold no signatures, wires, payments, flags or money, are
 * history: fund reviews do not list them as a second investor. Nothing is
 * relinked or deleted. Without fund-workspace access the list is unchanged.
 */
async function withoutReplacedApplications<A extends { id: string }>(
  userId: string,
  offeringId: string,
  applications: A[],
  withRecords: Set<string>,
): Promise<A[]> {
  try {
    const tabs = await import("@/lib/fund-tabs.server");
    await tabs.assertFund(userId, offeringId);
    const grid = await tabs.investorGrid(offeringId);
    const { joinFundRecords, applicationHoldsValue } = await import("@/lib/investment-record-mapping");
    const joined = joinFundRecords(
      applications as any[],
      grid.map((g) => ({ id: g.id, application_id: g.applicationId, investor_user_id: g.investorUserId, stage: g.stage })),
      (app: any) => withRecords.has(app.id) || applicationHoldsValue(app),
    );
    const replaced = new Set(joined.replaced.map((a: any) => a.id as string));
    return applications.filter((a) => !replaced.has(a.id));
  } catch {
    return applications;
  }
}

async function canonicalNamesForApplications(appIds: string[]): Promise<Map<string, string>> {
  const { applicationPartyNames } = await import("@/lib/profile-name.server");
  return applicationPartyNames(appIds);
}

/** Funds the signed-in reviewer can work in: assigned funds, or all funds for admins. */
export const getManagerFunds = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabase, userId } = context;
    const roles = await assertReviewer(supabase, userId);
    const isAdmin = roles.includes("admin");

    let offeringIds: string[] | null = null;
    if (!isAdmin) {
      const { exactManagerFundIds, fundAccessDb } = await import("@/lib/fund-access.server");
      offeringIds = await exactManagerFundIds(await fundAccessDb(), userId);
      if (offeringIds.length === 0) return { isAdmin, funds: [] as any[] };
    }

    let query = supabase
      .from("offerings")
      .select("id, name, slug, reg_type, is_open, min_investment_cents, target_raise_cents")
      .order("name");
    if (offeringIds) query = query.in("id", offeringIds);

    const { data: funds, error: fundsError } = await query;
    if (fundsError) throw new Error(fundsError.message);
    return { isAdmin, funds: funds ?? [] };
  });

const overviewSchema = z.object({ offeringId: z.string().uuid() });

/** Investor roster plus stage counts for one fund. */
export const getFundOverview = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) => overviewSchema.parse(data))
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    await assertReviewer(supabase, userId);

    const { data: offering, error: offeringError } = await supabase
      .from("offerings")
      .select("id, name, reg_type, is_open, min_investment_cents, target_raise_cents")
      .eq("id", data.offeringId)
      .maybeSingle();
    if (offeringError) throw new Error(offeringError.message);
    if (!offering) throw new Error("Fund not found, or you do not have access to it.");

    const { data: rows, error } = await supabase
      .from("investor_applications")
      .select(
        "id, user_id, status, current_step, kyc_status, aml_status, accreditation_status, documents_status, funding_status, commitment_cents, submitted_at, created_at, updated_at",
      )
      .eq("offering_id", data.offeringId)
      .order("updated_at", { ascending: false })
      .limit(500);
    if (error) throw new Error(error.message);

    const userIds = [...new Set((rows ?? []).map((r: any) => r.user_id as string))];
    const personStatuses = await loadPersonStatuses(supabase, userIds);
    const applications = await canonicalizeApplicationFunding(supabase, (rows ?? []).map((r: any) => withCanonicalVerification(r, personStatuses)));
    const { data: profiles } = userIds.length
      ? await supabase
          .from("profiles")
          .select("user_id, legal_name, email, investor_type")
          .in("user_id", userIds)
      : { data: [] as any[] };
    const profileMap = new Map((profiles ?? []).map((p: any) => [p.user_id, p]));

    // Current investment records for this fund, read through the same roster
    // the fund workspace uses, so both pages list the same investors. Only
    // people who may open that workspace get the joined list.
    const tabs = await import("@/lib/fund-tabs.server");
    let grid: Awaited<ReturnType<typeof tabs.investorGrid>> = [];
    let canSeeInvestments = true;
    try {
      await tabs.assertFund(userId, data.offeringId);
    } catch {
      canSeeInvestments = false;
    }
    if (canSeeInvestments) {
      try {
        grid = await tabs.investorGrid(data.offeringId);
      } catch {
        throw new Error("The investor list could not be loaded. Please try again.");
      }
    }
    const { joinFundRecords, overviewStageForSteps, applicationHoldsValue } = await import("@/lib/investment-record-mapping");
    const gridById = new Map(grid.map((g) => [g.id, g]));
    const joined = joinFundRecords(
      applications as any[],
      grid.map((g) => ({ id: g.id, application_id: g.applicationId, investor_user_id: g.investorUserId, stage: g.stage })),
      applicationHoldsValue,
    );
    const investmentRow = (g: (typeof grid)[number], app: any | null) => ({
      id: g.id,
      onboarding_id: g.id,
      application_id: app?.id ?? g.applicationId ?? null,
      user_id: g.investorUserId,
      source: "investment" as const,
      commitment_cents: g.committedCents ?? 0,
      received_cents: g.receivedCents ?? 0,
      stage_key: overviewStageForSteps(g.steps),
      steps: g.steps,
      profile: { legal_name: g.profileName ?? g.name, email: g.email, investor_type: g.assetLabel },
    });
    const currentRows = [
      ...joined.linked.map((l) => investmentRow(gridById.get(l.investment.id)!, l.application)),
      ...joined.investmentsOnly.map((i) => investmentRow(gridById.get(i.id)!, null)),
    ];

    const counts = {
      total: currentRows.length + joined.applicationsOnly.length,
      identity: 0,
      accreditation: 0,
      documents: 0,
      funding: 0,
      complete: 0,
    };
    let committedCents = 0;
    let settledCents = 0;

    for (const row of currentRows) {
      committedCents += row.commitment_cents;
      counts[row.stage_key] += 1;
      if (row.stage_key === "complete") settledCents += row.received_cents || row.commitment_cents;
    }

    for (const app of joined.applicationsOnly as any[]) {
      committedCents += app.commitment_cents ?? 0;
      if (isReconciledFunding(app.funding_status)) {
        counts.complete += 1;
        settledCents += app.commitment_cents ?? 0;
        continue;
      }
      if (app.kyc_status !== "approved" || app.aml_status !== "approved") counts.identity += 1;
      else if (app.accreditation_status !== "approved") counts.accreditation += 1;
      else if (app.documents_status !== "approved") counts.documents += 1;
      else counts.funding += 1;
    }

    return {
      offering,
      counts,
      committedCents,
      settledCents,
      investors: [
        ...currentRows,
        ...(joined.applicationsOnly as any[]).map((app) => ({ ...app, source: "application" as const, profile: profileMap.get(app.user_id) ?? null })),
        // Earlier applications replaced by a current investment: kept for history, left out of totals.
        ...(joined.replaced as any[]).map((app) => ({ ...app, source: "application" as const, replaced: true, profile: profileMap.get(app.user_id) ?? null })),
      ] as any[],
    };
  });

const opsSchema = z.object({ offeringId: z.string().uuid() });

/**
 * Every signed copy for one fund - newest first - with its Box filing status,
 * so the fund page and the manager dashboard show the same signed documents
 * as the review board.
 */
export const getFundSignedDocuments = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) => opsSchema.parse(data))
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    const roles = await assertReviewer(supabase, userId);
    if (!roles.includes("admin")) {
      const { fundMembershipAllows, fundAccessDb } = await import("@/lib/fund-access.server");
      if (!(await fundMembershipAllows(await fundAccessDb(), userId, data.offeringId, "manager"))) throw new Error("Forbidden: you do not manage this fund.");
    }

    const { data: apps, error: appsError } = await supabase
      .from("investor_applications")
      .select("id, user_id")
      .eq("offering_id", data.offeringId)
      .limit(500);
    if (appsError) throw new Error(appsError.message);
    const applications = (apps ?? []) as any[];
    const appIds = applications.map((a) => a.id as string);
    if (appIds.length === 0) return { documents: [] as any[], inBox: 0, awaiting: 0 };

    const [{ data: sigs, error: sigError }, { data: docs }, { data: profiles }] = await Promise.all([
      supabase
        .from("document_signatures")
        .select(
          "id, application_id, offering_document_id, signed_at, pdf_path, provider, provider_status, provider_sent_at, provider_viewed_at, provider_completed_at, box_file_id, box_uploaded_at, box_error",
        )
        .in("application_id", appIds)
        .order("signed_at", { ascending: false })
        .limit(300),
      supabase.from("offering_documents").select("id, title").eq("offering_id", data.offeringId),
      supabase
        .from("profiles")
        .select("user_id, legal_name, email")
        .in("user_id", [...new Set(applications.map((a) => a.user_id as string))]),
    ]);
    if (sigError) throw new Error(sigError.message);

    const titleOf = new Map(((docs ?? []) as any[]).map((d) => [d.id as string, d.title as string]));
    const profileOf = new Map(((profiles ?? []) as any[]).map((p) => [p.user_id as string, p]));
    const canonicalName = await canonicalNamesForApplications(appIds);
    const investorOf = new Map(
      applications.map((a) => [
        a.id as string,
        canonicalName.get(a.id as string) ||
          (profileOf.get(a.user_id as string)?.legal_name as string) ||
          (profileOf.get(a.user_id as string)?.email as string) ||
          "Investor",
      ]),
    );

    const documents = ((sigs ?? []) as any[]).map((s) => ({
      signatureId: s.id as string,
      applicationId: s.application_id as string,
      investorName: investorOf.get(s.application_id as string) ?? "Investor",
      title: titleOf.get(s.offering_document_id as string) ?? "Fund document",
      pending: s.provider_status === "out_for_signature",
      signedAt: (s.provider_completed_at as string) ?? (s.signed_at as string) ?? null,
      sentAt: (s.provider_sent_at as string) ?? null,
      openedAt: (s.provider_viewed_at as string) ?? null,
      viaBoxSign: s.provider === "box_sign",
      hasPdf: Boolean(s.pdf_path),
      inBox: Boolean(s.box_file_id),
      boxUploadedAt: (s.box_uploaded_at as string) ?? null,
      boxError: (s.box_error as string) ?? null,
    }));

    return {
      documents,
      inBox: documents.filter((d) => d.inBox).length,
      awaiting: documents.filter((d) => d.pending).length,
    };
  });

/** Documents, wire confirmations, funding and open issue flags for one fund. */
export const getFundOperations = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) => opsSchema.parse(data))
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    await assertReviewer(supabase, userId);

    const { data: apps, error: appsError } = await supabase
      .from("investor_applications")
      .select("id, user_id, commitment_cents, documents_status, funding_status, updated_at")
      .eq("offering_id", data.offeringId)
      .limit(500);
    if (appsError) throw new Error(appsError.message);
    const reviewPersons = await loadPersonStatuses(supabase, [...new Set(((apps ?? []) as any[]).map((a) => a.user_id as string))]);
    let applications = await canonicalizeApplicationFunding(supabase, ((apps ?? []) as any[]).map((a) => withCanonicalVerification(a, reviewPersons)));
    const appIds = applications.map((a) => a.id as string);

    const { data: docs, error: docsError } = await supabase
      .from("offering_documents")
      .select("id, title, doc_type, requires_signature, sort_order")
      .eq("offering_id", data.offeringId)
      .order("sort_order");
    if (docsError) throw new Error(docsError.message);
    const documents = (docs ?? []) as any[];

    const empty = { data: [] as any[] };
    const [{ data: sigs }, { data: wires }, { data: payments }, { data: profiles }, { data: flags }] =
      await Promise.all([
        appIds.length
          ? supabase
              .from("document_signatures")
              .select("id, application_id, offering_document_id, signed_at, provider, provider_status, provider_completed_at, cancelled_at, pdf_path")
              .in("application_id", appIds)
          : empty,
        appIds.length
          ? supabase
              .from("wire_confirmations")
              .select(
                "id, application_id, amount_cents, sent_on, sending_bank_name, sending_account_last4, bank_reference, investor_note, status, reviewed_at, review_notes, created_at",
              )
              .in("application_id", appIds)
              .order("created_at", { ascending: false })
          : empty,
        appIds.length
          ? supabase
              .from("payments")
              .select("id, application_id, method, amount_cents, status, reference_code, expected_date, confirmed_at")
              .in("application_id", appIds)
          : empty,
        applications.length
          ? supabase
              .from("profiles")
              .select("user_id, legal_name, email")
              .in("user_id", [...new Set(applications.map((a) => a.user_id as string))])
          : empty,
        supabase
          .from("application_flags")
          .select(
            "id, application_id, category, severity, note, status, created_at, created_by, resolved_at, resolution_note",
          )
          .eq("offering_id", data.offeringId)
          .order("created_at", { ascending: false }),
      ]);

    const withRecords = new Set(
      [...(sigs ?? []), ...(wires ?? []), ...(payments ?? []), ...(flags ?? [])].map((r: any) => r.application_id as string),
    );
    applications = await withoutReplacedApplications(userId, data.offeringId, applications as any[], withRecords);
    const profileMap = new Map((profiles ?? []).map((p: any) => [p.user_id, p]));
    const investorOf = (applicationId: string) => {
      const app = applications.find((a) => a.id === applicationId);
      const profile = app ? profileMap.get(app.user_id) : null;
      return {
        applicationId,
        name: (profile?.legal_name as string) ?? "Investor",
        email: (profile?.email as string) ?? null,
        commitmentCents: (app?.commitment_cents as number) ?? null,
      };
    };

    const requiredDocs = documents.filter((d) => d.requires_signature);
    const signatures = (sigs ?? []) as any[];
    const signedByApp = new Map<string, Set<string>>();
    for (const s of signatures) {
      if (!signatureConfirmed(s)) continue;
      if (!signedByApp.has(s.application_id)) signedByApp.set(s.application_id, new Set());
      signedByApp.get(s.application_id)!.add(s.offering_document_id);
    }

    const documentProgress = applications
      .map((app) => {
        const signed = signedByApp.get(app.id) ?? new Set<string>();
        const outstanding = requiredDocs.filter((d) => !signed.has(d.id));
        const lastSigned = signatures
          .filter((s) => s.application_id === app.id && signatureConfirmed(s))
          .map((s) => s.signed_at as string)
          .sort()
          .pop();
        return {
          ...investorOf(app.id),
          signedCount: requiredDocs.length - outstanding.length,
          requiredCount: requiredDocs.length,
          outstanding: outstanding.map((d) => d.title as string),
          lastSignedAt: lastSigned ?? null,
        };
      })
      .sort((a, b) => a.outstanding.length === b.outstanding.length ? 0 : b.outstanding.length - a.outstanding.length);

    const wireConfirmations = ((wires ?? []) as any[]).map((w) => ({ ...w, investor: investorOf(w.application_id) }));
    const paymentRows = ((payments ?? []) as any[]).map((p) => ({ ...p, investor: investorOf(p.application_id) }));

    const funding = {
      awaiting: paymentRows.filter((p) => p.status === "awaiting_wire" || p.status === "processing").length,
      settled: paymentRows.filter((p) => p.status === "settled").length,
      failed: paymentRows.filter((p) => p.status === "failed" || p.status === "returned").length,
      settledCents: paymentRows
        .filter((p) => p.status === "settled")
        .reduce((sum, p) => sum + (p.amount_cents ?? 0), 0),
      pendingCents: paymentRows
        .filter((p) => p.status === "awaiting_wire" || p.status === "processing")
        .reduce((sum, p) => sum + (p.amount_cents ?? 0), 0),
    };

    return {
      documents,
      requiredDocCount: requiredDocs.length,
      documentProgress,
      wireConfirmations,
      pendingWireCount: wireConfirmations.filter((w) => w.status === "pending" || w.status === "submitted").length,
      payments: paymentRows,
      funding,
      flags: ((flags ?? []) as any[]).map((f) => ({ ...f, investor: investorOf(f.application_id) })),
      applications: applications.map((a) => investorOf(a.id)),
    };
  });

const flagSchema = z.object({
  applicationId: z.string().uuid(),
  offeringId: z.string().uuid(),
  category: z.enum(["identity", "accreditation", "documents", "funding", "other"]),
  severity: z.enum(["normal", "urgent"]),
  note: z.string().trim().min(3).max(2000),
});

/** Raise a delay or issue flag against an investor's application. */
export const raiseApplicationFlag = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) => flagSchema.parse(data))
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    await assertReviewer(supabase, userId);
    const { data: row, error } = await supabase
      .from("application_flags")
      .insert({
        application_id: data.applicationId,
        offering_id: data.offeringId,
        category: data.category,
        severity: data.severity,
        note: data.note,
        created_by: userId,
      })
      .select("id")
      .single();
    if (error) throw new Error(error.message);

    await (await import("@/lib/reviewer-activity.server")).logReviewerActivity(supabase, {
      actorId: userId,
      applicationId: data.applicationId,
      offeringId: data.offeringId,
      action: "flag_raised",
      area: data.category,
      outcome: "delayed",
      summary: `Issue flagged (${data.severity}) on ${data.category}`,
      note: data.note,
    });
    return { id: row.id as string };
  });

const resolveSchema = z.object({
  flagId: z.string().uuid(),
  resolutionNote: z.string().trim().max(2000).optional(),
});

/** Close out a flag once the delay or issue has been handled. */
export const resolveApplicationFlag = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) => resolveSchema.parse(data))
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    await assertReviewer(supabase, userId);
    const { data: flag } = await supabase
      .from("application_flags")
      .select("application_id, offering_id, category")
      .eq("id", data.flagId)
      .maybeSingle();

    const { error } = await supabase
      .from("application_flags")
      .update({
        status: "resolved",
        resolved_by: userId,
        resolved_at: new Date().toISOString(),
        resolution_note: data.resolutionNote ?? null,
      })
      .eq("id", data.flagId);
    if (error) throw new Error(error.message);

    await (await import("@/lib/reviewer-activity.server")).logReviewerActivity(supabase, {
      actorId: userId,
      applicationId: (flag?.application_id as string) ?? null,
      offeringId: (flag?.offering_id as string) ?? null,
      action: "flag_resolved",
      area: (flag?.category as string) ?? null,
      outcome: "resolved",
      summary: "Issue flag resolved",
      note: data.resolutionNote ?? null,
    });
    return { ok: true };
  });

const reviewSchema = z.object({ offeringId: z.string().uuid() });

/** Per-investor review board: onboarding status, signed documents and wire requests. */
export const getFundInvestorReview = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) => reviewSchema.parse(data))
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    await assertReviewer(supabase, userId);

    const { data: apps, error: appsError } = await supabase
      .from("investor_applications")
      .select(
        "id, user_id, status, current_step, kyc_status, aml_status, accreditation_status, documents_status, funding_status, commitment_cents, updated_at",
      )
      .eq("offering_id", data.offeringId)
      .order("updated_at", { ascending: false })
      .limit(500);
    if (appsError) throw new Error(appsError.message);
    const reviewPersons = await loadPersonStatuses(supabase, [...new Set(((apps ?? []) as any[]).map((a) => a.user_id as string))]);
    const applications = await canonicalizeApplicationFunding(supabase, ((apps ?? []) as any[]).map((a) => withCanonicalVerification(a, reviewPersons)));
    const appIds = applications.map((a) => a.id as string);

    const { data: docs, error: docsError } = await supabase
      .from("offering_documents")
      .select("id, title, requires_signature, sort_order")
      .eq("offering_id", data.offeringId)
      .order("sort_order");
    if (docsError) throw new Error(docsError.message);
    const documents = (docs ?? []) as any[];
    const requiredDocs = documents.filter((d) => d.requires_signature);

    const empty = { data: [] as any[] };
    const [{ data: sigs }, { data: wires }, { data: profiles }] = await Promise.all([
      appIds.length
        ? supabase
            .from("document_signatures")
            .select(
              "id, application_id, offering_document_id, signed_at, pdf_path, provider_status, box_file_id, box_uploaded_at, box_error",
            )
            .in("application_id", appIds)
        : empty,
      appIds.length
        ? supabase
            .from("wire_confirmations")
            .select(
              "id, application_id, amount_cents, sent_on, sending_bank_name, sending_account_last4, bank_reference, investor_note, status, reviewed_at, review_notes, created_at",
            )
            .in("application_id", appIds)
            .order("created_at", { ascending: false })
        : empty,
      applications.length
        ? supabase
            .from("profiles")
            .select("user_id, legal_name, email")
            .in("user_id", [...new Set(applications.map((a) => a.user_id as string))])
        : empty,
    ]);

    const profileMap = new Map(((profiles ?? []) as any[]).map((p) => [p.user_id, p]));
    const docTitle = new Map(documents.map((d) => [d.id as string, d.title as string]));
    const signatures = (sigs ?? []) as any[];
    const wireRows = (wires ?? []) as any[];

    const reviewable = await withoutReplacedApplications(
      userId,
      data.offeringId,
      applications as any[],
      new Set([...signatures, ...wireRows].map((r) => r.application_id as string)),
    );

    const investors = reviewable.map((app) => {
      const signed = signatures.filter((s) => s.application_id === app.id);
      const signedIds = new Set(signed.map((s) => s.offering_document_id));
      const profile = profileMap.get(app.user_id);
      const appWires = wireRows.filter((w) => w.application_id === app.id);
      return {
        applicationId: app.id as string,
        name: (profile?.legal_name as string) ?? "Investor",
        email: (profile?.email as string) ?? null,
        commitmentCents: (app.commitment_cents as number) ?? null,
        statuses: {
          kyc: app.kyc_status,
          aml: app.aml_status,
          accreditation: app.accreditation_status,
          documents: app.documents_status,
          funding: app.funding_status,
        },
        updatedAt: app.updated_at as string,
        signedDocuments: signed.map((s) => ({
          signatureId: s.id as string,
          title: docTitle.get(s.offering_document_id) ?? "Fund document",
          signedAt: s.signed_at as string | null,
          hasPdf: Boolean(s.pdf_path),
          pending: s.provider_status === "out_for_signature",
          inBox: Boolean(s.box_file_id),
          boxUploadedAt: (s.box_uploaded_at as string | null) ?? null,
          boxError: (s.box_error as string | null) ?? null,
        })),
        outstandingDocuments: requiredDocs
          .filter((d) => !signedIds.has(d.id))
          .map((d) => d.title as string),
        pendingWire: appWires.find((w) => w.status === "submitted") ?? null,
        wireHistory: appWires.filter((w) => w.status !== "submitted"),
      };
    });

    return { requiredDocCount: requiredDocs.length, investors };
  });

const wireDecisionSchema = z.object({
  applicationId: z.string().uuid(),
  confirmationId: z.string().uuid(),
  outcome: z.enum(["approved", "rejected"]),
  notes: z.string().trim().max(2000).optional().or(z.literal("")),
});

/** One-click approve or reject of an investor's wire request, for admins and assigned fund managers. */
export const decideWireAsReviewer = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) => wireDecisionSchema.parse(data))
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    const roles = await assertReviewer(supabase, userId);
    const now = new Date().toISOString();

    if (data.outcome === "rejected" && !data.notes) {
      throw new Error("Add a short reason so the investor knows what to correct.");
    }

    const { data: application, error: appError } = await supabase
      .from("investor_applications")
      .select("id, offering_id")
      .eq("id", data.applicationId)
      .maybeSingle();
    if (appError) throw new Error(appError.message);
    if (!application) throw new Error("Application not found.");

    if (!roles.includes("admin")) {
      const { fundMembershipAllows, fundAccessDb } = await import("@/lib/fund-access.server");
      if (!(await fundMembershipAllows(await fundAccessDb(), userId, application.offering_id, "manager"))) throw new Error("Forbidden: you do not manage this fund.");
    }

    // Fund verified above; money and application state move with the privileged
    // client through an authorized server workflow.
    const { db: privileged } = await (
      await import("@/lib/reviewer-authz.server")
    ).authorizeApplication(userId, data.applicationId);

    const { data: confirmation, error: loadError } = await supabase
      .from("wire_confirmations")
      .select("*")
      .eq("id", data.confirmationId)
      .eq("application_id", data.applicationId)
      .maybeSingle();
    if (loadError) throw new Error(loadError.message);
    if (!confirmation) throw new Error("Wire confirmation not found.");
    if (confirmation.status !== "submitted") {
      throw new Error("This wire confirmation has already been decided.");
    }

    const { error } = await supabase
      .from("wire_confirmations")
      .update({
        status: data.outcome,
        reviewed_by: userId,
        reviewed_at: now,
        review_notes: data.notes || null,
        updated_at: now,
      })
      .eq("id", data.confirmationId);
    if (error) throw new Error(error.message);

    // One receipt process: see receipt-sync.server.ts.
    const receiptSync = await import("@/lib/receipt-sync.server");
    const receipt = data.outcome === "approved"
      ? await receiptSync.countReceipt(userId, { applicationId: data.applicationId })
      : await receiptSync.receiptContext(userId, { applicationId: data.applicationId });
    const writeFunding = data.outcome === "approved" ? receipt.applicationMayBeFunded : !receipt.investmentFunded;

    if (writeFunding && confirmation.payment_id) {
      const paymentUpdate =
        data.outcome === "approved"
          ? {
              status: "settled" as const,
              confirmed_at: now,
              failure_reason: null,
              updated_at: now,
              // Record the money that actually arrived, not the expected figure.
              ...(confirmation.amount_cents ? { amount_cents: confirmation.amount_cents } : {}),
            }
          : {
              status: "awaiting_wire" as const,
              confirmed_at: null,
              failure_reason: data.notes || "Wire confirmation rejected",
              updated_at: now,
            };
      const { error: payError } = await privileged
        .from("payments")
        .update(paymentUpdate)
        .eq("id", confirmation.payment_id);
      if (payError) throw new Error(payError.message);
    }

    if (writeFunding) {
      const { error: updateError } = await privileged
        .from("investor_applications")
        .update({
          funding_status: data.outcome === "approved" ? "settled" : "awaiting_wire",
          status: data.outcome === "approved" ? "funded" : "submitted",
          updated_at: now,
        })
        .eq("id", data.applicationId);
      if (updateError) throw new Error(updateError.message);
    }

    await (await import("@/lib/reviewer-activity.server")).logReviewerActivity(supabase, {
      actorId: userId,
      applicationId: data.applicationId,
      offeringId: application.offering_id as string,
      action: "wire_decision",
      area: "wire",
      outcome: data.outcome === "approved" ? "approved" : "declined",
      summary:
        data.outcome === "approved"
          ? (writeFunding ? "Wire confirmation approved and funding marked received" : "Wire confirmation approved; funding waits for the bank deposit to be matched")
          : "Wire confirmation sent back to the investor",
      note: data.notes || null,
    });

    void (await import("@/lib/manager-alerts.server")).drainManagerAlerts().catch(() => {});
    if (data.outcome === "approved" && writeFunding) {
      await (await import("@/lib/ownership-email.server")).notifyOwnershipChange(
        application.offering_id as string,
        "A wire was confirmed for this fund, so the ownership split has been recalculated.",
      );
    }
    return { ok: true, fundingMarked: data.outcome === "approved" && writeFunding, note: data.outcome === "approved" ? receipt.note : null };
  });


/**
 * Per-fund counts for the manager panel home: applications by stage, documents
 * awaiting signature, wire confirmations awaiting review and open issue flags.
 */
export const getManagerPanelSummary = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabase, userId } = context;
    const roles = await assertReviewer(supabase, userId);
    const isAdmin = roles.includes("admin");

    let offeringIds: string[] | null = null;
    if (!isAdmin) {
      const { exactManagerFundIds, fundAccessDb } = await import("@/lib/fund-access.server");
      offeringIds = await exactManagerFundIds(await fundAccessDb(), userId);
      if (offeringIds.length === 0) {
        return { isAdmin, roles, email: (context.claims as any)?.email ?? null, funds: [] as any[] };
      }
    }

    let fundQuery = supabase
      .from("offerings")
      .select("id, name, reg_type, fund_type, is_open, target_raise_cents")
      .order("name");
    if (offeringIds) fundQuery = fundQuery.in("id", offeringIds);
    const { data: funds, error: fundsError } = await fundQuery;
    if (fundsError) throw new Error(fundsError.message);

    const ids = (funds ?? []).map((f: any) => f.id as string);
    if (ids.length === 0) {
      return { isAdmin, roles, email: (context.claims as any)?.email ?? null, funds: [] as any[] };
    }

    const [appsRes, onbsRes, flagsRes, docsRes] = await Promise.all([
      supabase
        .from("investor_applications")
        .select(
          "id, offering_id, user_id, status, kyc_status, aml_status, accreditation_status, documents_status, funding_status, commitment_cents",
        )
        .in("offering_id", ids)
        .limit(2000),
      // Current investment records: the same rows the fund workspace lists.
      supabase
        .from("investor_onboardings")
        .select(
          "id, offering_id, investor_user_id, application_id, stage, funding_status, is_test_investor, accepted_amount_cents, commitment_amount_cents, requested_amount_cents, funded_amount_cents, removed_at, merged_into_onboarding_id",
        )
        .in("offering_id", ids)
        .limit(5000),
      supabase
        .from("application_flags")
        .select("id, offering_id, status")
        .in("offering_id", ids)
        .eq("status", "open")
        .limit(2000),
      supabase
        .from("offering_documents")
        .select("id, offering_id, requires_signature")
        .in("offering_id", ids)
        .eq("requires_signature", true)
        .limit(500),
    ]);
    if (appsRes.error) throw new Error(appsRes.error.message);
    if (onbsRes.error) throw new Error("Investor records could not be loaded. Please try again.");

    const dashPersons = await loadPersonStatuses(supabase, [...new Set(((appsRes.data ?? []) as any[]).map((a) => a.user_id as string))]);
    const applications = await canonicalizeApplicationFunding(supabase, ((appsRes.data ?? []) as any[]).map((a) => withCanonicalVerification(a, dashPersons)));
    const onboardings = (onbsRes.data ?? []) as any[];
    const appIds = applications.map((a) => a.id as string);

    const [{ data: wires }, { data: payments }] = appIds.length
      ? await Promise.all([
          supabase
          .from("wire_confirmations")
          .select("id, application_id, status")
          .in("application_id", appIds)
          .eq("status", "pending")
          .limit(2000),
          supabase
            .from("payments")
            .select("application_id, amount_cents, status")
            .in("application_id", appIds)
            .eq("status", "settled")
            .limit(3000),
        ])
      : [{ data: [] as any[] }, { data: [] as any[] }];

    const appOffering = new Map(applications.map((a) => [a.id as string, a.offering_id as string]));
    const settledByApplication = new Map<string, number>();
    for (const payment of (payments ?? []) as any[]) {
      const id = payment.application_id as string;
      settledByApplication.set(id, (settledByApplication.get(id) ?? 0) + Number(payment.amount_cents ?? 0));
    }
    const appsWithRecords = new Set<string>([
      ...((wires ?? []) as any[]).map((w) => w.application_id as string),
      ...settledByApplication.keys(),
    ]);
    const { managerFundCounts } = await import("@/lib/manager-panel-model");

    const summary = (funds ?? []).map((fund: any) => {
      const counts = managerFundCounts(fund.id as string, onboardings, applications as any[], settledByApplication, appsWithRecords);
      return {
        id: fund.id as string,
        name: fund.name as string,
        regType: fund.reg_type as string,
        fundType: (fund.fund_type as string | null) ?? null,
        isOpen: Boolean(fund.is_open),
        targetRaiseCents: Number(fund.target_raise_cents ?? 0),
        ...counts,
        signableDocuments: ((docsRes.data ?? []) as any[]).filter(
          (d) => d.offering_id === fund.id,
        ).length,
        pendingWires: ((wires ?? []) as any[]).filter(
          (w) => appOffering.get(w.application_id as string) === fund.id,
        ).length,
        openFlags: ((flagsRes.data ?? []) as any[]).filter((f) => f.offering_id === fund.id).length,
      };
    });

    return {
      isAdmin,
      roles,
      email: (context.claims as any)?.email ?? null,
      funds: summary,
    };
  });

/**
 * Wire tracking across every fund the reviewer can see: each investor's
 * funding stage, the confirmation they submitted, and when the bank
 * confirmed the money landed.
 */
export const getWireTracking = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabase, userId } = context;
    const roles = await assertReviewer(supabase, userId);
    const isAdmin = roles.includes("admin");

    let offeringIds: string[] | null = null;
    if (!isAdmin) {
      const { exactManagerFundIds, fundAccessDb } = await import("@/lib/fund-access.server");
      offeringIds = await exactManagerFundIds(await fundAccessDb(), userId);
      if (offeringIds.length === 0) return { rows: [] as any[], totals: emptyWireTotals() };
    }

    let fundQuery = supabase.from("offerings").select("id, name").order("name");
    if (offeringIds) fundQuery = fundQuery.in("id", offeringIds);
    const { data: funds, error: fundsError } = await fundQuery;
    if (fundsError) throw new Error(fundsError.message);
    const fundIds = ((funds ?? []) as any[]).map((f) => f.id as string);
    if (fundIds.length === 0) return { rows: [] as any[], totals: emptyWireTotals() };
    const fundName = new Map(((funds ?? []) as any[]).map((f) => [f.id as string, f.name as string]));

    const { data: apps, error: appsError } = await supabase
      .from("investor_applications")
      .select("id, user_id, offering_id, funding_status, commitment_cents, updated_at")
      .in("offering_id", fundIds)
      .limit(2000);
    if (appsError) throw new Error(appsError.message);
    const applications = (apps ?? []) as any[];
    const appIds = applications.map((a) => a.id as string);

    // Current investment records: linked ones refine their older application's
    // row; ones with no older application get their own row.
    const { data: onbData } = await supabase
      .from("investor_onboardings")
      .select("id, offering_id, investor_user_id, application_id, stage, funding_status, approved_to_fund_at, investor_reports_sent_at, is_test_investor, accepted_amount_cents, commitment_amount_cents, requested_amount_cents, funded_amount_cents, updated_at, removed_at, merged_into_onboarding_id")
      .in("offering_id", fundIds)
      .limit(5000);
    const { joinFundRecords, applicationHoldsValue } = await import("@/lib/investment-record-mapping");
    const { ENDED_STAGES } = await import("@/lib/manager-panel-model");
    const liveOnbs = ((onbData ?? []) as any[]).filter((o) => o.is_test_investor !== true && !ENDED_STAGES.has(String(o.stage ?? "")));
    const linkedOnb = new Map<string, any>();
    const investmentsOnly: any[] = [];
    for (const id of fundIds) {
      const joined = joinFundRecords(
        applications.filter((a) => a.offering_id === id),
        liveOnbs.filter((o) => o.offering_id === id),
        (app: any) => applicationHoldsValue(app),
      );
      for (const l of joined.linked) linkedOnb.set(l.application.id as string, l.investment);
      investmentsOnly.push(...joined.investmentsOnly);
    }
    if (appIds.length === 0 && investmentsOnly.length === 0) return { rows: [] as any[], totals: emptyWireTotals() };

    const empty = { data: [] as any[] };
    const [{ data: wires }, { data: payments }, { data: profiles }] = await Promise.all([
      supabase
        .from("wire_confirmations")
        .select(
          "id, application_id, amount_cents, sent_on, sending_bank_name, sending_account_last4, bank_reference, status, reviewed_at, created_at",
        )
        .in("application_id", appIds.length ? appIds : ["00000000-0000-0000-0000-000000000000"])
        .order("created_at", { ascending: false })
        .limit(2000),
      supabase
        .from("payments")
        .select("id, application_id, method, amount_cents, status, reference_code, expected_date, confirmed_at, updated_at")
        .in("application_id", appIds.length ? appIds : ["00000000-0000-0000-0000-000000000000"])
        .limit(2000),
      applications.length || investmentsOnly.length
        ? supabase
            .from("profiles")
            .select("user_id, legal_name, email")
            .in("user_id", [...new Set([...applications.map((a) => a.user_id as string), ...investmentsOnly.map((o) => o.investor_user_id as string)].filter(Boolean))])
        : empty,
    ]);

    const profileOf = new Map(((profiles ?? []) as any[]).map((p) => [p.user_id as string, p]));
    const canonicalName = await canonicalNamesForApplications(appIds);
    const latestWire = new Map<string, any>();
    for (const w of ((wires ?? []) as any[])) {
      if (!latestWire.has(w.application_id as string)) latestWire.set(w.application_id as string, w);
    }
    const paymentOf = new Map<string, any>();
    for (const p of ((payments ?? []) as any[])) {
      const current = paymentOf.get(p.application_id as string);
      if (!current || (p.updated_at ?? "") > (current.updated_at ?? "")) {
        paymentOf.set(p.application_id as string, p);
      }
    }

    const { investmentWireStage } = await import("@/lib/wire-tracking-model");
    const { investmentAmountCents } = await import("@/lib/investment-amounts");
    const { onboardingPartyNames } = await import("@/lib/profile-name.server");
    const investmentName = await onboardingPartyNames(investmentsOnly.map((o) => o.id as string));
    const investmentRows = investmentsOnly.map((o) => {
      const profile = o.investor_user_id ? profileOf.get(o.investor_user_id as string) : null;
      return {
        rowKey: `investment:${o.id}`,
        applicationId: null as string | null,
        fundId: o.offering_id as string,
        fundName: fundName.get(o.offering_id as string) ?? "Fund",
        investorName: investmentName.get(o.id as string) || (profile?.legal_name as string) || (profile?.email as string) || "Investor",
        investorEmail: (profile?.email as string) ?? null,
        commitmentCents: investmentAmountCents(o) ?? null,
        method: null as string | null,
        amountCents: (o.funded_amount_cents as number | null) ?? null,
        referenceCode: null as string | null,
        expectedDate: null as string | null,
        fundingStatus: (o.funding_status as string) ?? "not_started",
        stage: investmentWireStage(o),
        wire: null,
        bankConfirmedAt: null as string | null,
        updatedAt: (o.updated_at as string) ?? null,
      };
    });

    const rows = applications
      .map((app) => {
        const profile = profileOf.get(app.user_id as string);
        const wire = latestWire.get(app.id as string) ?? null;
        const payment = paymentOf.get(app.id as string) ?? null;
        const fundingStatus = (payment?.status as string) ?? (app.funding_status as string);
        const confirmedAt = (payment?.confirmed_at as string) ?? null;

        let stage: "not_started" | "awaiting_wire" | "submitted" | "processing" | "received" | "problem";
        const onb = linkedOnb.get(app.id as string);
        if (fundingStatus === "settled" || confirmedAt || isReconciledFunding(onb?.funding_status)) stage = "received";
        else if (fundingStatus === "failed" || fundingStatus === "returned" || fundingStatus === "cancelled")
          stage = "problem";
        else if (fundingStatus === "processing") stage = "processing";
        else if (wire && (wire.status === "submitted" || wire.status === "pending")) stage = "submitted";
        else if (fundingStatus === "awaiting_wire" || wire) stage = "awaiting_wire";
        else stage = "not_started";

        return {
          rowKey: `application:${app.id}`,
          applicationId: app.id as string,
          fundId: app.offering_id as string,
          fundName: fundName.get(app.offering_id as string) ?? "Fund",
          investorName:
            canonicalName.get(app.id as string) || (profile?.legal_name as string) || (profile?.email as string) || "Investor",
          investorEmail: (profile?.email as string) ?? null,
          commitmentCents: (app.commitment_cents as number) ?? null,
          method: (payment?.method as string) ?? null,
          amountCents: (payment?.amount_cents as number) ?? (wire?.amount_cents as number) ?? null,
          referenceCode: (payment?.reference_code as string) ?? null,
          expectedDate: (payment?.expected_date as string) ?? null,
          fundingStatus,
          stage,
          wire: wire
            ? {
                submittedAt: wire.created_at as string,
                sentOn: wire.sent_on as string,
                bankName: wire.sending_bank_name as string,
                last4: wire.sending_account_last4 as string,
                reference: (wire.bank_reference as string) ?? null,
                status: wire.status as string,
                reviewedAt: (wire.reviewed_at as string) ?? null,
              }
            : null,
          bankConfirmedAt: confirmedAt,
          updatedAt: (payment?.updated_at as string) ?? (app.updated_at as string) ?? null,
        };
      })
      .concat(investmentRows as any[])
      .filter((r) => r.stage !== "not_started" || r.commitmentCents)
      .sort((a, b) => {
        const order = { submitted: 0, processing: 1, problem: 2, awaiting_wire: 3, received: 4, not_started: 5 } as any;
        if (order[a.stage] !== order[b.stage]) return order[a.stage] - order[b.stage];
        return (b.updatedAt ?? "").localeCompare(a.updatedAt ?? "");
      });

    const totals = {
      awaiting: rows.filter((r) => r.stage === "awaiting_wire").length,
      submitted: rows.filter((r) => r.stage === "submitted").length,
      processing: rows.filter((r) => r.stage === "processing").length,
      received: rows.filter((r) => r.stage === "received").length,
      problem: rows.filter((r) => r.stage === "problem").length,
      receivedCents: rows
        .filter((r) => r.stage === "received")
        .reduce((sum, r) => sum + (r.amountCents ?? r.commitmentCents ?? 0), 0),
      inFlightCents: rows
        .filter((r) => r.stage === "submitted" || r.stage === "processing" || r.stage === "awaiting_wire")
        .reduce((sum, r) => sum + (r.amountCents ?? r.commitmentCents ?? 0), 0),
    };

    return { rows, totals };
  });

function emptyWireTotals() {
  return {
    awaiting: 0,
    submitted: 0,
    processing: 0,
    received: 0,
    problem: 0,
    receivedCents: 0,
    inFlightCents: 0,
  };
}

/**
 * Every wire confirmation an investor has submitted in the funds this reviewer
 * covers, newest first, with the payment picture beside it so the board can be
 * decided in one click.
 */
export const getWireConfirmationBoard = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabase, userId } = context;
    const roles = await assertReviewer(supabase, userId);
    const isAdmin = roles.includes("admin");

    const emptyResult = {
      isAdmin,
      funds: [] as { id: string; name: string }[],
      rows: [] as any[],
      totals: { waiting: 0, approved: 0, sentBack: 0, waitingCents: 0, approvedCents: 0 },
    };

    let offeringIds: string[] | null = null;
    if (!isAdmin) {
      const { exactManagerFundIds, fundAccessDb } = await import("@/lib/fund-access.server");
      offeringIds = await exactManagerFundIds(await fundAccessDb(), userId);
      if (offeringIds.length === 0) return emptyResult;
    }

    let fundQuery = supabase.from("offerings").select("id, name").order("name");
    if (offeringIds) fundQuery = fundQuery.in("id", offeringIds);
    const { data: fundRows, error: fundsError } = await fundQuery;
    if (fundsError) throw new Error(fundsError.message);
    const funds = ((fundRows ?? []) as any[]).map((f) => ({ id: f.id as string, name: f.name as string }));
    if (funds.length === 0) return emptyResult;
    const fundName = new Map(funds.map((f) => [f.id, f.name]));

    const { data: apps, error: appsError } = await supabase
      .from("investor_applications")
      .select("id, user_id, offering_id, funding_status, status, commitment_cents")
      .in("offering_id", funds.map((f) => f.id))
      .limit(2000);
    if (appsError) throw new Error(appsError.message);
    const applications = (apps ?? []) as any[];
    const appIds = applications.map((a) => a.id as string);
    if (appIds.length === 0) return { ...emptyResult, funds };

    const empty = { data: [] as any[] };
    const [{ data: wires }, { data: payments }, { data: profiles }] = await Promise.all([
      supabase
        .from("wire_confirmations")
        .select(
          "id, application_id, amount_cents, sent_on, sending_bank_name, sending_account_last4, bank_reference, investor_note, status, review_notes, reviewed_at, reviewed_by, created_at",
        )
        .in("application_id", appIds)
        .order("created_at", { ascending: false })
        .limit(2000),
      supabase
        .from("payments")
        .select("application_id, method, amount_cents, status, reference_code, confirmed_at, updated_at")
        .in("application_id", appIds)
        .limit(2000),
      supabase
        .from("profiles")
        .select("user_id, legal_name, email")
        .in("user_id", [...new Set(applications.map((a) => a.user_id as string))]),
    ]);

    const appOf = new Map(applications.map((a) => [a.id as string, a]));
    const profileOf = new Map(((profiles ?? []) as any[]).map((p) => [p.user_id as string, p]));
    const canonicalName = await canonicalNamesForApplications(
      [...new Set(((wires ?? []) as any[]).map((w) => w.application_id as string))],
    );
    const paymentOf = new Map<string, any>();
    for (const p of ((payments ?? []) as any[])) {
      const current = paymentOf.get(p.application_id as string);
      if (!current || (p.updated_at ?? "") > (current.updated_at ?? "")) {
        paymentOf.set(p.application_id as string, p);
      }
    }

    const reviewerIds = [
      ...new Set(((wires ?? []) as any[]).map((w) => w.reviewed_by as string).filter(Boolean)),
    ];
    let reviewerName = new Map<string, string>();
    if (reviewerIds.length) {
      const { data: reviewers } = await supabase
        .from("profiles")
        .select("user_id, legal_name, email")
        .in("user_id", reviewerIds);
      reviewerName = new Map(
        ((reviewers ?? []) as any[]).map((r) => [
          r.user_id as string,
          (r.legal_name as string) || (r.email as string) || "Reviewer",
        ]),
      );
    }

    const rows = ((wires ?? []) as any[]).map((w) => {
      const app = appOf.get(w.application_id as string);
      const profile = app ? profileOf.get(app.user_id as string) : null;
      const payment = paymentOf.get(w.application_id as string) ?? null;
      const status = w.status === "pending" ? "submitted" : (w.status as string);
      return {
        confirmationId: w.id as string,
        applicationId: w.application_id as string,
        fundId: (app?.offering_id as string) ?? null,
        fundName: fundName.get(app?.offering_id as string) ?? "Fund",
        investorName:
          canonicalName.get(w.application_id as string) || (profile?.legal_name as string) || (profile?.email as string) || "Investor",
        investorEmail: (profile?.email as string) ?? null,
        amountCents: (w.amount_cents as number) ?? null,
        commitmentCents: (app?.commitment_cents as number) ?? null,
        sentOn: w.sent_on as string,
        bankName: w.sending_bank_name as string,
        last4: w.sending_account_last4 as string,
        bankReference: (w.bank_reference as string) ?? null,
        investorNote: (w.investor_note as string) ?? null,
        status,
        reviewNotes: (w.review_notes as string) ?? null,
        reviewedAt: (w.reviewed_at as string) ?? null,
        reviewedBy: w.reviewed_by ? reviewerName.get(w.reviewed_by as string) ?? "Reviewer" : null,
        submittedAt: w.created_at as string,
        method: (payment?.method as string) ?? null,
        referenceCode: (payment?.reference_code as string) ?? null,
        fundingStatus: (payment?.status as string) ?? (app?.funding_status as string) ?? "not_started",
        bankConfirmedAt: (payment?.confirmed_at as string) ?? null,
      };
    });

    const waiting = rows.filter((r) => r.status === "submitted");
    const approved = rows.filter((r) => r.status === "approved");
    return {
      isAdmin,
      funds,
      rows,
      totals: {
        waiting: waiting.length,
        approved: approved.length,
        sentBack: rows.filter((r) => r.status === "rejected").length,
        waitingCents: waiting.reduce((s, r) => s + Number(r.amountCents ?? 0), 0),
        approvedCents: approved.reduce((s, r) => s + Number(r.amountCents ?? 0), 0),
      },
    };
  });
