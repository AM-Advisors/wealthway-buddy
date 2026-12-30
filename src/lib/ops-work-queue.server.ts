import { onboardingSigningLabel } from "@/lib/investment-lifecycle";
import { exceptionReason } from "@/lib/onboarding-exception-reason";
import { STALL_DAYS, isStalled, waitingLabel } from "@/lib/stalled-items";
import { canonicalizeApplications } from "@/lib/verification-status";
/**
 * Server side of the Operations work queue (server-only module).
 *
 * Every item below is read straight from the workflow record that owns it -
 * an onboarding, a capital call, a bank line, a journal entry, a valuation, a
 * NAV version, an allocation run, a report, a document. Nothing is written,
 * no status is duplicated, and no due date or owner appears unless the source
 * record actually has one.
 *
 * A collector only runs when the reader may see that area, so unauthorized
 * work is never fetched and then hidden. What survives that is filtered again
 * by the exact step (prepare / review / approve) the item asks for.
 */

import { AsyncLocalStorage } from "node:async_hooks";

import { requireOperations } from "@/lib/ops-access.functions";
import { verificationNeedsConfirmation, verificationReviewTitle, type VerificationCheck } from "@/lib/verification-alert-model";
import { can, type OpsArea, type OpsCapability } from "@/lib/ops-capabilities";
import { redactActivity } from "@/lib/ops-records";
import { demoScopeFrom, isDemoItem, type DemoScope } from "@/lib/demo-fund";
import {
  UNCONFIGURED_AREAS,
  applyFilters,
  countBy,
  destinationFor,
  filterByCapability,
  groupBySection,
  paginate,
  priorityFor,
  sectionOf,
  sortItems,
  summaryIsSafe,
  isAssignable,
  type WorkFilters,
  type WorkItem,
  type WorkSection,
} from "@/lib/ops-work-items";

const SOURCE_LIMIT = 200;

/** Per-request record of sources that failed or hit their read limit. */
type Completeness = { failed: Set<string>; truncated: number };
const completeness = new AsyncLocalStorage<Completeness>();
const newCompleteness = (): Completeness => ({ failed: new Set(), truncated: 0 });

const rows = <T = any>(res: { data: any; error: any }): T[] => {
  if (res.error) throw new Error(res.error.message);
  const data = (res.data ?? []) as T[];
  if (data.length >= SOURCE_LIMIT) {
    const c = completeness.getStore();
    if (c) c.truncated++;
  }
  return data;
};

/** A source that fails must not blank the page, but the failure is recorded so results are never shown as complete. */
async function safely<T>(load: () => Promise<T[]>): Promise<T[]> {
  try {
    return await load();
  } catch {
    completeness.getStore()?.failed.add("source");
    return [];
  }
}

/** Runs every permitted collector, recording which areas failed or were cut short. */
async function collectAll(capabilities: Set<OpsCapability> | any, run: (load: (typeof COLLECTORS)[number]["load"]) => Promise<WorkItem[]>) {
  const c = newCompleteness();
  const collected = await completeness.run(c, () => Promise.all(
    COLLECTORS.map(async ({ area, load }) => {
      if (!can(capabilities, area, "see")) return [] as WorkItem[];
      try {
        return await run(load);
      } catch {
        c.failed.add(area);
        return [] as WorkItem[];
      }
    }),
  ));
  return { items: collected.flat(), completeness: summarizeCompleteness(c) };
}

function summarizeCompleteness(c: Completeness) {
  const failedAreas = [...c.failed].filter((x) => x !== "source");
  const partial = c.failed.size > 0 || c.truncated > 0;
  return { partial, failedAreas, failedSources: c.failed.size, truncatedSources: c.truncated };
}

type Ctx = { userId: string; supabase: any };

type Lookup = {
  funds: Map<string, { name: string; clientId: string | null }>;
  clients: Map<string, string>;
  people: Map<string, string>;
  books: Map<string, string>;
  demo: DemoScope;
};

async function lookups(s: any): Promise<Lookup> {
  const [offerings, clients, books] = await Promise.all([
    safely(async () => rows(await s.from("offerings").select("id, name, client_id, is_demo"))),
    safely(async () => rows(await s.from("clients").select("id, name, is_test_demo"))),
    safely(async () => rows(await s.from("ledger_books").select("id, offering_id"))),
  ]);
  return {
    funds: new Map(
      offerings.map((f: any) => [f.id, { name: f.name as string, clientId: f.client_id ?? null }]),
    ),
    clients: new Map(clients.map((c: any) => [c.id, c.name as string])),
    people: new Map(),
    books: new Map(books.map((b: any) => [b.id, b.offering_id as string])),
    demo: demoScopeFrom(offerings as any[], clients as any[]),
  };
}

async function fillPeople(s: any, lookup: Lookup, ids: (string | null | undefined)[]) {
  const unique = [...new Set(ids.filter(Boolean) as string[])].filter((id) => !lookup.people.has(id));
  if (!unique.length) return;
  const people = await safely(async () =>
    rows(await s.from("profiles").select("user_id, legal_name, email").in("user_id", unique)),
  );
  // Investing party name from their investment profile before any email fallback.
  const parties = await safely(async () =>
    rows(await s.from("investment_profiles").select("owner_user_id, legal_name, display_label").in("owner_user_id", unique)),
  );
  const partyName = new Map<string, string>();
  for (const p of parties as any[]) { const n = (p.legal_name || p.display_label || "").trim(); if (n && !partyName.has(p.owner_user_id)) partyName.set(p.owner_user_id, n); }
  for (const p of people as any[]) {
    lookup.people.set(p.user_id, p.legal_name || partyName.get(p.user_id) || p.email || "Unnamed person");
  }
}

/** Attach fund, client and priority in one place so no collector can forget. */
function build(
  lookup: Lookup,
  now: Date,
  input: Omit<WorkItem, "priority" | "clientId" | "clientName" | "fundName"> & {
    clientId?: string | null;
  },
): WorkItem {
  const fund = input.fundId ? lookup.funds.get(input.fundId) : undefined;
  const clientId = input.clientId ?? fund?.clientId ?? null;
  const item: WorkItem = {
    ...input,
    fundName: fund?.name ?? null,
    clientId,
    clientName: clientId ? (lookup.clients.get(clientId) ?? null) : null,
    investorName: input.investorUserId ? (lookup.people.get(input.investorUserId) ?? null) : null,
    priority: priorityFor(
      {
        area: input.area,
        requiredAction: input.requiredAction,
        ...(input.blocked === undefined ? {} : { blocked: input.blocked }),
        ...(input.dueDate === undefined ? {} : { dueDate: input.dueDate }),
      },
      now,
    ),
  };
  return item;
}

/* --------------------------------------------------------------- collectors */

async function onboardingItems(s: any, lookup: Lookup, now: Date, fundId?: string) {
  const out: WorkItem[] = [];

  let q = s
    .from("investor_onboardings")
    .select(
      "id, offering_id, investor_user_id, investment_profile_id, stage, funding_status, assigned_to, executed_snapshot, last_activity_at, updated_at",
    )
    .in("stage", ["verification", "eligibility", "subscription", "signature", "harmonious_review"])
    .is("closed_at", null)
    .is("removed_at", null)
    .is("merged_into_onboarding_id", null)
    .limit(SOURCE_LIMIT);
  if (fundId) q = q.eq("offering_id", fundId);
  const onboardings = await safely(async () => rows(await q));
  await fillPeople(
    s,
    lookup,
    onboardings.flatMap((o: any) => [o.investor_user_id, o.assigned_to]),
  );
  // Latest login identity check per investor: flag anyone past Verification whose check was declined.
  const ids = [...new Set((onboardings as any[]).map((o) => o.investor_user_id).filter(Boolean))];
  const obIds = (onboardings as any[]).map((o) => o.id).filter(Boolean);
  const [checks, readinessRows] = await Promise.all([
    ids.length
      ? safely(async () => rows(await s.from("account_identity_checks").select("user_id, status, created_at").in("user_id", ids).order("created_at", { ascending: false })))
      : Promise.resolve([]),
    obIds.length
      ? safely(async () => rows(await s.from("onboarding_readiness_summaries").select("onboarding_id, close_ready, blocked, terminal").in("onboarding_id", obIds)))
      : Promise.resolve([]),
  ]);
  const latestCheck = new Map<string, string>();
  for (const c of checks as any[]) if (!latestCheck.has(c.user_id)) latestCheck.set(c.user_id, String(c.status));
  const readinessById = new Map<string, { close_ready?: boolean; blocked?: boolean; terminal?: string | null }>();
  for (const r of readinessRows as any[]) readinessById.set(String(r.onboarding_id), r);
  for (const o of onboardings as any[]) {
    const identity = o.stage === "verification";
    const declinedPast = !identity && latestCheck.get(o.investor_user_id) === "declined";
    const readiness = readinessById.get(String(o.id));
    if (readiness?.terminal && !declinedPast) continue;
    const readyToClose = !declinedPast && readiness?.close_ready === true && !readiness?.blocked;
    const personName = lookup.people.get(o.investor_user_id) ?? "Investor";
    const titleSuffix = declinedPast
      ? "Declined identity check"
      : readyToClose
        ? "Ready to close"
        : o.stage === "harmonious_review"
          ? "Subscription review"
          : o.stage.replace(/_/g, " ");
    out.push(
      build(lookup, now, {
        id: `onboarding:${o.id}`,
        source: "onboarding.review",
        area: "onboarding",
        recordType: "investor",
        recordId: o.investor_user_id,
        recordTab: identity || declinedPast ? "identity" : "investments",
        title: `${personName} | ${titleSuffix}`,
        reason: declinedPast
          ? `At the ${o.stage.replace(/_/g, " ")} step, but their identity check was declined. Review before they continue`
          : readyToClose
            ? "All investor requirements are complete and ready to close"
            : onboardingSigningLabel(o.stage, o.executed_snapshot != null)
              ?? `Waiting at the ${o.stage.replace(/_/g, " ")} step`,
        workflowState: o.stage,
        requiredAction: declinedPast || (o.stage === "harmonious_review" && !readyToClose) ? "review" : "prepare",
        fundId: o.offering_id,
        investorUserId: o.investor_user_id,
        investmentProfileId: o.investment_profile_id,
        assignedTo: o.assigned_to ?? null,
        assignedToName: o.assigned_to ? (lookup.people.get(o.assigned_to) ?? null) : null,
        dueDate: null,
        at: o.last_activity_at ?? o.updated_at ?? null,
      }),
    );
  }

  const exceptions = await safely(async () =>
    rows(
      await s
        .from("investor_onboarding_exceptions")
        .select("id, onboarding_id, exception_type, severity, owner, status, detail, created_at")
        .neq("status", "resolved")
        .limit(SOURCE_LIMIT),
    ),
  );
  const byId = new Map((onboardings as any[]).map((o) => [o.id, o]));
  for (const e of exceptions as any[]) {
    const parent = byId.get(e.onboarding_id);
    if (!parent) continue;
    if (fundId && parent.offering_id !== fundId) continue;
    out.push(
      build(lookup, now, {
        id: `onboarding-exception:${e.id}`,
        source: "onboarding.exception",
        area: "onboarding",
        recordType: "investor",
        recordId: parent.investor_user_id,
        recordTab: "identity",
        title: `${lookup.people.get(parent.investor_user_id) ?? "Investor"} | onboarding exception`,
        reason: exceptionReason({ type: e.exception_type ?? null, detail: e.detail ?? null }),
        workflowState: String(e.status ?? "open"),
        requiredAction: "review",
        fundId: parent.offering_id,
        investorUserId: parent.investor_user_id,
        assignedTo: null,
        assignedToName: typeof e.owner === "string" ? e.owner : null,
        blocked: true,
        blockReason: exceptionReason({ type: e.exception_type ?? null, detail: e.detail ?? null }),
        at: e.created_at ?? null,
      }),
    );
  }

  const holds = await safely(async () =>
    rows(
      await s
        .from("compliance_holds")
        .select("id, client_id, offering_id, subject_user_id, scope, reason, status, placed_at")
        .eq("status", "active")
        .limit(SOURCE_LIMIT),
    ),
  );
  await fillPeople(s, lookup, (holds as any[]).map((h) => h.subject_user_id));
  for (const h of holds as any[]) {
    if (fundId && h.offering_id !== fundId) continue;
    const onInvestor = Boolean(h.subject_user_id);
    out.push(
      build(lookup, now, {
        id: `hold:${h.id}`,
        source: "onboarding.hold",
        area: "onboarding",
        recordType: onInvestor ? "investor" : "fund",
        recordId: onInvestor ? h.subject_user_id : h.offering_id,
        recordTab: onInvestor ? "identity" : "overview",
        title: onInvestor
          ? `${lookup.people.get(h.subject_user_id) ?? "Investor"} · compliance hold`
          : "Compliance hold on the fund",
        reason: "A compliance hold is in place",
        workflowState: "active",
        requiredAction: "review",
        clientId: h.client_id ?? null,
        fundId: h.offering_id ?? null,
        investorUserId: h.subject_user_id ?? null,
        blocked: true,
        blockReason: String(h.reason ?? "Compliance hold"),
        at: h.placed_at ?? null,
      }),
    );
  }

  return out;
}

async function identityItems(s: any, lookup: Lookup, now: Date) {
  const applications = await safely(async () =>
    rows(
      await s
        .from("investor_applications")
        .select("id, user_id, offering_id, status, kyc_status, aml_status, accreditation_status")
        .limit(SOURCE_LIMIT),
    ),
  );
  const canonicalApps = await canonicalizeApplications(s, applications as any[]);
  const byApp = new Map(canonicalApps.map((a: any) => [a.id, a]));
  await fillPeople(s, lookup, (applications as any[]).map((a) => a.user_id));

  const [kyc, accreditation] = await Promise.all([
    safely(async () =>
      rows(
        await s
          .from("kyc_verifications")
          .select("id, application_id, status, expired_at, updated_at")
          .limit(SOURCE_LIMIT),
      ),
    ),
    safely(async () =>
      rows(
        await s
          .from("accreditation_records")
          .select("id, application_id, status, expires_at, updated_at")
          .limit(SOURCE_LIMIT),
      ),
    ),
  ]);

  const out: WorkItem[] = [];
  for (const k of kyc as any[]) {
    const app = byApp.get(k.application_id);
    if (!app) continue;
    // One identity check per person: once the person's result is approved, an older or
    // duplicate investment-level check is not a second decision to make (it stays on file).
    if (String(app.kyc_status) === "approved") continue;
    const waiting = verificationNeedsConfirmation(String(k.status));
    if (!waiting) continue;
    out.push(
      build(lookup, now, {
        id: `kyc:${k.id}`,
        source: "onboarding.kyc",
        area: "onboarding",
        recordType: "investor",
        recordId: app.user_id,
        recordTab: "identity",
        title: `${lookup.people.get(app.user_id) ?? "Investor"} | identity check`,
        reason: "Identity verification needs a decision",
        workflowState: String(k.status),
        requiredAction: "review",
        fundId: app.offering_id ?? null,
        investorUserId: app.user_id,
        dueDate: k.expired_at ?? null,
        at: k.updated_at ?? null,
      }),
    );
  }
  for (const a of accreditation as any[]) {
    const app = byApp.get(a.application_id);
    if (!app) continue;
    const waiting = ["pending", "review", "submitted"].includes(String(a.status));
    if (!waiting) continue;
    out.push(
      build(lookup, now, {
        id: `accreditation:${a.id}`,
        source: "onboarding.accreditation",
        area: "onboarding",
        recordType: "investor",
        recordId: app.user_id,
        recordTab: "identity",
        title: `${lookup.people.get(app.user_id) ?? "Investor"} | accreditation`,
        reason: "Accreditation needs a decision",
        workflowState: String(a.status),
        requiredAction: "review",
        fundId: app.offering_id ?? null,
        investorUserId: app.user_id,
        dueDate: a.expires_at ?? null,
        at: a.updated_at ?? null,
      }),
    );
  }
  // Canonical account and business checks can exist before any legacy application.
  const [accounts, entities, profiles] = await Promise.all([
    safely(async () => rows(await s.from("account_identity_checks").select("id,user_id,status,updated_at").in("status", ["review", "declined"]).limit(SOURCE_LIMIT))),
    safely(async () => rows(await s.from("entity_verifications").select("id,profile_id,legal_name,kyb_status,entity_aml_status,updated_at").limit(SOURCE_LIMIT))),
    safely(async () => rows(await s.from("investment_profiles").select("id,owner_user_id,legal_name,display_label").limit(SOURCE_LIMIT))),
  ]);
  const byProfile = new Map(profiles.map((p: any) => [p.id, p]));
  // Account checks identify the exact login person, not one of their investing entities.
  const accountIds = [...new Set((accounts as any[]).map((c) => c.user_id).filter(Boolean))];
  const accountProfiles = accountIds.length
    ? await safely(async () => rows(await s.from("profiles").select("user_id,legal_name").in("user_id", accountIds)))
    : [];
  const accountNames = new Map<string, string>(accountProfiles.map((p: any) => [p.user_id, p.legal_name]));
  for (const c of accounts as any[]) {
    if (!verificationNeedsConfirmation(c.status)) continue;
    out.push(build(lookup, now, { id: `account-kyc:${c.id}`, source: "onboarding.account_kyc", area: "onboarding", recordType: "investor", recordId: c.user_id, recordTab: "identity", title: verificationReviewTitle("KYC", accountNames.get(c.user_id), true, c.status), reason: "Identity verification needs a decision", workflowState: c.status, requiredAction: "review", at: c.updated_at }));
  }
  for (const e of entities as any[]) {
    const profile = byProfile.get(e.profile_id) as any;
    if (!profile?.owner_user_id) continue;
    for (const [check, status] of [["KYB", e.kyb_status], ["AML", e.entity_aml_status]]) {
      if (!verificationNeedsConfirmation(status)) continue;
      out.push(build(lookup, now, { id: `entity-${check}:${e.id}`, source: `onboarding.entity_${check.toLowerCase()}`, area: "onboarding", recordType: "investor", recordId: profile.owner_user_id, recordTab: "profiles", investmentProfileId: e.profile_id, title: verificationReviewTitle(check as VerificationCheck, e.legal_name || profile.legal_name || profile.display_label, false, status), reason: "Business verification needs a decision", workflowState: status, requiredAction: "review", at: e.updated_at }));
    }
  }
  return out;
}

async function capitalItems(s: any, lookup: Lookup, now: Date, fundId?: string) {
  const out: WorkItem[] = [];

  let callQ = s
    .from("capital_calls")
    .select("id, offering_id, call_number, title, status, due_date, prepared_by, updated_at")
    .in("status", ["draft", "requested", "in_review"])
    .limit(SOURCE_LIMIT);
  if (fundId) callQ = callQ.eq("offering_id", fundId);
  for (const c of (await safely(async () => rows(await callQ))) as any[]) {
    // The fund manager approves and publishes; for Harmonious this is follow-up, never an approval.
    const action = c.status === "draft" ? "prepare" : "see";
    out.push(
      build(lookup, now, {
        id: `capital-call:${c.id}`,
        source: "capital.call",
        area: "capital",
        recordType: "fund",
        recordId: c.offering_id,
        recordTab: "capital",
        title: `Capital call ${c.call_number ?? ""}`.trim(),
        reason:
          action === "prepare"
            ? "Capital call is still being prepared"
            : c.status === "requested"
              ? "Capital call is waiting for the fund manager's approval"
              : "Capital call is approved and waiting for the fund manager to publish",
        workflowState: String(c.status),
        requiredAction: action,
        fundId: c.offering_id,
        dueDate: c.due_date ?? null,
        at: c.updated_at ?? null,
      }),
    );
  }

  let fundingQ = s
    .from("expected_fundings")
    .select(
      "id, offering_id, investor_user_id, investment_profile_id, status, expected_by, expected_amount_cents, received_amount_cents, updated_at",
    )
    .in("status", ["expected", "partially_received"])
    .limit(SOURCE_LIMIT);
  if (fundId) fundingQ = fundingQ.eq("offering_id", fundId);
  const fundings = await safely(async () => rows(await fundingQ));
  await fillPeople(s, lookup, (fundings as any[]).map((f) => f.investor_user_id));
  for (const f of fundings as any[]) {
    const partial = f.status === "partially_received";
    out.push(
      build(lookup, now, {
        id: `expected-funding:${f.id}`,
        source: "capital.expected",
        area: "capital",
        recordType: "fund",
        recordId: f.offering_id,
        recordTab: "capital",
        title: `${lookup.people.get(f.investor_user_id) ?? "Investor"} | expected funding`,
        reason: partial ? "Only part of the expected amount has arrived" : "Funds are still expected",
        workflowState: String(f.status),
        requiredAction: "review",
        fundId: f.offering_id,
        investorUserId: f.investor_user_id ?? null,
        investmentProfileId: f.investment_profile_id ?? null,
        dueDate: f.expected_by ?? null,
        blocked: partial,
        blockReason: partial ? "Partial funding received" : null,
        at: f.updated_at ?? null,
      }),
    );
  }

  return out;
}

async function reconciliationItems(s: any, lookup: Lookup, now: Date, fundId?: string) {
  const out: WorkItem[] = [];

  let q = s
    .from("bank_reconciliations")
    .select("id, offering_id, status, transaction_type, confidence, updated_at")
    .in("status", ["ingested", "auto_matched", "harmonious_reviewed", "information_requested"])
    .limit(SOURCE_LIMIT);
  if (fundId) q = q.eq("offering_id", fundId);
  for (const r of (await safely(async () => rows(await q))) as any[]) {
    const waiting = r.status === "harmonious_reviewed";
    const stalled = r.status === "information_requested";
    out.push(
      build(lookup, now, {
        id: `reconciliation:${r.id}`,
        source: "reconciliation.item",
        area: "accounting",
        recordType: "fund",
        recordId: r.offering_id,
        recordTab: "accounting",
        title: "Bank line to reconcile",
        reason: stalled
          ? "Information has been requested and not yet answered"
          : waiting
            ? "Reviewed by Harmonious and waiting for the other party"
            : r.status === "auto_matched"
              ? "A proposed match is waiting for review"
              : "Unmatched bank line",
        workflowState: String(r.status),
        requiredAction: waiting ? "approve" : "review",
        fundId: r.offering_id,
        blocked: stalled,
        blockReason: stalled ? "Waiting on requested information" : null,
        at: r.updated_at ?? null,
      }),
    );
  }

  let exQ = s
    .from("accounting_exceptions")
    .select("id, offering_id, kind, status, detail, is_material, opened_by, opened_at")
    .in("status", ["open", "investigating"])
    .limit(SOURCE_LIMIT);
  if (fundId) exQ = exQ.eq("offering_id", fundId);
  const exceptions = await safely(async () => rows(await exQ));
  await fillPeople(s, lookup, (exceptions as any[]).map((e) => e.opened_by));
  for (const e of exceptions as any[]) {
    out.push(
      build(lookup, now, {
        id: `accounting-exception:${e.id}`,
        source: "reconciliation.exception",
        area: "accounting",
        recordType: "fund",
        recordId: e.offering_id,
        recordTab: "accounting",
        title: "Accounting exception",
        reason: String(e.kind ?? "exception").replace(/_/g, " "),
        workflowState: String(e.status ?? "open"),
        requiredAction: "review",
        fundId: e.offering_id,
        assignedTo: e.opened_by ?? null,
        assignedToName: e.opened_by ? (lookup.people.get(e.opened_by) ?? null) : null,
        blocked: true,
        blockReason: String(e.kind ?? "exception").replace(/_/g, " "),
        at: e.opened_at ?? null,
      }),
    );
  }

  return out;
}

async function accountingItems(s: any, lookup: Lookup, now: Date, fundId?: string) {
  const out: WorkItem[] = [];

  let alertQ = s.from("bank_alerts").select("id, offering_id, kind, detected_at, bank_alert_events(action, created_at)").limit(SOURCE_LIMIT);
  if (fundId) alertQ = alertQ.eq("offering_id", fundId);
  const { alertState, ALERT_LABELS } = await import("@/lib/bank-alerts");
  for (const a of (await safely(async () => rows(await alertQ))) as any[]) {
    if (alertState(a.bank_alert_events ?? []).state === "resolved") continue;
    out.push(
      build(lookup, now, {
        id: `bank-alert:${a.id}`,
        source: "accounting.bank_alert",
        area: "accounting",
        recordType: "fund",
        recordId: a.offering_id,
        recordTab: "accounting",
        title: "Bank alert",
        reason: (ALERT_LABELS as Record<string, string>)[a.kind] ?? "Bank alert",
        workflowState: "open",
        requiredAction: "review",
        fundId: a.offering_id,
        at: a.detected_at ?? null,
      }),
    );
  }
  const fundOf = (bookId: string | null) => (bookId ? (lookup.books.get(bookId) ?? null) : null);

  const entries = await safely(async () =>
    rows(
      await s
        .from("journal_entries")
        .select("id, book_id, entry_no, memo, status, entry_date, prepared_by, updated_at")
        .in("status", ["draft", "reviewed", "approved"])
        .limit(SOURCE_LIMIT),
    ),
  );
  for (const e of entries as any[]) {
    const fund = fundOf(e.book_id);
    if (!fund || (fundId && fund !== fundId)) continue;
    const action = e.status === "draft" ? "prepare" : e.status === "reviewed" ? "approve" : "approve";
    out.push(
      build(lookup, now, {
        id: `journal:${e.id}`,
        source: "accounting.journal",
        area: "accounting",
        recordType: "fund",
        recordId: fund,
        recordTab: "accounting",
        title: `Journal entry ${e.entry_no ?? ""}`.trim(),
        reason:
          e.status === "draft"
            ? "Journal entry is still in preparation"
            : e.status === "reviewed"
              ? "Reviewed and waiting for approval"
              : "Approved but not yet posted",
        workflowState: String(e.status),
        requiredAction: action,
        fundId: fund,
        at: e.updated_at ?? null,
      }),
    );
  }

  const periods = await safely(async () =>
    rows(
      await s
        .from("accounting_periods")
        .select("id, book_id, label, status, period_end, updated_at")
        .in("status", ["soft_closed", "review"])
        .limit(SOURCE_LIMIT),
    ),
  );
  for (const p of periods as any[]) {
    const fund = fundOf(p.book_id);
    if (!fund || (fundId && fund !== fundId)) continue;
    out.push(
      build(lookup, now, {
        id: `period:${p.id}`,
        source: "accounting.period",
        area: "accounting",
        recordType: "fund",
        recordId: fund,
        recordTab: "accounting",
        title: `Period close | ${p.label ?? p.period_end ?? ""}`.trim(),
        reason: p.status === "review" ? "Close review in progress" : "Soft closed and awaiting review",
        workflowState: String(p.status),
        requiredAction: "review",
        fundId: fund,
        dueDate: p.period_end ?? null,
        at: p.updated_at ?? null,
      }),
    );
  }

  const valuations = await safely(async () =>
    rows(
      await s
        .from("asset_valuations")
        .select("id, offering_id, asset_name, status, valuation_date, updated_at")
        .in("status", ["draft", "review"])
        .limit(SOURCE_LIMIT),
    ),
  );
  for (const v of valuations as any[]) {
    if (fundId && v.offering_id !== fundId) continue;
    const returned = v.status === "returned";
    out.push(
      build(lookup, now, {
        id: `valuation:${v.id}`,
        source: "accounting.valuation",
        area: "accounting",
        recordType: "fund",
        recordId: v.offering_id,
        recordTab: "accounting",
        title: `Valuation | ${v.asset_name ?? "holding"}`,
        reason: returned
          ? "Valuation was challenged and sent back"
          : v.status === "review"
            ? "Valuation is waiting for review"
            : "Valuation is still being prepared",
        workflowState: String(v.status),
        requiredAction: v.status === "draft" ? "prepare" : "review",
        fundId: v.offering_id,
        blocked: returned,
        blockReason: returned ? "Valuation challenged" : null,
        at: v.updated_at ?? null,
      }),
    );
  }

  const navs = await safely(async () =>
    rows(
      await s
        .from("nav_versions")
        .select("id, offering_id, status, period_label, as_of_date, manager_challenge_note, updated_at")
        .in("status", ["draft", "review", "approved"])
        .limit(SOURCE_LIMIT),
    ),
  );
  for (const n of navs as any[]) {
    if (fundId && n.offering_id !== fundId) continue;
    const challenged = Boolean(n.manager_challenge_note);
    out.push(
      build(lookup, now, {
        id: `nav:${n.id}`,
        source: "accounting.nav",
        area: "accounting",
        recordType: "fund",
        recordId: n.offering_id,
        recordTab: "accounting",
        title: `NAV | ${n.period_label ?? n.as_of_date ?? ""}`.trim(),
        reason: challenged
          ? "The fund manager has challenged this NAV"
          : n.status === "draft"
            ? "NAV is still being prepared"
            : n.status === "review"
              ? "NAV is waiting for review"
              : "Approved and waiting to be published",
        workflowState: String(n.status),
        requiredAction: n.status === "draft" ? "prepare" : n.status === "review" ? "review" : "approve",
        fundId: n.offering_id,
        blocked: challenged,
        blockReason: challenged ? "Manager challenge outstanding" : null,
        at: n.updated_at ?? null,
      }),
    );
  }

  const runs = await safely(async () =>
    rows(
      await s
        .from("allocation_runs")
        .select("id, offering_id, status, period_end, difference_cents, manager_response, updated_at")
        .in("status", ["draft", "review", "manager_review", "approved"])
        .limit(SOURCE_LIMIT),
    ),
  );
  for (const r of runs as any[]) {
    if (fundId && r.offering_id !== fundId) continue;
    const difference = Number(r.difference_cents ?? 0) !== 0;
    const challenged = r.manager_response === "challenged";
    out.push(
      build(lookup, now, {
        id: `allocation:${r.id}`,
        source: "accounting.allocation",
        area: "accounting",
        recordType: "fund",
        recordId: r.offering_id,
        recordTab: "accounting",
        title: `Allocation run | ${r.period_end ?? ""}`.trim(),
        reason: difference
          ? "The run does not tie back to fund net assets"
          : challenged
            ? "The fund manager has challenged this run"
            : r.status === "draft"
              ? "Allocation run is still being prepared"
              : r.status === "approved"
                ? "Approved and waiting to be finalised"
                : "Allocation run is waiting for review",
        workflowState: String(r.status),
        requiredAction: r.status === "draft" ? "prepare" : r.status === "approved" ? "approve" : "review",
        fundId: r.offering_id,
        blocked: difference || challenged,
        blockReason: difference
          ? "Unexplained allocation difference"
          : challenged
            ? "Manager challenge outstanding"
            : null,
        at: r.updated_at ?? null,
      }),
    );
  }

  return out;
}

async function reportingItems(s: any, lookup: Lookup, now: Date, fundId?: string) {
  const out: WorkItem[] = [];
  let q = s
    .from("financial_reports")
    .select("id, offering_id, report_type, status, period_end, manager_response, updated_at")
    .in("status", ["prepared", "review", "approved"])
    .limit(SOURCE_LIMIT);
  if (fundId) q = q.eq("offering_id", fundId);
  for (const r of (await safely(async () => rows(await q))) as any[]) {
    const challenged = r.manager_response === "challenged";
    out.push(
      build(lookup, now, {
        id: `report:${r.id}`,
        source: "reports.report",
        area: "reports",
        recordType: "fund",
        recordId: r.offering_id,
        recordTab: "accounting",
        title: `${String(r.report_type ?? "report").replace(/_/g, " ")} | ${r.period_end ?? ""}`.trim(),
        reason: challenged
          ? "The fund manager has challenged this report"
          : r.status === "approved"
            ? "Approved and waiting to be published"
            : "Report is waiting for review",
        workflowState: String(r.status),
        requiredAction: r.status === "approved" ? "approve" : "review",
        fundId: r.offering_id,
        dueDate: r.period_end ?? null,
        blocked: challenged,
        blockReason: challenged ? "Manager challenge outstanding" : null,
        at: r.updated_at ?? null,
      }),
    );
  }
  return out;
}

async function documentItems(s: any, lookup: Lookup, now: Date, fundId?: string) {
  let q = s
    .from("investor_documents")
    .select("id, user_id, uploaded_by, prepared_for_person_id, offering_id, doc_kind, review_status, uploaded_at")
    // Uploads arrive as "new"; "pending" is kept for older rows.
    .in("review_status", ["new", "pending"])
    .limit(SOURCE_LIMIT);
  if (fundId) q = q.eq("offering_id", fundId);
  const docs = await safely(async () => rows(await q));
  await fillPeople(s, lookup, (docs as any[]).flatMap((d) => [d.user_id, d.uploaded_by]));
  // Files uploaded on someone's behalf name the investor, never the uploader.
  const personIds = [...new Set((docs as any[]).map((d) => d.prepared_for_person_id).filter(Boolean))];
  const personNames = new Map<string, string>();
  if (personIds.length) {
    const persons = await safely(async () =>
      rows(await s.from("persons").select("id, legal_first_name, legal_last_name, email").in("id", personIds)),
    );
    for (const p of persons as any[]) {
      const name = [p.legal_first_name, p.legal_last_name].filter(Boolean).join(" ").trim();
      personNames.set(p.id, name || p.email || "Investor");
    }
  }
  return (docs as any[]).map((d) => {
    const investorName =
      (d.prepared_for_person_id && personNames.get(d.prepared_for_person_id)) ||
      (d.user_id && d.user_id !== d.uploaded_by ? lookup.people.get(d.user_id) : null) ||
      (!d.prepared_for_person_id ? lookup.people.get(d.user_id) : null) ||
      "Investor";
    const uploader = d.uploaded_by ? lookup.people.get(d.uploaded_by) : null;
    const onBehalf = uploader && uploader !== investorName;
    const kind = d.doc_kind === "accreditation_proof" ? "accreditation proof" : String(d.doc_kind ?? "document").replace(/_/g, " ");
    return build(lookup, now, {
      id: `investor-document:${d.id}`,
      source: "documents.review",
      area: "documents",
      recordType: "investor",
      recordId: d.user_id,
      recordTab: "documents",
      title: `${investorName} | ${kind}${onBehalf ? ` · uploaded by ${uploader}` : ""}`,
      reason: d.doc_kind === "accreditation_proof" ? "Accreditation proof uploaded; review it before funding" : "Uploaded document is waiting for review",
      workflowState: String(d.review_status),
      requiredAction: "review",
      fundId: d.offering_id ?? null,
      investorUserId: d.user_id,
      submittedBy: d.uploaded_by ?? d.user_id ?? null,
      at: d.uploaded_at ?? null,
    });
  });
}

/** Contract ingestion alerts - derived per document, so never duplicated. */
async function contractItems(s: any, lookup: Lookup, now: Date, fundId?: string) {
  if (fundId) return [];
  const { contractAlerts } = await import("@/lib/contract-ingestion");
  const docs = await safely(async () =>
    rows(await s.from("client_governing_documents").select("*").neq("review_status", "superseded").limit(SOURCE_LIMIT)),
  );
  const today = now.toISOString().slice(0, 10);
  return (docs as any[]).flatMap((d) =>
    contractAlerts(d, today).map((a) =>
      build(lookup, now, {
        id: `contract:${d.id}:${a.kind}`,
        source: "clients.contracts",
        area: "clients",
        recordType: "client",
        recordId: d.client_id,
        recordTab: "contracts",
        title: `${a.title} | ${d.title}`,
        reason: a.title,
        workflowState: a.kind,
        requiredAction: a.kind === "awaiting_review" || a.kind === "amendment_review" ? "approve" : "prepare",
        clientId: d.client_id,
        at: d.updated_at ?? null,
      } as any),
    ),
  ).concat(await contractIntelligenceItems(s, lookup, now, docs as any[]));
}

/** Client 360 engagement tasks: missing SOW template, SOW blockers, custom pricing and reassignments. */
async function engagementItems(s: any, lookup: Lookup, now: Date, fundId?: string) {
  const { resolveSowTemplate, engagementTypeFor, findApplicableSow, NO_TEMPLATE_MESSAGE } = await import("@/lib/client-admin-model");
  const [funds, sows, templates, sels, reassign] = await Promise.all([
    safely(async () => rows(await s.from("offerings").select("id, name, fund_type, client_id, created_at").not("client_id", "is", null).limit(SOURCE_LIMIT))),
    safely(async () => rows(await s.from("client_sows").select("id, client_id, offering_id, status, executed_at, locked, amends_sow_id, review_blockers, title, updated_at").limit(SOURCE_LIMIT))),
    safely(async () => rows(await s.from("sow_templates").select("*"))),
    safely(async () => rows(await s.from("client_service_selections").select("id, client_id, offering_id, service_key, status, override_status, updated_at").not("status", "in", "(removed,terminated)").limit(SOURCE_LIMIT))),
    safely(async () => rows(await s.from("fund_client_reassignments").select("*").eq("status", "pending"))),
  ]);
  const today = now.toISOString().slice(0, 10);
  const out: any[] = [];
  const base = (o: any) => build(lookup, now, { source: "clients.engagements", area: "clients", recordType: "client", ...o } as any);
  for (const f of funds as any[]) {
    if (fundId && f.id !== fundId) continue;
    const app = findApplicableSow(sows as any[], f.client_id, f.id);
    if (app.executed || app.draft) continue;
    if (!(sels as any[]).some((x) => x.offering_id === f.id) && !(sows as any[]).length) continue;
    if (resolveSowTemplate(templates as any[], engagementTypeFor(f), today).status === "resolved") continue;
    out.push(base({ id: `engagement:${f.id}:no_template`, recordId: f.client_id, recordTab: "funds", title: `${NO_TEMPLATE_MESSAGE} | ${f.name}`, reason: NO_TEMPLATE_MESSAGE, workflowState: "no_template", requiredAction: "prepare", clientId: f.client_id, fundId: f.id, at: f.created_at }));
  }
  for (const w of sows as any[]) {
    if (w.executed_at || (fundId && w.offering_id !== fundId)) continue;
    const b = Array.isArray(w.review_blockers) ? w.review_blockers : [];
    if (!b.length) continue;
    out.push(base({ id: `engagement:sow:${w.id}:blocked`, recordId: w.client_id, recordTab: "services", title: `SOW needs attention | ${w.title}`, reason: b.map((x: any) => x.message).join(" "), workflowState: "sow_blocked", requiredAction: "prepare", clientId: w.client_id, at: w.updated_at }));
  }
  for (const x of sels as any[]) {
    if (x.override_status !== "pending_approval" || (fundId && x.offering_id !== fundId)) continue;
    out.push(base({ id: `engagement:price:${x.id}`, recordId: x.client_id, recordTab: "services", title: `Custom pricing awaiting approval | ${x.service_key}`, reason: "Custom pricing must be approved by a second person.", workflowState: "pricing_override", requiredAction: "approve", clientId: x.client_id, at: x.updated_at }));
  }
  for (const r of reassign as any[]) {
    if (fundId && r.offering_id !== fundId) continue;
    out.push(base({ id: `engagement:reassign:${r.id}`, recordId: r.to_client_id, recordTab: "funds", title: "Fund reassignment awaiting review", reason: r.reason, workflowState: "reassignment", requiredAction: "approve", clientId: r.to_client_id, fundId: r.offering_id, at: r.requested_at }));
  }
  return out;
}

/** Scope conflicts and renewal reminders - derived, one row per conflict / document. */
async function contractIntelligenceItems(s: any, lookup: Lookup, now: Date, docs: any[]) {
  if (!docs.length) return [];
  const { detectConflicts, computeLifecycle, renewalReminder, CONFLICT_TASK_TITLE } = await import("@/lib/contract-intelligence");
  const today = now.toISOString().slice(0, 10);
  const ids = docs.map((d) => d.id);
  const [terms, rels] = await Promise.all([
    safely(async () => rows(await s.from("contract_terms").select("document_id, term_key, current_value, amount_cents, service_key, status, source_page, source_section, source_quote").in("document_id", ids))),
    safely(async () => rows(await s.from("contract_document_relationships").select("*").eq("status", "active").eq("approval_status", "approved"))),
  ]);
  const withTerms = docs.map((d) => ({ ...d, applies_to_service_keys: d.applies_to_service_keys ?? [], terms: (terms as any[]).filter((t) => t.document_id === d.id) }));
  const byClient = new Map<string, any[]>();
  withTerms.forEach((d) => byClient.set(d.client_id, [...(byClient.get(d.client_id) ?? []), d]));
  const out: any[] = [];
  for (const [clientId, list] of byClient) {
    for (const c of detectConflicts(list, (rels as any[]).filter((r) => r.client_id === clientId), today)) {
      out.push(build(lookup, now, {
        id: `contract-conflict:${c.key}`,
        source: "clients.contracts",
        area: "clients",
        recordType: "client",
        recordId: clientId,
        recordTab: "contracts",
        title: `${CONFLICT_TASK_TITLE} | ${c.title}`,
        reason: c.title,
        workflowState: c.kind,
        requiredAction: "approve",
        clientId,
        at: null,
      } as any));
    }
  }
  for (const d of withTerms) {
    if (d.review_status !== "approved") continue;
    const r = renewalReminder(computeLifecycle(d, d.terms, today), today);
    if (r)
      out.push(build(lookup, now, {
        id: `contract:${d.id}:renewal`,
        source: "clients.contracts",
        area: "clients",
        recordType: "client",
        recordId: d.client_id,
        recordTab: "contracts",
        title: `Renewal in ${r.daysLeft} days (${r.bucket}-day reminder) | ${d.title}`,
        reason: "Renewal reminder: nothing renews or is sent automatically",
        workflowState: "renewal",
        requiredAction: "prepare",
        clientId: d.client_id,
        at: null,
      } as any));
  }
  return out;
}

/** Google Drive problems. One open row per problem (deduplicated at the source). */
async function driveExceptionItems(s: any, lookup: Lookup, now: Date, fundId?: string) {
  let q = s
    .from("drive_exceptions")
    .select("id, offering_id, issue_type, updated_at")
    .eq("status", "open")
    .limit(SOURCE_LIMIT);
  if (fundId) q = q.eq("offering_id", fundId);
  const rowsOut = await safely(async () => rows(await q));
  return (rowsOut as any[])
    .filter((r) => r.offering_id)
    .map((r) =>
      build(lookup, now, {
        id: `drive-exception:${r.id}`,
        source: "documents.drive",
        area: "documents",
        recordType: "fund",
        recordId: r.offering_id,
        recordTab: "documents",
        title: `Google Drive | ${String(r.issue_type).replace(/_/g, " ")}`,
        reason: "Google Drive filing needs attention",
        workflowState: String(r.issue_type),
        requiredAction: "prepare",
        fundId: r.offering_id,
        at: r.updated_at ?? null,
      }),
    );
}

/**
 * Distributions and outbound payments (Phase D).
 *
 * Every line below is read from the distribution record that owns it. There is
 * no queue status: a batch waiting for review is simply a batch whose own
 * status says so, and it leaves the queue the moment that status moves. Money
 * detail never travels with an item - only the fund, the stage and the reason.
 */
async function distributionItems(s: any, lookup: Lookup, now: Date, fundId?: string) {
  const out: WorkItem[] = [];

  let batchQuery = s
    .from("distribution_batches")
    .select(
      "id, offering_id, batch_number, title, status, payment_status, balances, payment_date, recipient_count, prepared_by, updated_at",
    )
    .not("status", "in", "(completed,superseded,cancelled)")
    .limit(SOURCE_LIMIT);
  if (fundId) batchQuery = batchQuery.eq("offering_id", fundId);
  const batches = await safely(async () => rows(await batchQuery));

  const STAGE: Record<string, { action: "prepare" | "review" | "approve" | "execute"; reason: string }> = {
    draft: { action: "prepare", reason: "Distribution is still being prepared" },
    proposed: { action: "prepare", reason: "Proposed distribution has not been sent for review" },
    harmonious_review: { action: "review", reason: "Waiting for Harmonious review" },
    manager_approval: { action: "review", reason: "Waiting for the fund manager's approval" },
    investor_confirmation: { action: "review", reason: "Waiting for investor confirmation" },
    final_approval: { action: "approve", reason: "Waiting for final Harmonious approval" },
    approved: { action: "execute", reason: "Approved and waiting to be sent" },
    executing: { action: "review", reason: "Payments are in flight" },
  };

  for (const b of batches as any[]) {
    const stage = STAGE[String(b.status)];
    if (!stage) continue;
    const unbalanced = b.balances === false;
    out.push(
      build(lookup, now, {
        id: `distribution-batch:${b.id}`,
        source: "capital.distribution",
        area: "capital",
        recordType: "fund",
        recordId: b.offering_id,
        recordTab: "capital",
        title: `${b.title ?? `Distribution #${b.batch_number}`} · ${b.recipient_count ?? 0} investors`,
        reason: unbalanced ? "Gross less withholding and fees does not equal the net payments" : stage.reason,
        workflowState: String(b.status),
        requiredAction: unbalanced ? "review" : stage.action,
        fundId: b.offering_id,
        assignedTo: null,
        // payment_date is a real column on the batch; nothing is invented.
        dueDate: b.payment_date ?? null,
        ...(unbalanced ? { blocked: true, blockReason: "The batch does not reconcile" } : {}),
        at: b.updated_at ?? null,
      }),
    );
  }

  const exceptions = await safely(async () =>
    rows(
      await s
        .from("distribution_exceptions")
        .select("id, offering_id, batch_id, distribution_line_id, kind, status, detail, created_at")
        .neq("status", "resolved")
        .limit(SOURCE_LIMIT),
    ),
  );
  for (const e of exceptions as any[]) {
    if (fundId && e.offering_id !== fundId) continue;
    out.push(
      build(lookup, now, {
        id: `distribution-exception:${e.id}`,
        source: "capital.distribution.exception",
        area: "capital",
        recordType: "fund",
        recordId: e.offering_id,
        recordTab: "banking",
        title: `Distribution exception | ${String(e.kind ?? "exception").replace(/_/g, " ")}`,
        reason: String(e.kind ?? "exception").replace(/_/g, " "),
        workflowState: String(e.status ?? "open"),
        requiredAction: "review",
        fundId: e.offering_id,
        investorUserId: null,
        blocked: true,
        blockReason: String(e.kind ?? "exception").replace(/_/g, " "),
        at: e.created_at ?? null,
      }),
    );
  }

  const changes = await safely(async () =>
    rows(
      await s
        .from("payment_instruction_changes")
        .select(
          "id, offering_id, investor_user_id, requested_by, status, change_kind, cooling_off_until, requested_at, updated_at",
        )
        .not("status", "in", "(approved,rejected,cancelled)")
        .limit(SOURCE_LIMIT),
    ),
  );
  await fillPeople(s, lookup, (changes as any[]).map((c) => c.investor_user_id).filter(Boolean));
  for (const c of changes as any[]) {
    if (fundId && c.offering_id && c.offering_id !== fundId) continue;
    const cooling = c.cooling_off_until ? new Date(c.cooling_off_until).getTime() > now.getTime() : false;
    out.push(
      build(lookup, now, {
        id: `payment-instruction-change:${c.id}`,
        source: "capital.payment_instruction",
        area: "capital",
        recordType: "investor",
        recordId: c.investor_user_id,
        recordTab: "capital",
        title: `${(c.investor_user_id && lookup.people.get(c.investor_user_id)) || (c.investor_user_id ? "Investor" : "Investor without an account yet")} | payment destination change`,
        reason: `${cooling
          ? "In the cooling-off period before the new destination can be used"
          : "A change of payment destination is waiting for verification and approval"}${c.requested_by && c.requested_by !== c.investor_user_id ? ". Entered for the investor by someone else; verify with the investor directly" : ""}`,
        workflowState: String(c.status),
        requiredAction: "review",
        fundId: c.offering_id ?? null,
        investorUserId: c.investor_user_id,
        blocked: true,
        blockReason: cooling ? "Cooling-off period" : "Destination not yet verified",
        at: c.updated_at ?? c.requested_at ?? null,
      }),
    );
  }

  const payments = await safely(async () =>
    rows(
      await s
        .from("distribution_payments")
        .select("id, offering_id, distribution_line_id, status, failure_reason, updated_at")
        .in("status", ["failed", "returned", "reversed"])
        .limit(SOURCE_LIMIT),
    ),
  );
  for (const p of payments as any[]) {
    if (fundId && p.offering_id !== fundId) continue;
    out.push(
      build(lookup, now, {
        id: `distribution-payment:${p.id}`,
        source: "capital.distribution.payment",
        area: "capital",
        recordType: "fund",
        recordId: p.offering_id,
        recordTab: "banking",
        title: `Payment ${String(p.status)}`,
        reason: String(p.failure_reason ?? "The bank did not complete this payment"),
        workflowState: String(p.status),
        requiredAction: "review",
        fundId: p.offering_id,
        blocked: true,
        blockReason: String(p.status) === "returned" ? "Payment returned" : "Payment failed",
        at: p.updated_at ?? null,
      }),
    );
  }

  const settled = await safely(async () =>
    rows(
      await s
        .from("distribution_lines")
        .select(
          "id, offering_id, investor_user_id, display_name, payment_state, reconciliation_state, accounting_state, updated_at",
        )
        .eq("payment_state", "confirmed")
        .limit(SOURCE_LIMIT),
    ),
  );
  for (const l of settled as any[]) {
    if (fundId && l.offering_id !== fundId) continue;
    const reconciled = l.reconciliation_state === "reconciled";
    const posted = l.accounting_state === "posted";
    if (reconciled && posted) continue;
    out.push(
      build(lookup, now, {
        id: `distribution-settlement:${l.id}`,
        source: reconciled ? "capital.distribution.accounting" : "capital.distribution.reconciliation",
        area: reconciled ? "accounting" : "capital",
        recordType: "fund",
        recordId: l.offering_id,
        recordTab: reconciled ? "accounting" : "banking",
        title: `${l.display_name ?? "Investor"} | paid, ${reconciled ? "awaiting accounting" : "awaiting reconciliation"}`,
        reason: reconciled
          ? "The bank payment is reconciled and the journal has not been posted"
          : "The bank has confirmed the payment and it is not reconciled yet",
        workflowState: reconciled ? String(l.accounting_state) : String(l.reconciliation_state),
        requiredAction: "review",
        fundId: l.offering_id,
        investorUserId: l.investor_user_id ?? null,
        at: l.updated_at ?? null,
      }),
    );
  }

  return out;
}

async function fundRequestItems(s: any, lookup: Lookup, now: Date) {
  const requests = await safely(async () =>
    rows(
      await s
        .from("fund_requests")
        .select("id, client_id, fund_name, status, created_at, updated_at")
        .eq("status", "submitted")
        .limit(SOURCE_LIMIT),
    ),
  );
  return (requests as any[]).map((r) =>
    build(lookup, now, {
      id: `fund-request:${r.id}`,
      source: "funds.request",
      area: "funds",
      recordType: "client",
      recordId: r.client_id,
      recordTab: "overview",
      title: `New fund request | ${r.fund_name}`,
      reason: "New fund request requires review",
      workflowState: String(r.status),
      requiredAction: "review",
      clientId: r.client_id,
      dueDate: null,
      at: r.updated_at ?? r.created_at ?? null,
    }),
  );
}

/** Fund setup drafts waiting for approval (fees & terms, extra questions). */
async function fundSetupDraftItems(s: any, lookup: Lookup, now: Date) {
  const econ = (await safely(async () => rows(await s.from("fund_economics_versions").select("id, setup_id, version, updated_at, created_at, fund_setups!inner(offering_id)").eq("status", "draft").limit(SOURCE_LIMIT)))) as any[];
  const qs = (await safely(async () => rows(await s.from("fund_questionnaire_sections").select("id, offering_id, version, created_at").eq("status", "draft").limit(SOURCE_LIMIT)))) as any[];
  const item = (id: string, fundId: string, title: string, reason: string, at: string | null, stall: number = STALL_DAYS.setupDraft, source = "funds.setup_draft", state = "draft") => {
    const stalled = isStalled(at, now, stall);
    return build(lookup, now, { id, source, area: "funds", recordType: "fund", recordId: fundId, recordTab: "setup", title: stalled ? `Stalled · ${title}` : title, reason: `${reason}. ${waitingLabel(at, now)}.`, workflowState: stalled ? "stalled" : state, requiredAction: "approve", fundId, dueDate: null, at } as any);
  };
  // Manager-owned launch and signer work, shown only once it has stalled.
  const ready = (await safely(async () => rows(await s.from("fund_setups").select("id, offering_id, launch_state, launch_approved_at, updated_at").eq("launch_state", "ready").is("launched_at", null).limit(SOURCE_LIMIT)))) as any[];
  const signers = (await safely(async () => rows(await s.from("fund_signatories").select("id, offering_id, added_at, persons(kyc_status)").eq("status", "active").limit(SOURCE_LIMIT)))) as any[];
  return [
    ...econ.map((v) => item(`fund-economics:${v.id}`, v.fund_setups?.offering_id, "Fees & terms draft", `Version ${v.version} is waiting for approval`, v.updated_at ?? v.created_at ?? null)),
    ...qs.map((v) => item(`fund-questions:${v.id}`, v.offering_id, "Extra fund questions draft", `Version ${v.version} is waiting for approval`, v.updated_at ?? v.created_at ?? null)),
    ...ready.filter((r) => isStalled(r.launch_approved_at ?? r.updated_at, now, STALL_DAYS.launchReady))
      .map((r) => item(`fund-launch:${r.id}`, r.offering_id, "Ready to launch, not launched", "Setup is complete but the fund has not been launched", r.launch_approved_at ?? r.updated_at, STALL_DAYS.launchReady, "funds.launch_stalled", "ready")),
    ...signers.filter((g) => g.persons?.kyc_status !== "approved" && isStalled(g.added_at, now, STALL_DAYS.signerCheck))
      .map((g) => item(`fund-signer:${g.id}`, g.offering_id, "Signer ID check not finished", "A fund signer has not completed the identity check", g.added_at, STALL_DAYS.signerCheck, "funds.signer_stalled", "signer_check")),
  ].filter((x: any) => x.recordId);
}

/* -------------------------------------------------------------- the queue */


/** Investor Records Sync review items (Phase 3.5). Titles carry no sensitive values. */
async function investorSyncItems(s: any, lookup: Lookup, now: Date, fundId?: string) {
  let q = s
    .from("fund_record_sync_items")
    .select("id, offering_id, category, queue_kind, status, last_seen_at")
    .in("status", ["open", "in_progress"])
    .neq("category", "matched")
    .limit(SOURCE_LIMIT);
  if (fundId) q = q.eq("offering_id", fundId);
  const { QUEUE_KINDS } = await import("@/lib/fund-integrity");
  const rowsOut = await safely(async () => rows(await q));
  return (rowsOut as any[])
    .filter((r) => r.offering_id)
    .map((r) =>
      build(lookup, now, {
        id: `investor-sync:${r.id}`,
        source: "documents.investor_sync",
        area: "documents",
        recordType: "fund",
        recordId: r.offering_id,
        recordTab: "documents",
        title: (QUEUE_KINDS as Record<string, string>)[r.queue_kind] ?? "Investor Record Review",
        reason: "Investor Records Sync found something for Harmonious to decide",
        workflowState: String(r.category),
        requiredAction: "review",
        fundId: r.offering_id,
        at: r.last_seen_at ?? null,
      }),
    );
}

const COLLECTORS: {
  area: OpsArea;
  load: (s: any, lookup: Lookup, now: Date, fundId?: string) => Promise<WorkItem[]>;
}[] = [
  { area: "onboarding", load: onboardingItems },
  { area: "funds", load: (s, l, n) => fundRequestItems(s, l, n) },
  { area: "funds", load: (s, l, n) => fundSetupDraftItems(s, l, n) },
  { area: "onboarding", load: (s, l, n) => identityItems(s, l, n) },
  { area: "capital", load: capitalItems },
  { area: "accounting", load: reconciliationItems },
  { area: "accounting", load: accountingItems },
  { area: "reports", load: reportingItems },
  { area: "documents", load: documentItems },
  { area: "documents", load: driveExceptionItems },
  { area: "documents", load: investorSyncItems },
  { area: "clients", load: contractItems },
  { area: "clients", load: engagementItems },
  { area: "capital", load: distributionItems },


];

export type WorkQueueInput = {
  filters?: WorkFilters;
  page?: number;
  pageSize?: number;
};

/** Everything Operations Home needs, already narrowed to what this person may act on. */
export async function workQueue(context: Ctx, input: WorkQueueInput = {}) {
  const { capabilities, roles } = await requireOperations(context);
  const s = context.supabase;
  const now = new Date();
  const filters = input.filters ?? {};
  const lookup = await lookups(s);

  // never read an area this person may not see
  const { items: collectedItems, completeness: done } = await collectAll(capabilities, (load) => load(s, lookup, now, filters.fundId));

  // Demo funds are for testing; they never become Operations tasks.
  const authorized = filterByCapability(collectedItems, capabilities).filter(summaryIsSafe).filter((i) => !isDemoItem(i, lookup.demo));
  const filtered = sortItems(applyFilters(authorized, filters, context.userId, now));
  const page = paginate(filtered, input.page ?? 1, input.pageSize ?? 25);

  const sections = groupBySection(authorized, now);
  const sectionCounts = Object.fromEntries(
    Object.entries(sections).map(([key, items]) => [key, items.length]),
  ) as Record<WorkSection, number>;

  return {
    viewerId: context.userId,
    roles,
    capabilities,
    items: page.rows.map((item) => ({ ...item, destination: destinationFor(item), section: sectionOf(item, now), assignable: isAssignable(item) })),
    ...done,
    total: page.total,
    page: page.page,
    pages: page.pages,
    sectionCounts,
    byArea: countBy(authorized, (i) => i.area),
    byPriority: countBy(authorized, (i) => i.priority),
    mine: authorized.filter((i) => i.assignedTo === context.userId).length,
    funds: [...lookup.funds.entries()]
      .filter(([id]) => authorized.some((i) => i.fundId === id))
      .map(([id, f]) => ({ id, name: f.name })),
    clients: [...lookup.clients.entries()]
      .filter(([id]) => authorized.some((i) => i.clientId === id))
      .map(([id, name]) => ({ id, name })),
    unconfigured: UNCONFIGURED_AREAS,
  };
}

/** One inbox of every review/approval this staff member may see, oldest first. Read only. */
export async function approvalsInbox(context: Ctx) {
  const { capabilities } = await requireOperations(context);
  const { isApprovalItem, sortOldestFirst, waitingDays, isStalledApproval } = await import("@/lib/approvals-inbox");
  const s = context.supabase;
  const now = new Date();
  const lookup = await lookups(s);
  const { items: collectedItems, completeness: done } = await collectAll(capabilities, (load) => load(s, lookup, now));
  const all = sortOldestFirst(filterByCapability(collectedItems, capabilities).filter(summaryIsSafe).filter(isApprovalItem).filter((i) => !isDemoItem(i, lookup.demo)));
  const items = all.slice(0, 300);
  const capped = all.length > items.length;
  return {
    ...done,
    partial: done.partial || capped,
    viewerId: context.userId,
    total: all.length,
    shown: items.length,
    stalled: all.filter((i) => isStalledApproval(i.at, now)).length,
    items: items.map((i) => ({
      id: i.id, source: i.source, title: i.title, reason: i.reason, requiredAction: i.requiredAction,
      fundId: i.fundId ?? null, fundName: i.fundName ?? null, clientId: i.clientId ?? null, clientName: i.clientName ?? null,
      investorName: i.investorName ?? null, assignedTo: i.assignedTo ?? null, assignedToName: i.assignedToName ?? null, at: i.at ?? null,
      days: waitingDays(i.at, now), stalled: isStalledApproval(i.at, now), destination: destinationFor(i),
    })),
  };
}

/** The sanitized trail already kept by the platform, newest first. */
export async function recentOperationsActivity(context: Ctx, limit = 20) {
  await requireOperations(context);
  const s = context.supabase;
  const events = await safely(async () =>
    rows(
      await s
        .from("ai_action_log")
        .select("id, client_id, created_at, actor_role, feature, action, summary, actor_id")
        .order("created_at", { ascending: false })
        .limit(limit),
    ),
  );
  const lookup = await lookups(s);
  await fillPeople(s, lookup, (events as any[]).map((e) => e.actor_id));
  return {
    activity: (events as any[]).map((e) =>
      redactActivity({
        at: e.created_at,
        actor: e.actor_id ? (lookup.people.get(e.actor_id) ?? "Harmonious team") : "Harmonious team",
        capacity: String(e.actor_role ?? "operations"),
        action: String(e.action ?? "").replace(/_/g, " "),
        resource: e.client_id ? (lookup.clients.get(e.client_id) ?? "Client") : (e.feature ?? "Platform"),
        detail: e.summary ? { summary: e.summary } : null,
      }),
    ),
  };
}

export async function workOwnerOptions(context: Ctx) {
  await requireOperations(context);
  const { viewerScope } = await import("@/lib/staff-directory.server");
  const { mayOwnOnboarding } = await import("@/lib/ops-work-items");
  const scope = await viewerScope(context.userId);
  const ids = [...scope.staff.keys()];
  const { data: profiles } = ids.length
    ? await scope.db.from("profiles").select("user_id, legal_name, email").in("user_id", ids)
    : { data: [] };
  const names = new Map(((profiles ?? []) as any[]).map((p) => [p.user_id, p.legal_name || p.email || "Staff member"]));
  return ids.map((id) => {
    return {
      id,
      name: names.get(id) ?? "Staff member",
      canOnboard: mayOwnOnboarding(scope.staff.get(id) ?? []),
    };
  }).sort((a, b) => a.name.localeCompare(b.name));
}

export type { OpsCapability };

/**
 * Every item waiting on a Harmonious review or approval, read with the server
 * client for the #operations Slack alert sweep. Only allow-listed fields leave.
 */
export async function pendingApprovalItemsForAlerts(s: any): Promise<WorkItem[]> {
  const { isApprovalItem } = await import("@/lib/approvals-inbox");
  const lookup = await lookups(s);
  const now = new Date();
  const collected = await Promise.all(COLLECTORS.map(({ load }) => load(s, lookup, now).catch(() => [] as WorkItem[])));
  return collected.flat().filter(summaryIsSafe).filter((i) => !isDemoItem(i, lookup.demo)).filter(isApprovalItem);
}

/** Harmonious-only stalled list: fund setup work plus investors idle 7+ days. Read only. */
export async function stalledWork(context: Ctx) {
  const c = newCompleteness();
  const items = await completeness.run(c, () => stalledWorkItems(context));
  return { items, ...summarizeCompleteness(c) };
}

async function stalledWorkItems(context: Ctx) {
  const { capabilities } = await requireOperations(context);
  const { INVESTOR_STALL_DAYS, investorStageAction, daysWaiting, dedupeStalledWork } = await import("@/lib/stalled-items");
  const s = context.supabase;
  const now = new Date();
  const lookup = await lookups(s);
  const out: { id: string; kind: "fund" | "investor"; fundId: string; fundName: string | null; investorName: string | null; action: string; owner: string; days: number | null; href: string }[] = [];
  if (can(capabilities, "funds", "see")) {
    for (const i of (await fundSetupDraftItems(s, lookup, now)) as any[]) {
      if (i.workflowState !== "stalled" && !String(i.source).endsWith("_stalled")) continue;
      out.push({ id: i.id, kind: "fund", fundId: i.fundId, fundName: i.fundName, investorName: null, action: String(i.title).replace(/^Stalled · /, ""), owner: "Fund manager", days: daysWaiting(i.at, now), href: destinationFor(i) });
    }
  }
  if (can(capabilities, "onboarding", "see") || can(capabilities, "investors", "see")) {
    const cutoff = new Date(now.getTime() - INVESTOR_STALL_DAYS * 86_400_000).toISOString();
    const obs = (await safely(async () => rows(await s.from("investor_onboardings").select("id, offering_id, stage, funding_status, person_id, executed_snapshot, last_activity_at, updated_at").is("removed_at", null).lt("updated_at", cutoff).limit(SOURCE_LIMIT)))) as any[];
    const pids = [...new Set(obs.map((o) => o.person_id).filter(Boolean))];
    const people = pids.length ? ((await safely(async () => rows(await s.from("persons").select("id, preferred_name, legal_first_name, legal_last_name").in("id", pids)))) as any[]) : [];
    const name = new Map(people.map((p) => [p.id, p.preferred_name || [p.legal_first_name, p.legal_last_name].filter(Boolean).join(" ")]));
    for (const o of obs) {
      const base = investorStageAction(o.stage);
      const signedLabel = onboardingSigningLabel(o.stage, o.executed_snapshot != null);
      const step = base && signedLabel ? { action: signedLabel, owner: signedLabel === "Waiting on investor signature" ? "Investor" : "Fund manager" } : base;
      const since = o.last_activity_at ?? o.updated_at;
      if (!step || ["funded", "settled"].includes(String(o.funding_status)) || (daysWaiting(since, now) ?? 0) < INVESTOR_STALL_DAYS) continue;
      out.push({ id: `investor:${o.id}`, kind: "investor", fundId: o.offering_id, fundName: lookup.funds.get(o.offering_id)?.name ?? null, investorName: name.get(o.person_id) || "Unnamed investor", action: step.action, owner: step.owner, days: daysWaiting(since, now), href: `/ops/fund/${o.offering_id}/investor/${o.id}` });
    }
  }
  return dedupeStalledWork(out.filter((i) => !isDemoItem({ fundId: i.fundId, clientId: lookup.funds.get(i.fundId)?.clientId ?? null }, lookup.demo))).sort((a, b) => (b.days ?? 0) - (a.days ?? 0));
}
