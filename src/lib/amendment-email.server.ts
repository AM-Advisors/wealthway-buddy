/**
 * Emails a saved amendment to the people who must sign it. Harmonious or this fund's manager only;
 * one email per signer, logged, never sent to someone who already signed. Sending never signs,
 * approves or changes the amendment.
 */
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { assertOnboardingAccess, investorDeskActor } from "./investor-onboarding.server";
import { AMENDMENT_EMAIL_SKIP, AMENDMENT_TITLE, amendmentEmailDecision, type AmendmentKind } from "./amendment-email";

const db = () => supabaseAdmin as any;
const TABLE: Record<AmendmentKind, string> = { date: "subscription_date_amendments", party: "subscription_party_amendments", amount: "subscription_amount_amendments" };

async function manage(userId: string, onboardingId: string) {
  const a = await assertOnboardingAccess(userId, onboardingId);
  if (a.role === "investor") throw new Error("Only the fund manager or Harmonious can send amendments.");
  const actor = await investorDeskActor(userId, a.row.offering_id);
  if (actor.viaTeam || a.row.removed_at || a.row.merged_into_onboarding_id) throw new Error("Only the fund manager or Harmonious can send amendments.");
  return a;
}

type Recipient = { signerKey: string; name: string; email: string | null; signed: boolean };

async function recipients(kind: AmendmentKind, r: any, row: any): Promise<Recipient[]> {
  const person = async (id: string | null) => {
    if (!id) return null;
    const { data } = await db().from("persons").select("id, legal_first_name, legal_last_name, preferred_name, email").eq("id", id).maybeSingle();
    return data as any;
  };
  const nameOf = (p: any) => p?.preferred_name || [p?.legal_first_name, p?.legal_last_name].filter(Boolean).join(" ") || "";
  if (kind !== "party") {
    const p = await person(row.person_id);
    return [{ signerKey: "investor", name: nameOf(p), email: p?.email ?? null, signed: false }];
  }
  const { data: sigs, error } = await db().from("subscription_party_signatures").select("signer_key").eq("amendment_id", r.id);
  if (error) throw new Error("Signatures could not be checked. Try again.");
  const done = new Set(((sigs ?? []) as any[]).map((s) => String(s.signer_key)));
  const out: Recipient[] = [];
  for (const s of (r.signers ?? []) as any[]) { const p = await person(s.personId); out.push({ signerKey: String(s.key), name: nameOf(p) || String(s.name ?? ""), email: p?.email ?? null, signed: done.has(String(s.key)) }); }
  return out;
}

export async function sendAmendmentEmails(userId: string, input: { kind: AmendmentKind; id: string; resend: boolean }) {
  const { data: r, error } = await db().from(TABLE[input.kind]).select("*").eq("id", input.id).maybeSingle();
  if (error || !r) throw new Error("That amendment is not available.");
  const a = await manage(userId, r.onboarding_id);
  if (r.status !== "open") throw new Error("Only an amendment still waiting for signatures can be emailed.");
  const { data: prior, error: priorError } = await db().from("subscription_amendment_emails").select("signer_key, outcome, created_at").eq("amendment_kind", input.kind).eq("amendment_id", r.id).order("created_at", { ascending: false }).limit(500);
  if (priorError) throw new Error("Earlier emails could not be checked, so nothing was sent. Try again.");
  const { data: fund } = await db().from("offerings").select("name").eq("id", r.offering_id).maybeSingle();
  const { appUrl } = await import("@/lib/app-origins");
  const link = appUrl("client", input.kind === "party" ? `/subscription-amendment/${r.id}` : `/investment/${r.onboarding_id}`, process.env as any);
  const { sendTemplateEmail } = await import("@/lib/email-templates/send-email");
  const { logInvestorEmail } = await import("@/lib/investor-emails.server");
  const title = AMENDMENT_TITLE[input.kind];
  const results: { signerKey: string; name: string; outcome: "sent" | "skipped" | "failed"; reason?: string }[] = [];
  for (const who of await recipients(input.kind, r, a.row)) {
    const sentBefore = ((prior ?? []) as any[]).filter((p) => p.signer_key === who.signerKey && p.outcome === "sent").map((p) => String(p.created_at));
    const decision = amendmentEmailDecision({ email: who.email, alreadySigned: who.signed, resend: input.resend, priorSentAt: sentBefore });
    if (decision !== "send") { results.push({ signerKey: who.signerKey, name: who.name, outcome: "skipped", reason: AMENDMENT_EMAIL_SKIP[decision] }); continue; }
    const email = String(who.email).trim();
    let outcome: "sent" | "failed" | "suppressed" = "sent"; let note: string | null = null; let messageId: string | null = null;
    try {
      const sent = await sendTemplateEmail("amendment-signature-request", email, {
        idempotencyKey: `amendment-${input.kind}-${r.id}-${who.signerKey}-${sentBefore.length}`,
        templateData: { recipientName: who.name || "there", fundName: fund?.name ?? "your fund", amendmentTitle: title, ctaUrl: link },
      });
      if (!sent.sent) { outcome = "suppressed"; note = "This address has opted out of emails."; } else messageId = sent.messageId ?? null;
    } catch (e) { outcome = "failed"; note = (e as Error).message.slice(0, 300); }
    await db().from("subscription_amendment_emails").insert({ amendment_kind: input.kind, amendment_id: r.id, offering_id: r.offering_id, onboarding_id: r.onboarding_id, signer_key: who.signerKey, recipient_email: email.toLowerCase(), outcome, note, sent_by: userId });
    await logInvestorEmail({ onboardingId: r.onboarding_id, offeringId: r.offering_id, kind: "amendment_signature_request", subject: `Please review and sign: ${title}`, recipient: email, messageId, sentBy: userId, outcome: outcome === "sent" ? "sent" : "failed", note });
    results.push(outcome === "sent" ? { signerKey: who.signerKey, name: who.name, outcome: "sent" } : { signerKey: who.signerKey, name: who.name, outcome: "failed", reason: outcome === "suppressed" ? "This address has opted out of emails" : "The email could not be sent" });
  }
  return results;
}

/** When each open amendment on one investment was emailed. Fund manager or Harmonious only. */
export async function amendmentEmailLog(userId: string, onboardingId: string) {
  await manage(userId, onboardingId);
  const { data, error } = await db().from("subscription_amendment_emails").select("amendment_kind, amendment_id, signer_key, recipient_email, outcome, created_at").eq("onboarding_id", onboardingId).order("created_at", { ascending: false }).limit(500);
  if (error) throw new Error("Amendment emails could not be loaded.");
  return ((data ?? []) as any[]).map((e) => ({ kind: String(e.amendment_kind), id: String(e.amendment_id), signerKey: String(e.signer_key), recipient: String(e.recipient_email), outcome: String(e.outcome), at: String(e.created_at) }));
}
