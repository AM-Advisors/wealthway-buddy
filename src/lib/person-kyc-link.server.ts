/**
 * Shared helper: create a Didit verification session for a person and email
 * them the link. Server-only. Didit stays the KYC/KYB/AML authority — this
 * only sends the invitation; results arrive via Didit and auto-apply rules.
 */
const DIDIT = "https://verification.didit.me/v2";
const SITE = process.env["VITE_SITE_URL"] ?? "https://app.harmonious.co";

function diditKey(): string {
  const k = process.env["DIDIT_API_KEY"]?.trim();
  if (!k) throw new Error("Identity checks aren't configured yet.");
  return k;
}

const nm = (p: any) => p.preferred_name || [p.legal_first_name, p.legal_last_name].filter(Boolean).join(" ") || "there";

export async function sendPersonKycLink(person: any, createdBy: string, opts: { helperCc?: string | null; ownerOf?: { companyName: string; fundName?: string | null } | null; relatedTo?: { companyName: string; fundName?: string | null; roleLabel: string } | null } = {}): Promise<{ id: string; emailed: boolean; url: string | null }> {
  if (!person?.email) throw new Error("Add an email address first so we can send the link.");
  const workflow = process.env["DIDIT_WORKFLOW_ID"]?.trim();
  if (!workflow) throw new Error("Identity checks aren't configured yet.");
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const d = supabaseAdmin as any;
  const res = await fetch(`${DIDIT}/session/`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-api-key": diditKey() },
    body: JSON.stringify({
      workflow_id: workflow,
      vendor_data: `person:${person.id}`,
      callback: `${SITE}/home`,
      contact_details: { email: person.email, ...(person.phone ? { phone: person.phone } : {}) },
    }),
  });
  const text = await res.text();
  if (!res.ok) { console.error("[person-kyc] session failed", res.status, text.slice(0, 300)); throw new Error(`The identity check couldn't be started [${res.status}].`); }
  const s = JSON.parse(text);
  const url = s.url ?? s.session_url ?? s.verification_url;
  const { data: row, error } = await d.from("person_kyc_requests")
    .insert({ person_id: person.id, mode: "link", session_id: s.session_id ?? s.id ?? null, session_url: url ?? null, status: "sent", created_by: createdBy })
    .select("id").single();
  if (error) throw new Error(error.message);
  let emailed = false;
  if (url) {
    try {
      const { sendTemplateEmail } = await import("@/lib/email-templates/send-email");
      const { secondaryCcFor } = await import("@/lib/person-emails.server");
      const secondary = await secondaryCcFor(person.email);
      const ccList = [secondary, opts.helperCc].flat().filter((x): x is string => typeof x === "string" && !!x);
      await sendTemplateEmail("manager-alert", person.email, {
        ...(ccList.length ? { cc: ccList.length === 1 ? ccList[0] : ccList } : {}),
        idempotencyKey: `person-kyc:${row.id}`,
        templateData: {
          managerName: nm(person),
          headline: "Please verify your identity",
          intro: opts.relatedTo
            ? `${opts.relatedTo.companyName} listed you as ${opts.relatedTo.roleLabel} for its investment${opts.relatedTo.fundName ? ` in ${opts.relatedTo.fundName}` : ""}. Harmonious needs to confirm your identity before the investment can go ahead. It takes a few minutes: you'll photograph your ID and take a quick selfie.`
            : opts.ownerOf
              ? `${opts.ownerOf.companyName} listed you as an owner of 25% or more for its investment${opts.ownerOf.fundName ? ` in ${opts.ownerOf.fundName}` : ""}. Harmonious needs to confirm your identity before the investment can go ahead. It takes a few minutes: you'll photograph your ID and take a quick selfie.`
            : "Harmonious needs to confirm your identity. It takes a few minutes: you'll photograph your ID and take a quick selfie.",
          offeringName: "Harmonious",
          details: [{ label: "What you'll need", value: "Government ID and a selfie" }],
          portalUrl: url,
        },
      });
      emailed = true;
    } catch (e) { console.error("[person-kyc] email failed", e); }
  }
  return { id: row.id as string, emailed, url: url ?? null };
}

/**
 * Applies the provider's latest decision to every person link request for a
 * session (person verification links sent from a record). Re-reads the
 * decision server-side; never trusts the webhook body. Returns rows touched.
 */
export async function applyPersonKycLinkSession(sessionId: string | null): Promise<{ linked: number; status: string | null }> {
  if (!sessionId) return { linked: 0, status: null };
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const d = supabaseAdmin as any;
  const { data: reqs, error } = await d.from("person_kyc_requests").select("id, person_id").eq("mode", "link").eq("session_id", sessionId).limit(20);
  if (error) throw new Error("person_link_read_failed");
  if (!reqs?.length) return { linked: 0, status: null };
  const { fetchDiditSessionDecision, mapDiditStatus, amlStatusFromDecision } = await import("@/lib/didit.server");
  const dec: any = await fetchDiditSessionDecision(sessionId);
  if (!dec) return { linked: reqs.length, status: null };
  const kyc = mapDiditStatus(dec.status)?.kyc ?? "pending";
  const aml = amlStatusFromDecision(dec)?.status ?? amlStatusFromDecision({ aml_screenings: dec.aml ? [dec.aml] : [] })?.status ?? null;
  const now = new Date().toISOString();
  const up = await d.from("person_kyc_requests").update({ status: kyc, id_status: dec.status ?? null, aml_status: aml, updated_at: now }).in("id", reqs.map((r: any) => r.id));
  if (up.error) throw new Error("person_link_write_failed");
  const personIds: string[] = [...new Set<string>(reqs.map((r: any) => String(r.person_id)))];
  if (kyc === "approved") {
    await d.from("persons").update({ kyc_status: "approved", kyc_verified_at: now, identity_verified_at: now, ...(aml ? { aml_status: aml, aml_screened_at: now } : {}) }).in("id", personIds);
    const { recheckTinsForPerson } = await import("@/lib/account-connect.server");
    for (const p of personIds) await recheckTinsForPerson(p);
  } else if (kyc === "declined") {
    await d.from("persons").update({ kyc_status: "declined" }).in("id", personIds);
  }
  return { linked: reqs.length, status: kyc };
}
