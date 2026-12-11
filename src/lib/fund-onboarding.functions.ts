/**
 * Fund-specific investor onboarding settings, countersigning and secure wire
 * reveal. Authority is always resolved from the signed-in user's actual
 * relationship to the fund - never from a role label or browser input.
 */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/lib/require-auth";
import { PROGRESS_FREQUENCIES } from "@/lib/investor-progress-email";

async function admin() {
  return (await import("@/integrations/supabase/client.server")).supabaseAdmin as any;
}

/** Admin, or a CURRENT fund_managers assignment for this exact offering. */
export async function fundAuthority(supabase: any, userId: string, offeringId: string) {
  const { data: role } = await supabase
    .from("user_roles")
    .select("role")
    .eq("user_id", userId)
    .eq("role", "admin")
    .maybeSingle();
  if (role) return { allowed: true, isStaff: true };
  const { fundMembershipAllows, fundAccessDb } = await import("@/lib/fund-access.server");
  return { allowed: await fundMembershipAllows(await fundAccessDb(), userId, offeringId, "manager"), isStaff: false };
}

const mask = (v: unknown) => {
  const s = String(v ?? "").replace(/\s+/g, "");
  return s.length >= 4 ? `•••• ${s.slice(-4)}` : s ? "••••" : "";
};

export const getFundOnboardingSettings = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(z.object({ offeringId: z.string().uuid() }).parse)
  .handler(async ({ data, context }) => {
    const auth = await fundAuthority(context.supabase, context.userId, data.offeringId);
    if (!auth.allowed) throw new Error("Forbidden: you are not assigned to this fund.");
    const db = await admin();
    const { signingConfigComplete } = await import("@/lib/fund-onboarding-model");
    const { primaryFundCountersigner } = await import("@/lib/fund-countersigner.server");
    const { getProgressSettings } = await import("@/lib/investor-progress-email.server");
    const [progressEmails, primaryCountersigner] = await Promise.all([
      getProgressSettings(db, data.offeringId),
      primaryFundCountersigner(data.offeringId),
    ]);

    const [{ data: offering }, { data: docs }, { data: managers }, { data: setup }] = await Promise.all([
      db.from("offerings").select("id, name, reg_type").eq("id", data.offeringId).maybeSingle(),
      db
        .from("offering_documents")
        .select("id, title, doc_type, usage, requires_signature, signing_mode, countersigner_user_id, investor_required, signature_template_version, sort_order, applies_to")
        .eq("offering_id", data.offeringId)
        .order("sort_order", { ascending: true }),
      db.from("fund_managers").select("user_id").eq("offering_id", data.offeringId),
      db.from("fund_setups").select("id").eq("offering_id", data.offeringId).maybeSingle(),
    ]);
    // Countersigners: assigned managers plus active Fund Signatories with a login.
    const { fundSignerUserIds } = await import("@/lib/fund-signatories.server");
    const { resolveFundCountersigner } = await import("@/lib/fund-countersigner.server");
    const signerIds = [...new Set([...((managers ?? []) as any[]).map((m) => m.user_id as string), ...(await fundSignerUserIds(data.offeringId))])];
    const people = (await Promise.all(signerIds.map(async (id) => {
      const cs = await resolveFundCountersigner(data.offeringId, id);
      return cs ? { user_id: id, legal_name: cs.name, email: cs.email } : null;
    }))).filter(Boolean);
    const docIds = ((docs ?? []) as any[]).map((d) => d.id);
    const { data: blocks } = docIds.length
      ? await db
          .from("offering_document_signature_blocks")
          .select("offering_document_id, signer_role, block_type")
          .in("offering_document_id", docIds)
      : { data: [] };
    const { data: banking, error: bankError } = setup?.id
      ? await db
          .from("fund_banking_setups")
          .select("status, investor_instructions_released, bank_name, account_reference, updated_at")
          .eq("setup_id", setup.id)
          .maybeSingle()
      : { data: null, error: null };
    if (bankError) throw new Error("Bank setup could not be loaded.");
    const release = await (await import("@/lib/wire-release.server")).wireReleaseState(data.offeringId);

    const reg = String(offering?.reg_type ?? "").toLowerCase();
    return {
      progressEmails,
      offeringName: offering?.name ?? "Fund",
      accreditation:
        reg === "506c"
          ? "Rule 506(c): independent accreditation verification is required for every investor."
          : "Rule 506(b): investors complete the fund's accreditation questionnaire.",
      verification: "Identity verification (KYC), entity verification and beneficial owners (KYB) where applicable, and AML screening.",
      canConfigureApplicability: Boolean((await context.supabase.rpc("is_any_staff")).data),
      countersigners: ((people ?? []) as any[]).map((p) => ({ userId: p.user_id, name: p.legal_name ?? p.email })),
      primaryCountersigner: primaryCountersigner ? { name: primaryCountersigner.name, email: primaryCountersigner.email } : null,
      documents: ((docs ?? []) as any[]).map((d) => {
        const mine = ((blocks ?? []) as any[]).filter((b) => b.offering_document_id === d.id);
        return {
          id: d.id as string,
          title: d.title as string,
          requiresSignature: d.usage ? d.usage === "signature" : Boolean(d.requires_signature),
          managerOnly: d.doc_type === "operating_agreement" || d.investor_required === false,
          investorRequired: d.investor_required !== false,
          appliesTo: ((d.applies_to ?? []) as string[]),
          signingMode: (d.signing_mode ?? "investor_only") as "investor_only" | "dual",
          countersignerUserId: (d.countersigner_user_id ?? null) as string | null,
          templateVersion: Number(d.signature_template_version ?? 1),
          readiness: d.requires_signature
            ? signingConfigComplete({
                mode: d.signing_mode ?? "investor_only",
                countersignerUserId: d.countersigner_user_id ?? null,
                hasPrimarySignatory: Boolean(primaryCountersigner),
                blocks: mine,
              })
            : { ready: true, missing: [] },
        };
      }),
      funding: {
        released: release.available,
        bankName: banking?.bank_name ?? null,
        accountMasked: mask(banking?.account_reference),
        version: banking?.updated_at ?? null,
      },
    };
  });

export const saveInvestorProgressFrequency = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(z.object({ offeringId: z.string().uuid(), investor: z.enum(PROGRESS_FREQUENCIES), manager: z.enum(PROGRESS_FREQUENCIES) }).parse)
  .handler(async ({ data, context }) => {
    const auth = await fundAuthority(context.supabase, context.userId, data.offeringId);
    if (!auth.allowed) throw new Error("Forbidden: you are not assigned to this fund.");
    const db = await admin();
    const { saveProgressSettings } = await import("@/lib/investor-progress-email.server");
    return saveProgressSettings(db, data.offeringId, context.userId, { investor: data.investor, manager: data.manager });
  });

export const saveDocumentSigningConfig = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(
    z.object({
      documentId: z.string().uuid(),
      signingMode: z.enum(["investor_only", "dual"]),
      countersignerUserId: z.string().uuid().nullable(),
      investorRequired: z.boolean(),
      appliesTo: z.array(z.enum(["individual", "joint", "llc", "corporation", "partnership", "trust", "ira", "retirement_plan"])).max(8).optional(),
    }).parse,
  )
  .handler(async ({ data, context }) => {
    const db = await admin();
    const { data: doc } = await db
      .from("offering_documents")
      .select("id, offering_id, signature_template_version, investor_required, applies_to")
      .eq("id", data.documentId)
      .maybeSingle();
    if (!doc) throw new Error("That document no longer exists.");
    const auth = await fundAuthority(context.supabase, context.userId, doc.offering_id);
    if (!auth.allowed) throw new Error("Forbidden: you are not assigned to this fund.");
    // Required/applicability rules are Harmonious-controlled; managers can't loosen them.
    const { data: isStaff } = await context.supabase.rpc("is_any_staff");
    const reqChanged = (doc as any).investor_required !== false ? !data.investorRequired : data.investorRequired;
    const appliesChanged = data.appliesTo !== undefined && JSON.stringify([...data.appliesTo].sort()) !== JSON.stringify([...(((doc as any).applies_to ?? []) as string[])].sort());
    if ((reqChanged || appliesChanged) && !isStaff) throw new Error("Only Harmonious can change whether a document is required or which investors it applies to.");
    let countersigner: string | null = null;
    if (data.signingMode === "dual") {
      if (!data.countersignerUserId) {
        const { primaryFundCountersigner } = await import("@/lib/fund-countersigner.server");
        if (!(await primaryFundCountersigner(doc.offering_id))) throw new Error("Choose the authorized fund signatory.");
      } else {
        const { isFundSignerUser } = await import("@/lib/fund-signatories.server");
        if (!(await isFundSignerUser(doc.offering_id, data.countersignerUserId))) {
          throw new Error("That person is not currently a manager or signatory of this fund.");
        }
      }
      countersigner = data.countersignerUserId;
    }
    const { error } = await db
      .from("offering_documents")
      .update({
        signing_mode: data.signingMode,
        countersigner_user_id: countersigner,
        investor_required: data.investorRequired,
        ...(appliesChanged ? { applies_to: data.appliesTo } : {}),
        signature_template_version: Number(doc.signature_template_version ?? 1) + 1,
      })
      .eq("id", doc.id);
    if (error) throw new Error(error.message);
    await db.from("offering_audit_events").insert({
      offering_id: doc.offering_id,
      offering_document_id: doc.id,
      event_type: "document_updated",
      summary: `Signing set to ${data.signingMode === "dual" ? "investor then fund manager" : "investor only"}`,
      changes: [{ field: "signing_mode", from: "", to: data.signingMode }],
      actor_id: context.userId,
    });
    return { ok: true };
  });

/** Wire instructions for one investment - fresh sign-in required, audited. */
export const revealWireInstructionsFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(z.object({ onboardingId: z.string().uuid() }).parse)
  .handler(async ({ data, context }) => {
    const engine = await import("@/lib/investor-onboarding.server");
    return engine.revealWireInstructions(context.userId, data.onboardingId, context.claims);
  });

/**
 * Countersign: the named signatory, still assigned to the fund, after Box
 * confirmed the investor's signature. Shows only the document and the
 * investor's display name - no compliance material.
 */
export const countersignDetailFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(z.object({ signerId: z.string().uuid(), open: z.boolean().optional() }).parse)
  .handler(async ({ data, context }) => {
    const db = await admin();
    const { data: me } = await db
      .from("document_signature_signers")
      .select("id, signature_id, offering_id, offering_document_id, signer_user_id, signer_email, signer_name, role_key, status, provider_signer_id")
      .eq("id", data.signerId)
      .maybeSingle();
    if (!me || me.signer_user_id !== context.userId || me.role_key !== "fund_manager") {
      throw new Error("Forbidden: this signature is not assigned to you.");
    }
    const { isFundSignerUser: stillSigner } = await import("@/lib/fund-signatories.server");
    if (!(await stillSigner(me.offering_id, context.userId))) throw new Error("Forbidden: you are no longer assigned to this fund.");

    const [{ data: sig }, { data: doc }, { data: offering }, { data: investorRow }] = await Promise.all([
      db.from("document_signatures").select("application_id, provider_agreement_id, provider_status, signing_mode, pdf_path").eq("id", me.signature_id).maybeSingle(),
      db.from("offering_documents").select("title").eq("id", me.offering_document_id).maybeSingle(),
      db.from("offerings").select("name").eq("id", me.offering_id).maybeSingle(),
      db.from("document_signature_signers").select("signer_name, status, signed_at").eq("signature_id", me.signature_id).or("role_key.is.null,role_key.neq.fund_manager").order("signing_order").limit(1).maybeSingle(),
    ]);
    const box = await import("@/lib/box.server");
    // Countersign-only request: used when the investor's signing finished without the fund on it.
    const csRequestId = String(me.provider_signer_id ?? "").startsWith("cs:") ? String(me.provider_signer_id).slice(3) : null;
    let myStatus = String(me.status ?? "");
    if (csRequestId) {
      // Idempotent: also backfills the executed copy and releases funding if the webhook missed it.
      const { completeFundCountersign } = await import("@/lib/fund-countersign-complete.server");
      const done = await completeFundCountersign(db, { signerRowId: me.id, requestId: csRequestId }).catch(() => ({ completed: false }));
      if (done.completed) myStatus = "signed";
    }
    const { canCountersign, signingStage } = await import("@/lib/fund-onboarding-model");
    const stage = signingStage({
      mode: "dual",
      providerStatus: sig?.provider_status ?? null,
      signers: [
        { role: "investor", order: 1, status: String(investorRow?.status ?? "") },
        { role: "fund_manager", order: 2, status: myStatus },
      ],
    });
    // A fund_manager signer row means a countersignature is required, whatever the original request mode.
    const baseGate = canCountersign({ mode: "dual", stage, hasFundAuthority: true });
    // Countersign only after the manager approved the investor's signed document.
    let gate = baseGate;
    if (baseGate.allowed) {
      const { data: ob } = sig?.application_id ? await db.from("investor_onboardings").select("id").eq("application_id", sig.application_id).is("removed_at", null).maybeSingle() : { data: null };
      const { managerApprovedSigned } = await import("@/lib/investor-document-review.server");
      if (!ob || !(await managerApprovedSigned(db, ob.id, me.offering_document_id, investorRow?.signed_at ?? null))) {
        gate = { allowed: false, reason: "Approve this investor's signed document under Approvals first. Your countersignature opens after you approve." } as any;
      }
    }
    let url: string | null = null;
    if (data.open && gate.allowed && sig?.provider_agreement_id) {
      const email = String(me.signer_email ?? "").toLowerCase();
      let requestId = csRequestId;
      if (!requestId && String(sig.provider_status ?? "").toLowerCase() === "completed") {
        // The investor's request is finished; send the signed copy to the fund signatory alone.
        const original = await box.getSignRequestDetail(sig.provider_agreement_id);
        if (!original.signedFileId) throw new Error("The investor's signed copy isn't ready yet. Try again in a moment.");
        const created = await box.createMultiSignerRequest({
          fileId: original.signedFileId,
          documentName: `${offering?.name ?? "Harmonious"} · ${doc?.title ?? "Fund document"} (fund countersignature)`,
          externalId: `${me.signature_id}:countersign`,
          redirectUrl: `https://app.harmonious.co/manager/countersign/${me.id}`,
          signers: [{ email, name: me.signer_name ?? null, order: 1, externalUserId: `${me.signature_id}:fund_manager` }],
        });
        requestId = created.id;
        await db.from("document_signature_signers").update({ provider_signer_id: `cs:${created.id}`, status: "sent", sent_at: new Date().toISOString() }).eq("id", me.id);
        url = created.signers.find((x) => x.email === email)?.embedUrl ?? null;
      }
      if (!url) {
        const detail = await box.getSignRequestDetail(requestId ?? sig.provider_agreement_id);
        url = detail.signers.find((x) => x.email === email)?.embedUrl ?? null;
      }
      if (!url) throw new Error("Your signing step isn't open yet. Try again in a moment.");
    }
    return {
      fundName: offering?.name ?? "Fund",
      documentTitle: doc?.title ?? "Fund document",
      investorName: investorRow?.signer_name ?? "Investor",
      stage,
      canSign: gate.allowed,
      reason: gate.reason ?? null,
      url,
    };
  });
