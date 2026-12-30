/**
 * Slack alert to #operations whenever something is submitted, tagging the assigned
 * Operations person (falls back to the Account Manager). Server-only, best-effort:
 * never throws, never blocks the submission. Messages carry only the item name,
 * fund/client, submitter and a link - never amounts, tax IDs, bank or ID details.
 */
import { operationsNoticeUrl, verificationNotice, type VerificationCheck } from "@/lib/verification-alert-model";
const GATEWAY = "https://connector-gateway.lovable.dev/slack/api";
export const OPS_SLACK_CHANNEL = "C057SPLASCR"; // #operations
export const COMPLIANCE_SLACK_CHANNEL = "C0C9TBQTXNY"; // #compliance-regulatory
/** Tagged (and given the to-do) when a fund or client has no Operations owner or Account Manager. */
export const FALLBACK_OWNER_EMAIL = "jenner@harmonious.co";
export const TECH_SLACK_CHANNEL = "C0CKHUVVB32"; // #harmonious-platform: Tech section reports and error spikes

const admin = async () => (await import("@/integrations/supabase/client.server")).supabaseAdmin as any;

export type SubmissionNotice = {
  kind: string;
  /** Short, non-sensitive label, e.g. "Document - Operating Agreement". */
  title: string;
  offeringId?: string | null;
  clientId?: string | null;
  submittedBy?: string | null;
  /** Path on the Harmonious site, e.g. "/ops/fund/123". */
  path?: string | null;
  /** Stable id of the thing submitted, for repeat suppression. */
  ref?: string | null;
  /** Completion alert: tags both the Operations owner and the Account Manager. */
  completed?: boolean;
  /** Send at most once ever for this kind+ref (no 5-minute window). */
  once?: boolean;
  /** Recorded by the platform (sync, webhook, reconciliation), not a person's action. */
  automatic?: boolean;
  /** Header word in place of "Action required" when the immediate event needs a more specific label. */
  heading?: string;
  /** Fallback place label when no fund or client is linked (defaults to "Harmonious"). */
  placeLabel?: string | null;
};

const INVESTOR_EVENT_TITLES: Record<string, (who: string, automatic: boolean) => string> = {
  questionnaire_submitted: (w) => `${w} submitted the questionnaire`,
  signature_completed: (w, auto) => (auto ? `${w}'s subscription documents are fully signed` : `${w} signed subscription documents`),
  investor_reports_funds_sent: (w) => `${w} reported a wire sent`,
  amount_requested: (w) => `${w} submitted an investment amount`,
  verification_completed: (w) => `${w}'s identity check finished`,
};

/** Slack title naming the investing party when known. Null for events that never alert. Pure, for tests. */
export function investorEventTitle(event: string, partyName: string | null | undefined, automatic = false): string | null {
  const f = INVESTOR_EVENT_TITLES[event];
  if (!f) return null;
  const who = typeof partyName === "string" && partyName.trim() ? partyName.trim() : "Investor";
  return f(who, automatic);
}

/** Who-did-it line: never "someone"; platform-recorded items show only the event time. Pure, for tests. */
export function actorLine(n: { completed?: boolean; submitter: string | null; automatic?: boolean; when: string }): string {
  if (n.automatic || !n.submitter) return n.when;
  return `${n.completed ? "Completed" : "Submitted"} by ${n.submitter} · ${n.when}`;
}

/** Operations owner and Account Manager (distinct people). Pure, for tests. */
export function pickOwners(team: { role: string; userId: string | null }[]): { userId: string; role: string }[] {
  const out: { userId: string; role: string }[] = [];
  for (const role of ["operations", "account_manager"]) {
    const m = team.find((t) => t.role === role && t.userId && !out.some((o) => o.userId === t.userId));
    if (m?.userId) out.push({ userId: m.userId, role });
  }
  return out;
}

/** Operations owner first, then Account Manager. Pure, for tests. */
export function pickOwner(team: { role: string; userId: string | null }[]): { userId: string; role: string } | null {
  for (const role of ["operations", "account_manager"]) {
    const m = team.find((t) => t.role === role && t.userId);
    if (m?.userId) return { userId: m.userId, role };
  }
  return null;
}

/** Five-minute bucket so repeat clicks send one message. Pure, for tests. */
export function dedupeKey(n: Pick<SubmissionNotice, "kind" | "ref" | "offeringId" | "clientId" | "title">, at = Date.now()) {
  return `${n.kind}:${n.ref ?? n.offeringId ?? n.clientId ?? "-"}:${n.title}:${Math.floor(at / 300000)}`;
}

/** Only the allow-listed fields ever reach Slack. Pure, for tests. */
export function buildMessage(n: { title: string; place: string; submitter: string | null; mention: string | null; url: string; when: string; completed?: boolean; automatic?: boolean; heading?: string }) {
  const tag = n.mention ?? "_No Operations owner assigned._";
  const head = n.completed ? "Completed" : (n.heading ?? "Action required");
  const text = `${tag} ${head} · ${n.place}`;
  return {
    text,
    blocks: [
      { type: "section", text: { type: "mrkdwn", text: `${tag} *${head} · ${n.place}*\n${n.title}` } },
      { type: "context", elements: [{ type: "mrkdwn", text: actorLine(n) }] },
      { type: "actions", elements: [{ type: "button", text: { type: "plain_text", text: "Open in Harmonious" }, url: n.url }] },
    ],
  };
}

/** True while automated tests run; tests must never post to real Slack channels. */
export function slackSendingDisabled(env: Record<string, string | undefined> = process.env): boolean {
  return Boolean(env["VITEST"] || env["NODE_ENV"] === "test");
}

async function slack(method: string, body: Record<string, unknown>) {
  if (slackSendingDisabled()) return { ok: false, error: "disabled_in_tests" } as any;
  const lk = process.env["LOVABLE_API_KEY"], key = process.env["SLACK_API_KEY"];
  if (!lk || !key) return { ok: false, error: "not_connected" } as any;
  const res = await fetch(`${GATEWAY}/${method}`, {
    method: "POST",
    headers: { Authorization: `Bearer ${lk}`, "X-Connection-Api-Key": key, "Content-Type": "application/json; charset=utf-8" },
    body: JSON.stringify(body),
  });
  const data: any = await res.json().catch(() => ({}));
  if (!res.ok || !data.ok) console.error(`Slack ${method} failed [${res.status}]: ${data.error ?? "unknown"}`);
  return data;
}

async function slackIdFor(db: any, userId: string): Promise<string | null> {
  const { data: p } = await db.from("profiles").select("email, slack_user_id").eq("user_id", userId).maybeSingle();
  if (p?.slack_user_id) return p.slack_user_id;
  if (!p?.email) return null;
  const r = await slack(`users.lookupByEmail?email=${encodeURIComponent(p.email)}`, {});
  const id = r?.ok ? (r.user?.id as string) : null;
  if (id) await db.from("profiles").update({ slack_user_id: id }).eq("user_id", userId).then(() => null, () => null);
  return id;
}

/** To-do rows for each person tagged on an alert; one per person per alert, best-effort. Pure inputs, for tests. */
export function alertTaskRows(a: { key: string; owners: string[]; title: string; place: string; url: string; offeringId: string | null; clientId: string | null; createdBy: string | null }) {
  return [...new Set(a.owners)].map((assignee) => ({
    title: `${a.title.split("\n")[0]} · ${a.place}`.slice(0, 240),
    description: `${a.title}\n\nOpen in Harmonious: ${a.url}`,
    priority: "normal", status: "open", source: "workflow", source_ref: `slack_alert:${a.key}:${assignee}`,
    assignee_user_id: assignee, offering_id: a.offeringId, client_id: a.clientId, created_by: a.createdBy,
  }));
}

async function createAlertTasks(db: any, a: Parameters<typeof alertTaskRows>[0]) {
  try {
    for (const row of alertTaskRows(a)) {
      const { data: existing } = await db.from("staff_tasks").select("id").eq("source", "workflow").eq("source_ref", row.source_ref).maybeSingle();
      if (existing) continue;
      const { data, error } = await db.from("staff_tasks").insert(row).select("id").single();
      if (error) { console.error("alert task", error.message); continue; }
      await db.from("staff_task_events").insert({ task_id: data.id, actor_user_id: a.createdBy ?? row.assignee_user_id, kind: "created", detail: { assignee: row.assignee_user_id, source: "slack_alert" } }).then(() => null, () => null);
    }
  } catch (e) {
    console.error("alert tasks", e);
  }
}

export async function notifySubmission(n: SubmissionNotice): Promise<void> {
  try {
    const db = await admin();
    const key = n.once ? `${n.kind}:${n.ref ?? n.title}` : dedupeKey(n);
    const { error: dup } = await db.from("ops_slack_notifications").insert({ dedupe_key: key, kind: n.kind, offering_id: n.offeringId ?? null, client_id: n.clientId ?? null, status: "pending" });
    if (dup) return; // already sent in this window
    const team = await import("@/lib/harmonious-team.server");
    let members: { role: string; userId: string | null }[] = [];
    let place = n.placeLabel?.trim() || "Harmonious";
    let clientId = n.clientId ?? null;
    if (n.offeringId) {
      const t = await team.loadFundTeam(n.offeringId).catch(() => null);
      members = (t?.team ?? []) as any;
      clientId = clientId ?? t?.clientId ?? null;
      const { data: f } = await db.from("offerings").select("name").eq("id", n.offeringId).maybeSingle();
      place = f?.name ?? place;
    } else if (clientId) {
      members = ((await team.loadClientTeam(clientId)) as any[]).map((a) => ({ role: a.team_role, userId: a.user_id }));
      const { data: c } = await db.from("clients").select("name").eq("id", clientId).maybeSingle();
      place = c?.name ?? place;
    }
    // Never tag the submitter as their own reviewer.
    const others = members.filter((m) => m.userId !== n.submittedBy);
    const owners = n.completed ? pickOwners(others) : (() => { const o = pickOwner(others); return o ? [o] : []; })();
    if (!owners.length) {
      // No Operations owner or Account Manager on this fund/client: Jenner Smith covers it.
      const { data: fb } = await db.from("profiles").select("user_id").eq("email", FALLBACK_OWNER_EMAIL).maybeSingle();
      if (fb?.user_id) owners.push({ userId: fb.user_id, role: "operations" });
    }
    const owner = owners[0] ?? null;
    const tags: string[] = [];
    for (const o of owners) {
      const sid = await slackIdFor(db, o.userId);
      if (sid) tags.push(`<@${sid}>`);
      else {
        const { data: op } = await db.from("profiles").select("legal_name, email").eq("user_id", o.userId).maybeSingle();
        tags.push(`*${op?.legal_name || op?.email || (o.role === "operations" ? "Operations owner" : "Account Manager")}*`);
      }
    }
    const mention: string | null = tags.length ? tags.join(" ") : null;
    const sub = await (await import("@/lib/user-contact.server")).loadUserContact(db, n.submittedBy);
    const when = new Date().toLocaleString("en-US", { timeZone: "America/Chicago", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
    const url = operationsNoticeUrl(n.path, n.offeringId);
    const submitter = n.submittedBy ? (sub.name || sub.email || "a signed-in user") : null;
    const msg = buildMessage({ title: n.title, place, submitter, mention, url, when, completed: n.completed ?? false, automatic: n.automatic ?? false, ...(n.heading ? { heading: n.heading } : {}) });
    const r = await slack("chat.postMessage", { channel: OPS_SLACK_CHANNEL, unfurl_links: false, ...msg });
    await createAlertTasks(db, { key, owners: owners.map((o) => o.userId), title: n.title, place, url, offeringId: n.offeringId ?? null, clientId, createdBy: n.submittedBy ?? null });
    await db.from("ops_slack_notifications").update({ status: r?.ok ? "sent" : "failed", error: r?.ok ? null : String(r?.error ?? "unknown"), slack_ts: r?.ts ?? null, tagged_user_id: owner?.userId ?? null, client_id: clientId }).eq("dedupe_key", key);
  } catch (e) {
    console.error("ops slack notify", e);
  }
}

const personFullName = (p: { legal_first_name?: string | null; legal_middle_name?: string | null; legal_last_name?: string | null } | null | undefined) =>
  [p?.legal_first_name, p?.legal_middle_name, p?.legal_last_name].map((v) => String(v ?? "").trim()).filter(Boolean).join(" ") || null;

export type VerificationAlertInput = {
  check: VerificationCheck;
  status?: string | null | undefined;
  ref: string;
  offeringId?: string | null;
  clientId?: string | null;
  path?: string | null;
  subjectName?: string | null;
  fallbackSubjectName?: string | null;
  subjectUserId?: string | null;
  subjectPersonId?: string | null;
  subjectProfileId?: string | null;
  subjectOnboardingId?: string | null;
  account?: boolean;
};

/** Resolve recorded person/entity name, fund/client context, and direct Ops link without exposing sensitive fields. */
export async function resolveVerificationAlertContext(db: any, input: VerificationAlertInput) {
  let subjectName = input.subjectName?.trim() || null;
  let offeringId = input.offeringId ?? null;
  let clientId = input.clientId ?? null;
  let userId = input.subjectUserId ?? null;
  let personId = input.subjectPersonId ?? null;
  let profileId = input.subjectProfileId ?? null;
  let onboardingId = input.subjectOnboardingId ?? null;
  let fallbackEmail: string | null = null;
  const preferEntity = input.check === "KYB" || (Boolean(profileId) && !personId && input.check !== "KYC");

  try {
    if (onboardingId && (!offeringId || !personId || !profileId || !userId)) {
      const { data: ob } = await db.from("investor_onboardings").select("id, offering_id, person_id, investment_profile_id, investor_user_id").eq("id", onboardingId).maybeSingle();
      if (ob) {
        offeringId = offeringId ?? ob.offering_id ?? null;
        personId = personId ?? ob.person_id ?? null;
        profileId = profileId ?? ob.investment_profile_id ?? null;
        userId = userId ?? ob.investor_user_id ?? null;
      }
    }
    if (!offeringId) {
      const lookupCol = profileId ? ["investment_profile_id", profileId] : personId ? ["person_id", personId] : userId ? ["investor_user_id", userId] : null;
      if (lookupCol) {
        const { data: ob } = await db.from("investor_onboardings").select("id, offering_id, person_id, investment_profile_id, investor_user_id").eq(lookupCol[0], lookupCol[1]).is("removed_at", null).order("updated_at", { ascending: false }).limit(1).maybeSingle();
        if (ob) {
          onboardingId = onboardingId ?? ob.id ?? null;
          offeringId = ob.offering_id ?? null;
          personId = personId ?? ob.person_id ?? null;
          profileId = profileId ?? ob.investment_profile_id ?? null;
          userId = userId ?? ob.investor_user_id ?? null;
        }
      }
    }
    if (!offeringId && !clientId && userId) {
      const { data: mgr } = await db.from("fund_managers").select("offering_id").eq("user_id", userId).limit(1).maybeSingle();
      if (mgr?.offering_id) offeringId = mgr.offering_id;
      else {
        const { data: cu } = await db.from("client_users").select("client_id").eq("user_id", userId).is("revoked_at", null).limit(1).maybeSingle();
        if (cu?.client_id) clientId = cu.client_id;
      }
    }
    if (!subjectName && preferEntity && profileId) {
      const { data: ev } = await db.from("entity_verifications").select("legal_name").eq("profile_id", profileId).maybeSingle();
      subjectName = ev?.legal_name?.trim() || null;
      if (!subjectName) {
        const { data: ip } = await db.from("investment_profiles").select("legal_name, display_label, owner_user_id").eq("id", profileId).maybeSingle();
        subjectName = ip?.legal_name?.trim() || ip?.display_label?.trim() || null;
        userId = userId ?? ip?.owner_user_id ?? null;
      }
    }
    if (!subjectName && personId) {
      const { data: p } = await db.from("persons").select("legal_first_name, legal_middle_name, legal_last_name, user_id, email").eq("id", personId).maybeSingle();
      subjectName = personFullName(p);
      userId = userId ?? p?.user_id ?? null;
      fallbackEmail = fallbackEmail ?? (p?.email?.trim() || null);
    }
    if (!subjectName && userId) {
      const { data: prof } = await db.from("profiles").select("legal_name, email").eq("user_id", userId).maybeSingle();
      subjectName = prof?.legal_name?.trim() || null;
      fallbackEmail = fallbackEmail ?? (prof?.email?.trim() || null);
      if (!subjectName) {
        const { data: p } = await db.from("persons").select("legal_first_name, legal_middle_name, legal_last_name, email").eq("user_id", userId).limit(1).maybeSingle();
        subjectName = personFullName(p);
        fallbackEmail = fallbackEmail ?? (p?.email?.trim() || null);
      }
    }
    if (!subjectName && profileId) {
      const { data: ip } = await db.from("investment_profiles").select("legal_name, display_label, owner_user_id").eq("id", profileId).maybeSingle();
      subjectName = ip?.legal_name?.trim() || ip?.display_label?.trim() || null;
      userId = userId ?? ip?.owner_user_id ?? null;
    }
    if (!subjectName) {
      subjectName = input.fallbackSubjectName?.trim() || null;
    }
    if (!subjectName && userId) {
      const { data: chk } = await db.from("account_identity_checks").select("review_details").eq("user_id", userId).order("updated_at", { ascending: false }).limit(1).maybeSingle();
      const idName = chk?.review_details?.idDocument?.fullName;
      if (typeof idName === "string" && idName.trim()) subjectName = idName.trim();
    }
    if (!subjectName && fallbackEmail) {
      subjectName = fallbackEmail;
    }
  } catch { /* A missing lookup must not prevent the existing review alert. */ }

  const explicitPath = input.path?.trim() && input.path.trim() !== "/ops/queue" ? input.path.trim() : null;
  const path =
    explicitPath ??
    (offeringId && onboardingId
      ? `/ops/fund/${encodeURIComponent(offeringId)}/investor/${encodeURIComponent(onboardingId)}`
      : userId
        ? `/ops/investors/${encodeURIComponent(userId)}?tab=${preferEntity ? "profiles" : "identity"}`
        : offeringId
          ? `/ops/fund/${encodeURIComponent(offeringId)}?tab=investors`
          : "/ops/queue");

  return { subjectName, offeringId, clientId, path };
}

/** Called only after an authoritative verification result is saved. No provider details leave. */
export async function notifyVerificationConfirmation(input: VerificationAlertInput): Promise<void> {
  if (!verificationNotice(input)) return;
  const db = await admin();
  const resolved = await resolveVerificationAlertContext(db, input);
  const notice = verificationNotice({ ...input, ...resolved });
  if (notice) await notifySubmission(notice);
}

/**
 * Posts to #compliance-regulatory when a person's KYC and AML are both fully
 * clear (approved with no hits). Best-effort, deduped per person; carries only
 * the person name, fund and a link - never ID numbers or screening details.
 */
export async function notifyComplianceClear(n: { personId: string; personName: string; offeringId?: string | null }): Promise<void> {
  try {
    const db = await admin();
    const key = `compliance_clear:${n.personId}`;
    const { error: dup } = await db.from("ops_slack_notifications").insert({ dedupe_key: key, kind: "compliance_clear", offering_id: n.offeringId ?? null, status: "pending" });
    if (dup) return; // already announced
    let place = "Harmonious";
    if (n.offeringId) {
      const { data: f } = await db.from("offerings").select("name").eq("id", n.offeringId).maybeSingle();
      place = f?.name ?? place;
    }
    const when = new Date().toLocaleString("en-US", { timeZone: "America/Chicago", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
    const url = operationsNoticeUrl("/ops/compliance");
    const text = `KYC/AML fully clear · ${n.personName}`;
    const r = await slack("chat.postMessage", {
      channel: COMPLIANCE_SLACK_CHANNEL,
      unfurl_links: false,
      text,
      blocks: [
        { type: "section", text: { type: "mrkdwn", text: `*KYC/AML fully clear · ${n.personName}*\n${place}` } },
        { type: "context", elements: [{ type: "mrkdwn", text: `Identity check and screening both approved · ${when}` }] },
        { type: "actions", elements: [{ type: "button", text: { type: "plain_text", text: "Open in Harmonious" }, url }] },
      ],
    });
    await db.from("ops_slack_notifications").update({ status: r?.ok ? "sent" : "failed", error: r?.ok ? null : String(r?.error ?? "unknown"), slack_ts: r?.ts ?? null }).eq("dedupe_key", key);
  } catch (e) {
    console.error("compliance slack notify", e);
  }
}

/**
 * Posts to #operations when Sales adds (or rewrites) a custom service, asking the reviewers to
 * decide whether it needs design or build, belongs in an existing product, or isn't tech related.
 * Best-effort and deduplicated per service version; carries only the name, writer and a link, never prices.
 */
export async function notifyCustomService(n: { serviceId: string; name: string; createdBy: string; version: string; reopened?: boolean; stage?: "ready" | "released" }): Promise<void> {
  try {
    const db = await admin();
    const key = `custom_service:${n.serviceId}:${n.version}`;
    const { error: dup } = await db.from("ops_slack_notifications").insert({ dedupe_key: key, kind: "custom_service", status: "pending" });
    if (dup) return;
    const sub = await (await import("@/lib/user-contact.server")).loadUserContact(db, n.createdBy);
    const when = new Date().toLocaleString("en-US", { timeZone: "America/Chicago", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
    const { appUrl } = await import("@/lib/app-origins");
    const url = appUrl("ops", `/sales/custom-services?service=${encodeURIComponent(n.serviceId)}`);
    const head = n.stage === "ready" ? "Custom service built, ready to release to quotes" : n.stage === "released" ? "Custom service released to quotes" : n.reopened ? "Custom service changed, review again" : "New custom service from Sales";
    const ask = n.stage === "ready" ? "CEO or CRO: set the standard price and release it" : n.stage === "released" ? "Sales can now add it to client quotes at the standard price" : "Decide: needs design or build, add to a product, or not tech related";
    const r = await slack("chat.postMessage", {
      channel: OPS_SLACK_CHANNEL,
      unfurl_links: false,
      text: `${head} · ${n.name}`,
      blocks: [
        { type: "section", text: { type: "mrkdwn", text: `*${head}*\n${n.name}` } },
        { type: "context", elements: [{ type: "mrkdwn", text: `Written by ${sub.name || sub.email || "Sales"} · ${when} · ${ask}` }] },
        { type: "actions", elements: [{ type: "button", text: { type: "plain_text", text: n.stage === "released" ? "Open in Harmonious" : "Review in Harmonious" }, url }] },
      ],
    });
    await db.from("ops_slack_notifications").update({ status: r?.ok ? "sent" : "failed", error: r?.ok ? null : String(r?.error ?? "unknown"), slack_ts: r?.ts ?? null }).eq("dedupe_key", key);
  } catch (e) {
    console.error("custom service slack notify", e);
  }
}

/** Tech workspace notice (new report or a caught error spike). Title and context only, never what was typed beyond the title. */
export async function notifyTech(n: { key: string; head: string; title: string; context: string; path: string }): Promise<void> {
  try {
    const db = await admin();
    const { error: dup } = await db.from("ops_slack_notifications").insert({ dedupe_key: `tech:${n.key}`, kind: "tech", status: "pending" });
    if (dup) return;
    const { appUrl } = await import("@/lib/app-origins");
    const r = await slack("chat.postMessage", {
      channel: TECH_SLACK_CHANNEL, unfurl_links: false, text: `${n.head} · ${n.title}`,
      blocks: [
        { type: "section", text: { type: "mrkdwn", text: `*${n.head}*\n${n.title}` } },
        { type: "context", elements: [{ type: "mrkdwn", text: n.context }] },
        { type: "actions", elements: [{ type: "button", text: { type: "plain_text", text: "Open Tech" }, url: appUrl("ops", n.path) }] },
      ],
    });
    await db.from("ops_slack_notifications").update({ status: r?.ok ? "sent" : "failed", error: r?.ok ? null : String(r?.error ?? "unknown"), slack_ts: r?.ts ?? null }).eq("dedupe_key", `tech:${n.key}`);
  } catch (e) {
    console.error("tech slack notify", e);
  }
}
