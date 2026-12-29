/**
 * Fund manager's investor progress board, item reminders, "Ask Harmonious", and the scheduled
 * check that tells managers about stalls and items that became theirs. Reads saved progress
 * summaries only; every write is an email log, a notification or a request. It never changes an
 * investor's status, approves anything or moves money.
 */
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { itemGuidance, itemTitle } from "@/lib/investor-item-guidance";
import {
  attentionEvents, autoReminderDecision, investorNextItem, boardCounts, boardRow, buildBoard, fundSummary, itemReminderDecision, parseAttentionSettings, summaryBucket,
  type AttentionSettings, type BoardInput,
} from "@/lib/manager-board-model";
import type { ChecklistItem } from "@/lib/onboarding-checklist";

const db = () => supabaseAdmin as any;
const SETTING = "manager_attention_settings";
const REMINDER_KIND = "item_reminder";
const fail = (m: string): never => { throw new Error(m); };

type Loaded = { inputs: BoardInput[]; lastActivity: Record<string, string | null>; investorUser: Record<string, string | null>; email: Record<string, string>; autoCount: Record<string, number> };

/** Everything the board needs for one fund, in a handful of reads. No authorization here: callers check first. */
export async function loadBoardInputs(fundId: string, onlyIds?: string[]): Promise<Loaded> {
  let q = db().from("investor_onboardings")
    .select("id, stage, last_activity_at, closed_at, removed_at, merged_into_onboarding_id, is_test_investor, investor_user_id, investment_profile_id, persons(email, legal_first_name, legal_last_name, preferred_name)")
    .eq("offering_id", fundId).is("removed_at", null).is("merged_into_onboarding_id", null).order("id").limit(2000);
  if (onlyIds) q = q.in("id", onlyIds);
  const { data, error } = await q;
  if (error) fail("This fund's investors couldn't be loaded. Try again.");
  const rows = (data ?? []) as any[];
  const ids = rows.map((r) => String(r.id));
  const profileIds = [...new Set(rows.map((r) => r.investment_profile_id).filter(Boolean))] as string[];
  const profiles = new Map<string, any>();
  const summaries = new Map<string, any>();
  const since: Record<string, Record<string, string>> = {};
  const reminded: Record<string, Record<string, string>> = {};
  const autoCount: Record<string, number> = {};
  for (let i = 0; i < profileIds.length; i += 200) {
    const { data: p } = await db().from("investment_profiles").select("id, legal_name, display_label").in("id", profileIds.slice(i, i + 200));
    for (const v of (p ?? []) as any[]) profiles.set(String(v.id), v);
  }
  for (let i = 0; i < ids.length; i += 200) {
    const chunk = ids.slice(i, i + 200);
    const [{ data: sums }, { data: tasks }, { data: sends }] = await Promise.all([
      db().from("onboarding_readiness_summaries").select("onboarding_id, close_ready, terminal, checklist").in("onboarding_id", chunk),
      db().from("investment_readiness_tasks").select("onboarding_id, requirement_key, became_actionable_at, created_at").in("onboarding_id", chunk).is("resolved_at", null).limit(4000),
      db().from("investor_email_sends").select("onboarding_id, source, sent_at, outcome").in("onboarding_id", chunk).eq("kind", REMINDER_KIND).order("sent_at", { ascending: false }).limit(4000),
    ]);
    for (const s of (sums ?? []) as any[]) summaries.set(String(s.onboarding_id), s);
    for (const t of (tasks ?? []) as any[]) {
      const at = t.became_actionable_at ?? t.created_at; if (!at) continue;
      const m = (since[String(t.onboarding_id)] ??= {});
      const k = String(t.requirement_key);
      if (!m[k] || String(at) < m[k]!) m[k] = String(at);
    }
    for (const s of (sends ?? []) as any[]) {
      if (s.outcome === "failed" || !s.sent_at) continue;
      const [origin, key] = String(s.source ?? "").split(":");
      if (!key) continue;
      const id = String(s.onboarding_id);
      const m = (reminded[id] ??= {});
      if (!m[key]) m[key] = String(s.sent_at);
      if (origin === "automatic") autoCount[`${id}:${key}`] = (autoCount[`${id}:${key}`] ?? 0) + 1;
    }
  }
  const lastActivity: Record<string, string | null> = {};
  const investorUser: Record<string, string | null> = {};
  const email: Record<string, string> = {};
  const inputs: BoardInput[] = rows.map((r) => {
    const id = String(r.id);
    const p = r.persons ?? null;
    const prof = r.investment_profile_id ? profiles.get(String(r.investment_profile_id)) : null;
    const s = summaries.get(id);
    const personName = String(p?.preferred_name ?? "").trim() || [p?.legal_first_name, p?.legal_last_name].filter(Boolean).join(" ");
    lastActivity[id] = r.last_activity_at ?? null;
    investorUser[id] = r.investor_user_id ?? null;
    email[id] = String(p?.email ?? "").trim().toLowerCase();
    return {
      onboardingId: id, name: String(prof?.legal_name ?? "").trim() || String(prof?.display_label ?? "").trim() || personName || "Unnamed investor",
      hasEmail: Boolean(email[id]), hasAccount: Boolean(r.investor_user_id), stage: r.stage ?? null, lastActivityAt: r.last_activity_at ?? null,
      closeReady: Boolean(s?.close_ready), terminal: s?.terminal ?? null, testInvestor: Boolean(r.is_test_investor), removed: false, merged: false, closed: Boolean(r.closed_at),
      checklist: Array.isArray(s?.checklist) ? (s.checklist as ChecklistItem[]) : null, waitingSince: since[id] ?? {}, lastReminderAt: reminded[id] ?? {},
    };
  });
  return { inputs, lastActivity, investorUser, email, autoCount };
}

export async function getAttentionSettings(fundId: string): Promise<AttentionSettings> {
  const [{ data }, { data: fund }] = await Promise.all([
    db().from("offering_audit_events").select("changes").eq("offering_id", fundId).eq("event_type", SETTING).order("created_at", { ascending: false }).limit(1),
    db().from("offerings").select("created_at").eq("id", fundId).maybeSingle(),
  ]);
  return parseAttentionSettings(data?.[0]?.changes?.[0]?.to ?? null, fund?.created_at ?? null);
}

async function deskActor(userId: string, fundId: string) {
  const { investorDeskActor } = await import("@/lib/investor-onboarding.server");
  return investorDeskActor(userId, fundId);
}

export async function managerBoard(userId: string, fundId: string) {
  const actor = await deskActor(userId, fundId);
  const [loaded, settings] = await Promise.all([loadBoardInputs(fundId), getAttentionSettings(fundId)]);
  const rows = buildBoard(loaded.inputs, Date.now());
  return { rows, counts: boardCounts(rows), settings, canChangeSettings: !actor.viaTeam };
}

export async function saveAttentionSettings(userId: string, fundId: string, next: AttentionSettings) {
  const actor = await deskActor(userId, fundId);
  if (actor.viaTeam) fail("Only this fund's manager or Harmonious can change these settings.");
  const previous = await getAttentionSettings(fundId);
  const { error } = await db().from("offering_audit_events").insert({ offering_id: fundId, actor_id: userId, event_type: SETTING, summary: "Fund manager alerts and investor reminders updated", changes: [{ field: SETTING, from: previous, to: next }] });
  if (error) fail("These settings couldn't be saved. Try again.");
  return next;
}

export type ReminderResult = { outcome: "sent" | "skipped" | "failed"; reason?: string; invitation?: boolean };

/**
 * One reminder about one open item. Eligibility is decided here from current records, never from
 * what the screen sent. An investor with no account gets their personal invitation through the
 * existing checked sender; an investor with an account gets a short email naming the item.
 */
export async function sendItemReminder(userId: string | null, fundId: string, onboardingId: string, itemKey: string, origin: "manager" | "automatic"): Promise<ReminderResult> {
  if (userId) await deskActor(userId, fundId);
  else if (origin !== "automatic") fail("Not allowed.");
  const loaded = await loadBoardInputs(fundId, [onboardingId]);
  const input = loaded.inputs[0];
  if (!input) return { outcome: "skipped", reason: "Not an investor in this fund." };
  const row = boardRow(input, Date.now());
  const item = row?.open.find((o) => o.key === itemKey) ?? null;
  if (!row || !item) return { outcome: "skipped", reason: "This item is already finished." };
  const guide = itemGuidance(itemKey);
  const d = itemReminderDecision({ waitingOn: item.waitingOn, hasEmail: input.hasEmail, lastReminderAt: item.lastReminderAt, investorAsk: guide.investorAsk }, Date.now());
  if (!d.send) return { outcome: "skipped", reason: d.reason };
  const recipient = loaded.email[onboardingId]!;
  const { data: fund } = await db().from("offerings").select("name").eq("id", fundId).maybeSingle();
  const fundName = String(fund?.name ?? "your fund");
  const subject = `Reminder: ${itemTitle(itemKey).toLowerCase()} for ${fundName}`;
  const { logInvestorEmail } = await import("@/lib/investor-emails.server");
  const log = (outcome: "sent" | "failed", note: string | null, messageId: string | null) =>
    logInvestorEmail({ onboardingId, offeringId: fundId, kind: REMINDER_KIND, subject, recipient, messageId, sentBy: userId, outcome, note, source: `${origin}:${itemKey}` });

  if (!input.hasAccount) {
    // No sign-in yet: only the personal invitation can help, and only a person may send it.
    if (!userId) return { outcome: "skipped", reason: "No account yet." };
    try {
      const io = await import("@/lib/investor-onboarding.server");
      const { data: ob } = await db().from("investor_onboardings").select("invitation_id").eq("id", onboardingId).maybeSingle();
      if (!ob?.invitation_id) await io.createPersonalLink(userId, onboardingId);
      const s = await io.sendPersonalLink(userId, onboardingId);
      if (!s.emailSent) return { outcome: "failed", reason: "The invitation could not be sent. Try again later." };
      await log("sent", null, null);
      return { outcome: "sent", invitation: true };
    } catch (e) {
      console.error("[item-reminder] invitation failed", e instanceof Error ? e.message : e);
      return { outcome: "failed", reason: "The invitation could not be sent. Open this investor to check their invitation." };
    }
  }
  const { appUrl } = await import("@/lib/app-origins");
  const link = appUrl("client", `/investment/${onboardingId}`, process.env as any);
  const { sendTemplateEmail } = await import("@/lib/email-templates/send-email");
  const period = Math.floor(Date.now() / (7 * 86_400_000));
  try {
    const sent: any = await sendTemplateEmail("investor-message", recipient, {
      idempotencyKey: `item-reminder-${onboardingId}-${itemKey}-${period}`,
      templateData: { investorName: input.name, offeringName: fundName, subject, body: `${guide.investorAsk}\n\nOpen your investment: ${link}\n\nYour earlier answers and documents are saved.` },
    });
    if (sent?.sent === false) { await log("failed", String(sent?.reason ?? "not sent"), null); return { outcome: "failed", reason: "This investor's email address is not accepting messages. Check the address on their record." }; }
    await log("sent", null, sent?.messageId ?? null);
    return { outcome: "sent" };
  } catch (e) {
    console.error("[item-reminder] send failed", e instanceof Error ? e.message : e);
    await log("failed", "send failed", null);
    return { outcome: "failed", reason: "The reminder could not be sent. Try again later." };
  }
}

/** A question about one investor's item, filed as a normal fund request so it has an owner and a history. */
export async function askHarmoniousAboutItem(userId: string, fundId: string, onboardingId: string, itemKey: string, note: string) {
  await deskActor(userId, fundId);
  const loaded = await loadBoardInputs(fundId, [onboardingId]);
  const input = loaded.inputs[0];
  if (!input) fail("That investor is not in this fund.");
  const title = itemTitle(itemKey);
  const { data: open } = await db().from("fund_service_requests").select("id, status, details").eq("fund_id", fundId).eq("related_workflow_type", "investor_onboarding_item").eq("related_workflow_id", onboardingId).not("status", "in", "(COMPLETED,CANCELLED)").limit(20);
  const existing = ((open ?? []) as any[]).find((r) => r.details?.item_key === itemKey);
  if (existing) return { id: String(existing.id), existing: true };
  const { createRequest } = await import("@/lib/fund-requests.server");
  const made: any = await createRequest(userId, {
    fundId, type: "OTHER", priority: "normal", confirmDuplicate: true,
    details: { subject: `${input!.name}: ${title}`, description: note.trim() || `Question about ${title} for ${input!.name}.`, item_key: itemKey, onboarding_id: onboardingId },
  });
  if (!made?.id) fail("The request couldn't be created. Try again.");
  await db().from("fund_service_requests").update({ related_workflow_type: "investor_onboarding_item", related_workflow_id: onboardingId }).eq("id", made.id);
  return { id: String(made.id), existing: false };
}

/* ---------------- Scheduled check ---------------- */

const FUNDS_PER_RUN = 6;
const SCAN_EVERY_MS = 60 * 60_000;
const AUTO_REMINDERS_PER_FUND = 10;
const STUCK_NOTICES_PER_FUND = 3;

async function notify(userId: string, clientId: string | null, e: { kind: string; title: string; body: string; path: string; dedupeKey: string }, alreadySeen = false): Promise<boolean> {
  const { error } = await db().from("client_notifications").insert({ user_id: userId, client_id: clientId, kind: e.kind, title: e.title.slice(0, 200), body: e.body.slice(0, 400), path: e.path, dedupe_key: e.dedupeKey, ...(alreadySeen ? { read_at: new Date().toISOString() } : {}) });
  return !error;
}

/**
 * Checks a few funds per run (each at most once an hour): new "needs you" and "stalled" notices for
 * the fund's managers, one summary per period, automatic investor reminders where the manager
 * turned them on, and a flag to Harmonious for items it has held too long. Each notice fires once.
 */
export async function runManagerAttention(now = new Date()) {
  const { data: mgrs } = await db().from("fund_managers").select("offering_id, user_id").limit(5000);
  const byFund = new Map<string, Set<string>>();
  for (const m of (mgrs ?? []) as any[]) { const s = byFund.get(m.offering_id) ?? new Set<string>(); s.add(m.user_id); byFund.set(m.offering_id, s); }
  const fundIds = [...byFund.keys()];
  if (!fundIds.length) return { funds: 0 };
  const { data: scans } = await db().from("manager_attention_scans").select("offering_id, ran_at").in("offering_id", fundIds);
  const ranAt = new Map(((scans ?? []) as any[]).map((s) => [String(s.offering_id), new Date(s.ran_at).getTime()]));
  const due = fundIds.filter((id) => now.getTime() - (ranAt.get(id) ?? 0) >= SCAN_EVERY_MS).sort((a, b) => (ranAt.get(a) ?? 0) - (ranAt.get(b) ?? 0)).slice(0, FUNDS_PER_RUN);
  const out = { funds: due.length, notices: 0, emails: 0, summaries: 0, reminders: 0, stuck: 0 };
  const { sendTemplateEmail } = await import("@/lib/email-templates/send-email");
  const { appUrl } = await import("@/lib/app-origins");
  for (const fundId of due) {
    // A fund's first check only records what is already open: no emails and nothing shown as new.
    const first = !ranAt.has(fundId);
    try {
      await db().from("manager_attention_scans").upsert({ offering_id: fundId, ran_at: now.toISOString() }, { onConflict: "offering_id" });
      const [loaded, settings, { data: fund }] = await Promise.all([loadBoardInputs(fundId), getAttentionSettings(fundId), db().from("offerings").select("name, client_id").eq("id", fundId).maybeSingle()]);
      const rows = buildBoard(loaded.inputs, now.getTime());
      const fundName = String(fund?.name ?? "your fund");
      const boardPath = `/manager/fund/${fundId}/investors`;
      const userIds = [...(byFund.get(fundId) ?? [])];
      const [{ data: profiles }, { data: prefs }] = await Promise.all([
        db().from("profiles").select("user_id, legal_name, email").in("user_id", userIds),
        db().from("notification_preferences").select("user_id, alerts_enabled").in("user_id", userIds),
      ]);
      const optedOut = new Set(((prefs ?? []) as any[]).filter((p) => p.alerts_enabled === false).map((p) => String(p.user_id)));
      const people = ((profiles ?? []) as any[]).filter((p) => p.email);
      const events = attentionEvents(rows, loaded.lastActivity);
      const hour = now.toISOString().slice(0, 13);
      for (const person of people) {
        const uid = String(person.user_id);
        const fresh: typeof events = [];
        for (const e of events) {
          // A manager is never told to act on their own investment.
          if (loaded.investorUser[e.onboardingId] === uid) continue;
          const path = `/manager/fund/${fundId}/investor/${e.onboardingId}`;
          if (await notify(uid, fund?.client_id ?? null, { ...e, body: `${fundName}. ${e.body}`, path }, first)) { fresh.push(e); out.notices += 1; }
        }
        const wanted = fresh.filter((e) => (e.kind === "manager_needs_you" ? settings.needsYou : settings.stalled));
        if (wanted.length && !first && !optedOut.has(uid)) {
          const needs = wanted.filter((e) => e.kind === "manager_needs_you").length;
          const stalls = wanted.length - needs;
          const headline = wanted.length === 1 ? `${wanted[0]!.title} · ${fundName}` : `${[needs ? `${needs} item${needs === 1 ? "" : "s"} need you` : "", stalls ? `${stalls} investor${stalls === 1 ? "" : "s"} stalled` : ""].filter(Boolean).join(", ")} · ${fundName}`;
          await sendTemplateEmail("manager-alert", person.email, {
            idempotencyKey: `attention-${fundId}-${uid}-${hour}`,
            templateData: { managerName: person.legal_name ?? "there", headline, intro: "Open the fund's investor list to see each item, how to finish it and a reminder button.", offeringName: fundName, details: wanted.slice(0, 12).map((e) => ({ label: e.kind === "manager_needs_you" ? "Needs you" : "Stalled", value: e.title })), portalUrl: appUrl("client", wanted.length === 1 ? `/manager/fund/${fundId}/investor/${wanted[0]!.onboardingId}` : boardPath, process.env as any) },
          }).then(() => { out.emails += 1; }, (err: unknown) => console.error("[manager-attention] alert email failed", err instanceof Error ? err.message : err));
        }
        const bucket = summaryBucket(settings.summary, now);
        if (bucket && !optedOut.has(uid) && rows.length) {
          const s = fundSummary(rows);
          const made = await notify(uid, fund?.client_id ?? null, { kind: "manager_summary", title: `${settings.summary === "daily" ? "Daily" : "Weekly"} investor summary · ${fundName}`, body: `${s.counts.needs_you} need you, ${s.counts.stalled} stalled, ${s.counts.waiting_harmonious} with Harmonious, ${s.counts.ready} ready to close.`, path: boardPath, dedupeKey: `summary:${fundId}:${bucket}` });
          if (made) {
            const list = (label: string, names: string[]) => names.slice(0, 8).map((n) => ({ label, value: n }));
            await sendTemplateEmail("manager-alert", person.email, {
              idempotencyKey: `attention-summary-${fundId}-${uid}-${bucket}`,
              templateData: { managerName: person.legal_name ?? "there", headline: `Investor summary · ${fundName}`, intro: `${s.counts.needs_you} need you, ${s.counts.waiting_investor} waiting on the investor, ${s.counts.stalled} stalled, ${s.counts.waiting_harmonious} with Harmonious, ${s.counts.ready} ready to close.`, offeringName: fundName, details: [...list("Needs you", s.needsYou), ...list("Stalled", s.newlyStalled), ...list("With Harmonious", s.waitingHarmonious)], portalUrl: appUrl("client", boardPath, process.env as any) },
            }).then(() => { out.summaries += 1; }, (err: unknown) => console.error("[manager-attention] summary email failed", err instanceof Error ? err.message : err));
          }
        }
      }
      if (settings.investorReminders !== "off" && !first) {
        let sent = 0;
        for (const r of rows) {
          if (sent >= AUTO_REMINDERS_PER_FUND) break;
          const item = investorNextItem(r); if (!item) continue;
          const key = item.key;
          const d = autoReminderDecision({ choice: settings.investorReminders, row: r, sentCount: loaded.autoCount[`${r.onboardingId}:${key}`] ?? 0, lastReminderAt: item.lastReminderAt }, now.getTime());
          if (!d.send) continue;
          const res = await sendItemReminder(null, fundId, r.onboardingId, key, "automatic");
          if (res.outcome === "sent") { sent += 1; out.reminders += 1; }
        }
      }
      let stuck = 0;
      for (const r of rows) for (const o of r.open) {
        if (first || !o.stuckWithHarmonious || stuck >= STUCK_NOTICES_PER_FUND) continue;
        stuck += 1; out.stuck += 1;
        await (await import("@/lib/ops-slack-notify.server")).notifySubmission({ kind: "manager_wait_stuck", title: `Waiting on Harmonious more than 5 business days | ${o.title} | ${fundName}`, offeringId: fundId, ref: `${r.onboardingId}:${o.key}`, once: true, path: `/ops/fund/${fundId}/investor/${r.onboardingId}` });
      }
    } catch (e) {
      console.error("[manager-attention] fund check failed", fundId, e instanceof Error ? e.message : e);
    }
  }
  return out;
}

