/**
 * Fund-level requests asking investors to confirm their information before a distribution.
 * Asking only: no distribution has to exist, and nothing here verifies, approves, holds or
 * pays anything. Harmonious and that fund's exact managers send; investors confirm their own.
 */
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { infoStateForBatch, roleForOffering } from "@/lib/distributions.server";
import { investingPartyName } from "@/lib/distribution-alignment";
import {
  addressLine, askProblem, confirmationEligible, confirmationHoldsPayment, copyChoices, copySummaryLines, overrideReasonProblem, confirmationState, confirmationStateLabel, confirmationSummary, detailLine, includedInAskAll, resolveCopyRecipients,
  type ConfirmationRecord,
} from "@/lib/investor-info-confirmation";
import { outcomeLabel } from "@/lib/distribution-info-request";

const db = () => supabaseAdmin as any;
const TABLE = "investor_information_confirmations";
/** Most emails one click sends; the rest stay listed for the next click. */
const SEND_LIMIT = 100;

const personName = (p: any) => (p ? p.preferred_name || [p.legal_first_name, p.legal_last_name].filter(Boolean).join(" ") : "") || "";

async function fundInvestors(offeringId: string, onboardingIds?: string[]) {
  let q = db().from("investor_onboardings")
    .select("id, offering_id, person_id, investor_user_id, investment_profile_id, position_id, funded_amount_cents, accepted_at, closed_at, is_test_investor, removed_at, merged_into_onboarding_id, investment_profiles(legal_name, profile_type)")
    .eq("offering_id", offeringId).is("removed_at", null).order("id");
  if (onboardingIds) q = q.in("id", onboardingIds);
  const { data, error } = await q;
  if (error) throw new Error("The fund's investors could not be loaded. Try again.");
  const rows = ((data ?? []) as any[]).filter((o) => confirmationEligible({
    removedAt: o.removed_at ?? null, mergedInto: o.merged_into_onboarding_id ?? null, isTest: o.is_test_investor === true,
    fundedCents: Number(o.funded_amount_cents ?? 0), acceptedAt: o.accepted_at ?? null, closedAt: o.closed_at ?? null,
  }));
  const personIds = [...new Set(rows.map((o) => o.person_id).filter(Boolean).map(String))];
  const { data: persons } = personIds.length
    ? await db().from("persons").select("id, preferred_name, legal_first_name, legal_last_name, email, phone, address_line1, address_line2, city, region, postal_code, country").in("id", personIds)
    : { data: [] as any[] };
  const byPerson = new Map(((persons ?? []) as any[]).map((p) => [String(p.id), p]));
  return rows.map((o) => {
    const person = o.person_id ? byPerson.get(String(o.person_id)) ?? null : null;
    const party = investingPartyName({ profileType: o.investment_profiles?.profile_type, legalName: o.investment_profiles?.legal_name, personName: personName(person), email: person?.email });
    return { onboarding: o, person, name: party.name, contact: party.contact };
  });
}

type FundInvestor = Awaited<ReturnType<typeof fundInvestors>>[number];

/** People on this exact fund's team who may be sent the summary copy. */
async function fundCopyChoices(offeringId: string) {
  const { data } = await db().from("fund_team_members").select("email, full_name, removed_at").eq("offering_id", offeringId).is("removed_at", null);
  return copyChoices((data ?? []) as any[]);
}

/** What each investor is still missing, using the same investor-safe list distributions use. */
async function missingFor(offeringId: string, investors: FundInvestor[]) {
  const lines = investors.map(({ onboarding: o }) => ({
    id: o.id, offering_id: offeringId, investor_user_id: o.investor_user_id ?? null, investment_profile_id: o.investment_profile_id ?? null,
    position_id: o.position_id ?? null, confirmation_person_id: o.person_id ?? null, cash_cents: 1, net_cents: 1,
    payment_instruction_id: null, destination_verified: false, investor_confirmation_required: false, investor_confirmed_at: null,
  }));
  const states = await infoStateForBatch({ offering_id: offeringId, distribution_kind: "cash", status: "draft" }, lines);
  return new Map(states.map((s) => [String(s.line.id), s.items]));
}

async function latestRecords(onboardingIds: string[]) {
  const latest = new Map<string, any>();
  if (!onboardingIds.length) return latest;
  const { data } = await db().from(TABLE).select("*").in("onboarding_id", onboardingIds).order("requested_at", { ascending: false });
  for (const r of (data ?? []) as any[]) if (!latest.has(String(r.onboarding_id))) latest.set(String(r.onboarding_id), r);
  return latest;
}

const record = (r: any): ConfirmationRecord | null => r ? { requestedAt: String(r.requested_at), lastEmailedAt: r.last_emailed_at ?? null, emailOutcome: r.email_outcome ?? null, confirmedAt: r.confirmed_at ?? null, holdOverriddenAt: r.hold_overridden_at ?? null } : null;

async function teamRole(userId: string, offeringId: string) {
  const { actor, role } = await roleForOffering(userId, offeringId);
  if (role === "investor") throw new Error("Forbidden: only Harmonious or this fund's manager can ask investors to confirm their information.");
  return { actor, role };
}

/** Fund team and Harmonious: every investor, whether they were asked, and what is still missing. */
export async function infoConfirmationStatus(userId: string, offeringId: string) {
  const { role } = await teamRole(userId, offeringId);
  const investors = await fundInvestors(offeringId);
  const ids = investors.map((i) => String(i.onboarding.id));
  const [missing, latest, copies] = await Promise.all([missingFor(offeringId, investors), latestRecords(ids), fundCopyChoices(offeringId)]);
  const now = new Date();
  const rows = investors.map((i) => {
    const id = String(i.onboarding.id);
    const r = record(latest.get(id));
    const state = confirmationState(r);
    return {
      onboardingId: id,
      name: i.name,
      contact: i.contact,
      state,
      stateLabel: confirmationStateLabel(state),
      items: (missing.get(id) ?? []).map((m) => m.short),
      askedAt: r?.lastEmailedAt ?? r?.requestedAt ?? null,
      confirmedAt: r?.confirmedAt ?? null,
      emailOutcome: state === "asked" ? r?.emailOutcome ?? null : null,
      emailLabel: state === "asked" ? outcomeLabel(r?.emailOutcome) : null,
      problem: askProblem(r, now),
      inAskAll: includedInAskAll(r, now),
      held: confirmationHoldsPayment(r),
      holdReleased: state === "asked" && Boolean(r?.holdOverriddenAt),
      holdReleaseReason: state === "asked" ? (latest.get(id)?.hold_override_reason as string | null) ?? null : null,
    };
  }).sort((a, b) => a.name.localeCompare(b.name));
  const counts = { total: rows.length, confirmed: rows.filter((r) => r.state === "confirmed").length, asked: rows.filter((r) => r.state === "asked").length };
  return { rows, counts, summary: confirmationSummary(counts), askAllCount: rows.filter((r) => r.inAskAll).length, canReleaseHold: role === "harmonious" || role === "manager", copyChoices: copies };
}

/** Harmonious or the fund's own manager: let one investor's payment go ahead without their confirmation, with a reason. Never on your own investment. */
export async function releaseConfirmationHold(userId: string, offeringId: string, onboardingId: string, reason: string) {
  const { actor, role } = await teamRole(userId, offeringId);
  const problem = overrideReasonProblem(reason);
  if (problem) throw new Error(problem);
  const { data: held } = await db().from("investor_onboardings").select("investor_user_id").eq("id", onboardingId).eq("offering_id", offeringId).maybeSingle();
  const { ownInvestmentError } = await import("@/lib/distributions-model");
  const own = ownInvestmentError(actor.userId, held?.investor_user_id ?? null);
  if (own) throw new Error(`Forbidden: ${own}`);
  await (await import("@/lib/distributions.server")).recordDistributionEvent({
    offeringId, event: "information_confirmation_hold_released", reason: reason.trim(), detail: { onboardingId }, actorUserId: actor.userId, actorRole: role,
  }).catch(() => null);
  const { data, error } = await db().from(TABLE)
    .update({ hold_overridden_at: new Date().toISOString(), hold_overridden_by: actor.userId, hold_override_reason: reason.trim() })
    .eq("offering_id", offeringId).eq("onboarding_id", onboardingId).is("confirmed_at", null).is("hold_overridden_at", null).select("id").maybeSingle();
  if (error || !data) throw new Error("There is no open payment hold to release for this investor.");
  return { released: true };
}

async function sendOne(i: FundInvestor, items: Array<{ key: string; label: string }>, open: any, fundName: string) {
  const o = i.onboarding;
  let email: string | null = String(i.person?.email ?? "").trim().toLowerCase() || null;
  if (o.investor_user_id) {
    const { data: u } = await db().auth.admin.getUserById(String(o.investor_user_id));
    email = u?.user?.email ?? email;
  }
  let outcome: "sent" | "not_sent" | "opted_out" | "no_email" = "no_email";
  if (email) {
    const firstTime = !o.investor_user_id;
    try {
      const { ONBOARD_ORIGIN } = await import("@/lib/onboard-portal-model");
      const { sendTemplateEmail } = await import("@/lib/email-templates/send-email");
      const result: any = await sendTemplateEmail("investor-information-confirmation", email, {
        managed: true,
        inboxForAnyUser: true,
        idempotencyKey: `info-confirmation:${open.id}:${new Date().toISOString().slice(0, 10)}`,
        templateData: {
          recipientName: personName(i.person) || i.name || "there",
          fundName,
          items: items.map((m) => m.label),
          ctaUrl: firstTime ? `${ONBOARD_ORIGIN}/onboard/i/${o.id}` : "https://app.harmonious.co/investor-distributions",
          firstTime,
        },
      });
      outcome = result && result.sent === false ? (result.reason === "recipient_suppressed" ? "opted_out" : "not_sent") : "sent";
    } catch (error) {
      console.error("[info-confirmation] send failed", open.id, error);
      outcome = "not_sent";
    }
  }
  await db().from(TABLE).update({
    email_outcome: outcome,
    email_count: Number(open.email_count ?? 0) + (outcome === "sent" ? 1 : 0),
    ...(outcome === "sent" ? { last_emailed_at: new Date().toISOString() } : {}),
  }).eq("id", open.id).is("confirmed_at", null);
  return outcome;
}

/**
 * Ask investors to confirm. With no list it asks every investor who has not confirmed in
 * the last 30 days; with a list it asks exactly those investors. One email a day each.
 */
export async function requestInfoConfirmations(userId: string, offeringId: string, onboardingIds: string[] | null, copyTo?: string[] | null) {
  const { actor, role } = await teamRole(userId, offeringId);
  const copy = resolveCopyRecipients(copyTo, copyTo?.length ? await fundCopyChoices(offeringId) : []);
  if (copy.problem) throw new Error(copy.problem);
  const investors = await fundInvestors(offeringId, onboardingIds ?? undefined);
  if (onboardingIds && investors.length !== new Set(onboardingIds).size) throw new Error("One of those investors is not a current investor in this fund.");
  const ids = investors.map((i) => String(i.onboarding.id));
  const [missing, latest] = await Promise.all([missingFor(offeringId, investors), latestRecords(ids)]);
  const now = new Date();
  const due = investors.filter((i) => {
    const r = record(latest.get(String(i.onboarding.id)));
    return onboardingIds ? !askProblem(r, now) : includedInAskAll(r, now);
  });
  if (onboardingIds && onboardingIds.length === 1 && due.length === 0) {
    throw new Error(askProblem(record(latest.get(ids[0] ?? "")), now) ?? "This investor cannot be emailed right now.");
  }
  const batch = due.slice(0, SEND_LIMIT);
  const { data: fund } = await db().from("offerings").select("name").eq("id", offeringId).maybeSingle();
  const fundName = String(fund?.name ?? "your fund");
  const outcomes: string[] = [];
  for (let n = 0; n < batch.length; n += 5) {
    outcomes.push(...await Promise.all(batch.slice(n, n + 5).map(async (i) => {
      const id = String(i.onboarding.id);
      const items = missing.get(id) ?? [];
      let open = latest.get(id);
      if (!open || open.confirmed_at) {
        const inserted = await db().from(TABLE).insert({
          offering_id: offeringId, onboarding_id: id, requested_by: actor.userId, requested_role: role, requested_items: items.map((m) => m.key),
        }).select("*").maybeSingle();
        open = inserted.data ?? (await db().from(TABLE).select("*").eq("onboarding_id", id).is("confirmed_at", null).maybeSingle()).data;
        if (!open) return "not_sent";
      }
      return sendOne(i, items, open, fundName);
    })));
  }
  let copied = 0;
  if (batch.length && copy.recipients.length) {
    const lines = copySummaryLines(batch.map((i, n) => ({ name: i.name, outcome: outcomes[n] ?? "not_sent", items: (missing.get(String(i.onboarding.id)) ?? []).map((m) => m.short) })));
    const { sendTemplateEmail } = await import("@/lib/email-templates/send-email");
    const stamp = new Date().toISOString().slice(0, 16);
    for (const [n, to] of copy.recipients.entries()) {
      try {
        const result: any = await sendTemplateEmail("investor-information-confirmation-summary", to.email, {
          managed: true,
          idempotencyKey: `info-confirmation-summary:${offeringId}:${stamp}:${n}`,
          templateData: { recipientName: to.name, fundName, asked: batch.length, sent: outcomes.filter((o) => o === "sent").length, lines },
        });
        if (!(result && result.sent === false)) copied += 1;
      } catch (error) {
        console.error("[info-confirmation] summary copy failed", offeringId, error);
      }
    }
  }
  return {
    copied,
    copyRequested: copy.recipients.length,
    asked: batch.length,
    sent: outcomes.filter((o) => o === "sent").length,
    notSent: outcomes.filter((o) => o !== "sent").length,
    remaining: due.length - batch.length,
  };
}

async function myOpenRequests(userId: string) {
  const { data: mine } = await db().from("investor_onboardings")
    .select("id, offering_id, person_id, investor_user_id, investment_profile_id, position_id, funded_amount_cents, accepted_at, closed_at, is_test_investor, removed_at, merged_into_onboarding_id")
    .eq("investor_user_id", userId).is("removed_at", null);
  const obs = (mine ?? []) as any[];
  if (!obs.length) return [];
  const { data: open } = await db().from(TABLE).select("*").in("onboarding_id", obs.map((o) => String(o.id))).is("confirmed_at", null);
  const requests = (open ?? []) as any[];
  if (!requests.length) return [];
  const out: Array<{ request: any; investor: FundInvestor; items: Array<{ key: string; label: string }>; fundName: string }> = [];
  for (const offeringId of [...new Set(requests.map((r) => String(r.offering_id)))]) {
    const wanted = requests.filter((r) => String(r.offering_id) === offeringId);
    const investors = (await fundInvestors(offeringId, wanted.map((r) => String(r.onboarding_id)))).filter((i) => String(i.onboarding.investor_user_id ?? "") === userId);
    const [missing, fund] = await Promise.all([missingFor(offeringId, investors), db().from("offerings").select("name").eq("id", offeringId).maybeSingle()]);
    for (const investor of investors) {
      const request = wanted.find((r) => String(r.onboarding_id) === String(investor.onboarding.id));
      if (request) out.push({ request, investor, items: (missing.get(String(investor.onboarding.id)) ?? []).map((m) => ({ key: m.key, label: m.label })), fundName: String(fund.data?.name ?? "Your fund") });
    }
  }
  return out;
}

function detailsFor(investor: FundInvestor, items: Array<{ key: string }>, loginEmail: string | null) {
  const has = (key: string) => items.some((i) => i.key === key);
  const p = investor.person;
  return [
    detailLine("Name", personName(p)),
    detailLine("Investing as", investor.onboarding.investment_profiles?.legal_name ?? personName(p)),
    detailLine("Email", loginEmail ?? p?.email),
    detailLine("Phone", p?.phone),
    detailLine("Mailing address", addressLine(p)),
    detailLine("Tax form (W-9 or W-8)", has("tax_form") ? "" : has("tax_form_renewal") ? "Expired, needs renewal" : "On file"),
    detailLine("Bank account for payment", has("bank_details") ? "" : "On file"),
  ];
}

/** The investor's own open requests, with the details they are asked to confirm. */
export async function myInfoConfirmations(userId: string) {
  const open = await myOpenRequests(userId);
  if (!open.length) return { requests: [] };
  const { data: u } = await db().auth.admin.getUserById(userId);
  const loginEmail = u?.user?.email ?? null;
  return {
    requests: open.map(({ request, investor, items, fundName }) => ({
      id: String(request.id), fundName, askedAt: String(request.last_emailed_at ?? request.requested_at),
      details: detailsFor(investor, items, loginEmail), items,
    })),
  };
}

/** The investor confirms their own details. Records what they saw; changes nothing else. */
export async function confirmMyInformation(userId: string, confirmationId: string) {
  const open = (await myOpenRequests(userId)).find((r) => String(r.request.id) === confirmationId);
  if (!open) throw new Error("That request is not open for your account. It may already be confirmed.");
  const { data: u } = await db().auth.admin.getUserById(userId);
  const snapshot = { details: detailsFor(open.investor, open.items, u?.user?.email ?? null).map(({ label, value }) => ({ label, value })), stillNeeded: open.items.map((i) => i.key) };
  const { data, error } = await db().from(TABLE)
    .update({ confirmed_at: new Date().toISOString(), confirmed_by: userId, confirmed_snapshot: snapshot })
    .eq("id", confirmationId).is("confirmed_at", null).select("id").maybeSingle();
  if (error || !data) throw new Error("Your confirmation could not be saved. Please try again.");
  return { confirmed: true, stillNeeded: open.items.length };
}
