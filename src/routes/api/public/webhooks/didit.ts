import { createFileRoute } from "@tanstack/react-router";
import { redactTaxIdentifierEvidence } from '@/lib/verified-tax-identifier';
import { deliveredDiditDecision } from '@/lib/didit-delivered-decision';
import {
  collectEmails,
  fetchDiditSessionDecision,
  verifyDiditWebhook,
} from "@/lib/didit.server";

const SESSION_EVENTS = new Set(["status.updated", "data.updated"]);
const KNOWN_EVENTS = new Set([
  "status.updated",
  "data.updated",
  "user.status.updated",
  "user.data.updated",
  "business.status.updated",
  "business.data.updated",
  "activity.created",
  "transaction.created",
  "transaction.status.updated",
]);

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;


export const Route = createFileRoute("/api/public/webhooks/didit")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const secret = process.env["DIDIT_WEBHOOK_SECRET"];
        const rawBody = await request.text();

        const verified = verifyDiditWebhook({
          secret: secret ?? "",
          rawBody,
          timestampHeader: request.headers.get("x-timestamp"),
          signatureV2: request.headers.get("x-signature-v2"),
          signature: request.headers.get("x-signature"),
          signatureSimple: request.headers.get("x-signature-simple"),
        });

        if (!verified.ok) {
          console.error("[identity-callback] rejected", verified.reason);
          const status = verified.reason === "missing_secret" ? 500 : 401;
          return new Response(JSON.stringify({ error: verified.reason }), {
            status,
            headers: { "content-type": "application/json" },
          });
        }

        const body = verified.body;
        const webhookType = String(body["webhook_type"] ?? "");
        const eventId = String(
          body["event_id"] ??
            `${body["session_id"] ?? "unknown"}:${body["status"] ?? ""}:${webhookType}:${body["timestamp"] ?? ""}`,
        );
        const sessionId = body["session_id"] ? String(body["session_id"]) : null;
        const status = body["status"] ? String(body["status"]) : null;
        if (sessionId && !UUID_RE.test(sessionId)) return new Response("Invalid session", { status: 400 });
        // Simple signatures authenticate status fields only, never the identity facts in the body.
        const fullPayloadVerified = verified.variant !== "simple";
        const delivered = fullPayloadVerified && sessionId ? deliveredDiditDecision(body, sessionId) : null;

        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

        // Successful duplicates are inert. Unfinished/failed deliveries are retryable.
        const { error: insertError } = await supabaseAdmin.from("didit_webhook_events").insert({
          event_id: eventId,
          webhook_type: webhookType,
          session_id: sessionId,
          status,
          payload: { ...(redactTaxIdentifierEvidence(body) as Record<string, any>), _harmonious_full_payload_verified: fullPayloadVerified },
        });
        if (insertError) {
          if (insertError.code === "23505") {
            const { data: prior, error: priorError } = await supabaseAdmin.from("didit_webhook_events")
              .select("processed_at,error").eq("event_id", eventId).maybeSingle();
            if (priorError || !prior) return new Response("storage error", { status: 503 });
            if (prior.processed_at && !prior.error) return Response.json({ ok: true, duplicate: true });
          } else {
            console.error("[didit] failed to record event", insertError.message);
            return new Response("storage error", { status: 500 });
          }
        }

        const finish = async (applicationId: string | null, error: string | null) => {
          const result = await supabaseAdmin.from("didit_webhook_events").update({
            application_id: applicationId, processed_at: new Date().toISOString(), error,
          }).eq("event_id", eventId);
          return !result.error;
        };
        // Manual records must be written before any unrelated account/application API round trips.
        let manual = { linked: 0, applied: 0, failed: 0 };
        let manualError: string | null = null;
        try {
          const { autoApplyDiditSession } = await import("@/lib/didit-auto-apply.server");
          manual = await autoApplyDiditSession(sessionId, delivered);
          if (status === "Approved" && manual.failed) manualError = "manual_verification_write_incomplete";
        } catch { manualError = "manual_verification_write_failed"; }

        // Person verification links sent from a record apply to that person.
        let personLinked = 0;
        try {
          const { applyPersonKycLinkSession } = await import("@/lib/person-kyc-link.server");
          personLinked = (await applyPersonKycLinkSession(sessionId)).linked;
        } catch { manualError = manualError ?? "person_verification_write_failed"; }
        if (personLinked > 0) manual = { ...manual, linked: manual.linked + personLinked };

        // Company checks the platform started land on that investor's company check. Checks started elsewhere fall through.
        if (sessionId && (body["session_kind"] === "business" || (body["decision"] as any)?.session_kind === "business")) {
          try {
            const { applyCompanyCheckNotice } = await import("@/lib/entity-check.server");
            const decision = (body["decision"] ?? null) as Record<string, any> | null;
            const company = await applyCompanyCheckNotice({
              sessionId,
              vendorData: body["vendor_data"] ? String(body["vendor_data"]) : decision?.["vendor_data"] ? String(decision["vendor_data"]) : null,
              status,
              decision: fullPayloadVerified ? decision : null,
            });
            if (company.matched) {
              if (!(await finish(null, manualError))) return new Response("storage error", { status: 503 });
              return Response.json({ ok: !manualError, company: true }, { status: manualError ? 503 : 200 });
            }
          } catch {
            await finish(null, "company_check_processing_failed");
            return new Response("verification processing incomplete", { status: 503 });
          }
        }

        // Account-level identity checks (portal access gate) are handled separately.
        try {
          const acct = await import("@/lib/account-kyc.server");
          const check = await acct.accountCheckByProviderRef(body["vendor_data"] ? String(body["vendor_data"]) : null, sessionId);
          // Profile notices (user./business.data.updated, status "ACTIVE") are not verification results.
          if (check && !acct.isAccountDecisionEvent(webhookType, sessionId)) {
            if (!(await finish(null, manualError))) return new Response("storage error", { status: 503 });
            return Response.json({ ok: !manualError, account: true, ignored: true }, { status: manualError ? 503 : 200 });
          }
          if (check) {
            let accountError = manualError;
            try {
              const { fetchDiditSessionDecision } = await import("@/lib/didit.server");
              const decision = delivered ?? (sessionId ? await fetchDiditSessionDecision(sessionId) : null)
                ?? (fullPayloadVerified ? body : { session_id: sessionId, status });
              await acct.applyAccountDecision(check, decision);
            } catch { accountError = "account_verification_processing_failed"; }
            if (!(await finish(null, accountError))) return new Response("storage error", { status: 503 });
            return Response.json({ ok: !accountError, account: true }, { status: accountError ? 503 : 200 });
          }
        } catch {
          await finish(null, manualError ?? "account_verification_lookup_failed");
          return new Response("verification processing incomplete", { status: 503 });
        }

        let applicationId: string | null = null;
        let processingError: string | null = null;

        try {
          const { resolveVerification, ensureVerification, syncVerification } = await import(
            "@/lib/kyc-verification.server"
          );

          // Correlation is by the opaque Harmonious reference or the session
          // Harmonious recorded - never by email address alone.
          let verification = await resolveVerification({
            vendorData: body["vendor_data"] ? String(body["vendor_data"]) : null,
            sessionId,
          });

          const resolved = verification
            ? {
                applicationId: verification.application_id,
                sessionId: (verification.session_id as string | null) ?? sessionId,
                diditUserId: body["vendor_user_id"] ? String(body["vendor_user_id"]) : null,
                decision: null as Record<string, any> | null,
              }
            : manual.linked > 0
              ? { applicationId: null, sessionId, diditUserId: null, decision: null }
              : await resolveApplication(supabaseAdmin, body, sessionId);

          applicationId = resolved.applicationId;

          if (!KNOWN_EVENTS.has(webhookType)) {
            processingError = `unhandled webhook_type: ${webhookType}`;
          } else if (!applicationId) {
            processingError = "no matching application";
          } else {
            if (!verification) {
              verification = await ensureVerification({ applicationId });
            }
            if (body["vendor_user_id"]) {
              await supabaseAdmin
                .from("kyc_verifications")
                .update({ didit_user_id: String(body["vendor_user_id"]) })
                .eq("id", verification.id)
                .is("didit_user_id", null);
            }

            // Session events and account-level events alike are applied from
            // the provider's authoritative decision, re-read server-side.
            const result = await syncVerification({
              verification,
              sessionId: resolved.sessionId ?? sessionId,
              fallbackPayload: SESSION_EVENTS.has(webhookType) && fullPayloadVerified
                ? (resolved.decision ?? body)
                : resolved.decision,
              trigger: "webhook",
            });
            if (!result.applied) processingError = result.reason ?? "no decision applied";
            void status;
          }

          if (applicationId) {
            await backfillRelatedEvents(supabaseAdmin, applicationId, resolved.sessionId, resolved.diditUserId);
          }
        } catch (e) {
          processingError = e instanceof Error ? e.message : String(e);
          console.error("[didit] processing failed", processingError);
        }

        // Manual (no-login) investor records link by the session saved on the investment.
        if (!applicationId && manual.linked > 0 && processingError === "no matching application") processingError = null;
        if (manualError) processingError = manualError;
        // A finished check from a fund's own verification link that nobody on the fund holds opens a staff follow-up.
        if (!applicationId && manual.linked === 0) {
          try {
            const { noteFundLinkSession } = await import("@/lib/fund-verification-link.server");
            await noteFundLinkSession({ workflowId: body["workflow_id"] ? String(body["workflow_id"]) : null, sessionId, status });
          } catch (e) {
            console.error("[didit] fund link follow-up failed", (e as Error).message);
          }
        }

        if (!(await finish(applicationId, processingError))) return new Response("storage error", { status: 503 });

        if (applicationId) {
          try {
            const { data: app } = await supabaseAdmin.from("investor_applications").select("user_id").eq("id", applicationId).maybeSingle();
            const { reconcileReadinessForSubjects } = await import("@/lib/investor-onboarding.server");
            await reconcileReadinessForSubjects({ applicationId, investorUserId: (app as any)?.user_id ?? null }, "didit_webhook");
          } catch (e) {
            console.error("[didit] readiness reconcile failed", e);
          }
        }

        try {
          const { drainManagerAlerts } = await import("@/lib/manager-alerts.server");
          await drainManagerAlerts();
        } catch (e) {
          console.error("[didit] alert drain failed", e);
        }

        // Acknowledge unmatched notices (kept for late linking), but retry incomplete writes.
        return Response.json({ ok: !manualError }, { status: manualError ? 503 : 200 });
      },
    },
  },
});

interface Resolved {
  applicationId: string | null;
  sessionId: string | null;
  diditUserId: string | null;
  decision: Record<string, any> | null;
}

async function resolveApplication(
  admin: any,
  body: Record<string, any>,
  sessionId: string | null,
): Promise<Resolved> {
  const diditUserId = body["vendor_user_id"] ? String(body["vendor_user_id"]) : null;
  const out: Resolved = { applicationId: null, sessionId, diditUserId, decision: null };

  const byVendorData = async (value: unknown) => {
    const vendorData = value ? String(value) : null;
    if (!vendorData || !UUID_RE.test(vendorData)) return null;
    const { data } = await admin
      .from("investor_applications")
      .select("id")
      .eq("id", vendorData)
      .maybeSingle();
    return (data?.id as string | undefined) ?? null;
  };

  out.applicationId = await byVendorData(body["vendor_data"]);
  if (out.applicationId) return await tagUser(admin, out);

  // Known session recorded when the investor started the check in the portal.
  const candidates = [sessionId, body["session_id"], body["business_session_id"], body["inquiry_id"]]
    .filter(Boolean)
    .map(String);
  for (const candidate of candidates) {
    const { data } = await admin
      .from("kyc_verifications")
      .select("application_id, session_id")
      .or(`session_id.eq.${candidate},inquiry_id.eq.${candidate}`)
      .maybeSingle();
    if (data?.application_id) {
      out.applicationId = data.application_id as string;
      out.sessionId = out.sessionId ?? (data.session_id as string | null);
      return await tagUser(admin, out);
    }
  }

  // Same investor, a later session created outside the portal.
  if (diditUserId) {
    const { data } = await admin
      .from("kyc_verifications")
      .select("application_id, session_id")
      .eq("didit_user_id", diditUserId)
      .maybeSingle();
    if (data?.application_id) {
      out.applicationId = data.application_id as string;
      out.sessionId = out.sessionId ?? (data.session_id as string | null);
      return out;
    }
  }

  // Last resort: ask Didit for the session decision and match on vendor_data
  // or the verified email address.
  if (sessionId) {
    const decision = await fetchDiditSessionDecision(sessionId);
    if (decision) {
      out.decision = decision;
      out.applicationId = await byVendorData(decision["vendor_data"]);
      if (out.applicationId) return await tagUser(admin, out);

      for (const email of Array.from(new Set(collectEmails(decision)))) {
        const { data: profile } = await admin
          .from("profiles")
          .select("id")
          .ilike("email", email)
          .maybeSingle();
        if (!profile?.id) continue;
        const { data: app } = await admin
          .from("investor_applications")
          .select("id")
          .eq("user_id", profile.id)
          .order("created_at", { ascending: true })
          .limit(1)
          .maybeSingle();
        if (app?.id) {
          out.applicationId = app.id as string;
          return await tagUser(admin, out);
        }
      }
    }
  }

  return out;
}

/** Remembers the provider's user id so later account-level events match instantly. */
async function tagUser(admin: any, resolved: Resolved): Promise<Resolved> {
  if (!resolved.applicationId || !resolved.diditUserId) return resolved;
  await admin
    .from("kyc_verifications")
    .update({ didit_user_id: resolved.diditUserId })
    .eq("application_id", resolved.applicationId)
    .is("didit_user_id", null);
  return resolved;
}

/** Links earlier unmatched events for the same session/user to the application. */
async function backfillRelatedEvents(
  admin: any,
  applicationId: string,
  sessionId: string | null,
  diditUserId: string | null,
) {
  if (sessionId) {
    await admin
      .from("didit_webhook_events")
      .update({ application_id: applicationId })
      .is("application_id", null)
      .eq("session_id", sessionId);
  }
  if (diditUserId) {
    await admin
      .from("didit_webhook_events")
      .update({ application_id: applicationId })
      .is("application_id", null)
      .contains("payload", { vendor_user_id: diditUserId });
  }
}
