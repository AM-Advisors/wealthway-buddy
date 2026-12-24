/**
 * 506(c) accreditation paperwork: the fund's managers (or Harmonious from
 * Operations) verify it. 506(b) never reaches here. Decisions are logged.
 */
async function db() {
  return (await import("@/integrations/supabase/client.server")).supabaseAdmin as any;
}

async function assertManager(d: any, userId: string, offeringId: string) {
  const { fundAccessAllows, fundAccessDb } = await import("@/lib/fund-access.server");
  if (!(await fundAccessAllows(await fundAccessDb(), userId, offeringId, "manager"))) throw new Error("Only this fund's managers or Harmonious can verify accreditation.");
}

export async function listPending(userId: string, offeringId: string) {
  const d = await db();
  await assertManager(d, userId, offeringId);
  const { data: apps } = await d.from("investor_applications").select("id, user_id").eq("offering_id", offeringId).eq("accreditation_status", "review");
  const { fundAccessFor } = await import("@/lib/fund-access.server");
  const access = await fundAccessFor(d, userId, offeringId, "manager");
  const hidden = access.staff ? new Set<string>() : await (await import("./test-investor-visibility.server")).testApplicationIds(d, offeringId);
  const rows = ((apps ?? []) as any[]).filter((a) => !hidden.has(a.id));
  if (!rows.length) return [];
  const ids = rows.map((a) => a.id);
  const [{ data: recs }, { data: docs }, { data: people }] = await Promise.all([
    d.from("accreditation_records").select("application_id, method, attested_at").in("application_id", ids),
    d.from("accreditation_documents").select("id, application_id, file_name, doc_kind").in("application_id", ids),
    d.from("profiles").select("user_id, legal_name").in("user_id", rows.map((a) => a.user_id)),
  ]);
  const { latestChecks } = await import("@/lib/accreditation-ai.server");
  const { overallVerdict, verdictRank } = await import("@/lib/accreditation-ai-model");
  const checks = await latestChecks(ids).catch(() => [] as any[]);
  const out = rows.map((a) => ({
    applicationId: a.id as string,
    investor: ((people ?? []) as any[]).find((p) => p.user_id === a.user_id)?.legal_name ?? "Investor",
    method: ((recs ?? []) as any[]).find((r) => r.application_id === a.id)?.method ?? null,
    submittedAt: ((recs ?? []) as any[]).find((r) => r.application_id === a.id)?.attested_at ?? null,
    documents: ((docs ?? []) as any[]).filter((x) => x.application_id === a.id).map((x) => ({ id: x.id as string, name: x.file_name as string, kind: x.doc_kind as string, ai: (checks.find((c: any) => c.document_id === x.id) ?? null) as any })),
  })).map((r) => ({ ...r, aiVerdict: overallVerdict(r.documents.map((x) => (x.ai?.verdict ?? "unavailable") as any)) }));
  return out.sort((x, y) => verdictRank(x.aiVerdict) - verdictRank(y.aiVerdict));
}

/** Reviewer re-runs the AI pre-check on one document. Adds a new result; older ones are kept. */
export async function rerunAiCheck(userId: string, documentId: string) {
  const d = await db();
  const { data: doc } = await d.from("accreditation_documents").select("application_id").eq("id", documentId).maybeSingle();
  if (!doc) throw new Error("Document not found.");
  const { data: app } = await d.from("investor_applications").select("offering_id").eq("id", doc.application_id).maybeSingle();
  await assertManager(d, userId, app?.offering_id);
  const { checkDocument } = await import("@/lib/accreditation-ai.server");
  return { verdict: await checkDocument(documentId, userId) };
}

export async function fileUrl(userId: string, documentId: string) {
  const d = await db();
  const { data: doc } = await d.from("accreditation_documents").select("storage_path, application_id").eq("id", documentId).maybeSingle();
  if (!doc) throw new Error("File not found.");
  const { data: app } = await d.from("investor_applications").select("offering_id").eq("id", doc.application_id).maybeSingle();
  await assertManager(d, userId, app.offering_id);
  const { data, error } = await d.storage.from("accreditation-docs").createSignedUrl(doc.storage_path, 300);
  if (error || !data) throw new Error("Couldn't open the file.");
  return { url: data.signedUrl as string };
}

/** Older application and funding screens use the same 506(c) evidence floor. Callers authorize first or act on their own application. */
export async function assertApplication506cProof(d: any, applicationId: string, offeringId: string, recordDb?: any) {
  const { data: offering, error: offeringError } = await d.from("offerings").select("reg_type").eq("id", offeringId).maybeSingle();
  if (offeringError) throw new Error("The fund's accreditation requirement could not be checked. Please try again.");
  if (String(offering?.reg_type ?? "").toLowerCase() !== "506c") return;
  const { data: proofs, error } = await d.from("accreditation_documents").select("id").eq("application_id", applicationId).limit(1);
  if (error) throw new Error("Accreditation proof could not be checked. Please try again.");
  const { accreditationApprovalError } = await import("@/lib/accreditation-step");
  let proofCount = (proofs ?? []).length;
  if (proofCount === 0) {
    // Proof reviewed on the investor's record counts too: Set accreditation status stores it there.
    // Read with the server's own access after the caller was authorized; only existence is used.
    const records = recordDb ?? await db();
    const { data: onboardings, error: onboardingError } = await records.from("investor_onboardings").select("id").eq("application_id", applicationId).limit(5);
    if (onboardingError) throw new Error("Accreditation proof could not be checked. Please try again.");
    const onboardingIds = ((onboardings ?? []) as { id: string }[]).map((row) => row.id);
    if (onboardingIds.length) {
      const { data: recordProofs, error: recordError } = await records.from("investor_documents").select("id")
        .in("onboarding_id", onboardingIds).eq("doc_kind", "accreditation_proof").in("review_status", ["accepted", "approved"]).limit(1);
      if (recordError) throw new Error("Accreditation proof could not be checked. Please try again.");
      proofCount = (recordProofs ?? []).length;
    }
  }
  const proofError = accreditationApprovalError({ method: "verified", decision: "approved", proofCount });
  if (proofError) throw new Error(proofError);
}

export async function decide(userId: string, input: { applicationId: string; decision: "approved" | "rejected"; notes: string }) {
  const d = await db();
  const { data: app } = await d.from("investor_applications").select("id, offering_id, user_id, accreditation_status").eq("id", input.applicationId).maybeSingle();
  if (!app) throw new Error("Investment not found.");
  await assertManager(d, userId, app.offering_id);
  if (app.user_id === userId) throw new Error("You can't verify your own accreditation.");
  if (app.accreditation_status !== "review") throw new Error("This accreditation isn't waiting for review.");
  if (input.decision === "rejected" && input.notes.length < 3) throw new Error("Give a reason so the investor knows what to fix.");
  const { currentOfferingRequirements } = await import("@/lib/investor-onboarding.server");
  const { requirements } = await currentOfferingRequirements(app.offering_id);
  const { accreditationApprovalError } = await import("@/lib/accreditation-step");
  let proofCount = 0;
  if (input.decision === "approved") {
    const { data: proofs, error } = await d.from("accreditation_documents").select("id").eq("application_id", app.id).limit(1);
    if (error) throw new Error("Accreditation proof could not be checked. Please try again.");
    proofCount = (proofs ?? []).length;
  }
  const proofError = accreditationApprovalError({ method: requirements.accreditationMethod, decision: input.decision, proofCount });
  if (proofError) throw new Error(proofError);
  const now = new Date().toISOString();
  await d.from("accreditation_records").update({ status: input.decision, reviewer_id: userId, review_notes: input.notes || null, verified_at: input.decision === "approved" ? now : null, updated_at: now }).eq("application_id", app.id);
  const up = await d.from("investor_applications").update({ accreditation_status: input.decision, updated_at: now }).eq("id", app.id);
  if (up.error) throw new Error(up.error.message);
  await d.from("admin_notes").insert({ application_id: app.id, author_id: userId, body: `[accreditation → ${input.decision}] ${input.notes || "Paperwork verified"}` });
  try {
    const { data: onb } = await d.from("investor_onboardings").select("id").eq("application_id", app.id).maybeSingle();
    if (onb) await (await import("@/lib/investor-onboarding.server")).reconcileInvestmentReadiness(onb.id, { actorUserId: userId, trigger: "accreditation_decided" } as any);
  } catch { /* readiness refresh never undoes the decision */ }
  return { ok: true };
}

/**
 * Tells the fund's managers (email + in-portal bell) and Harmonious (#operations)
 * about each accreditation event: every proof upload, every verification-letter
 * request and every letter a professional uploads. Per-event references keep
 * retries from notifying twice. Best-effort: never throws.
 */
export async function notifyAccreditationActivity(applicationId: string, event: import("@/lib/accreditation-activity-copy").AccreditationActivity) {
  try {
    const { accreditationActivityCopy, accreditationActivityRef } = await import("@/lib/accreditation-activity-copy");
    const d = await db();
    const { data: app } = await d.from("investor_applications").select("offering_id, user_id").eq("id", applicationId).maybeSingle();
    if (!app) return;
    const [{ data: fund }, { data: prof }] = await Promise.all([
      d.from("offerings").select("name, client_id").eq("id", app.offering_id).maybeSingle(),
      d.from("profiles").select("legal_name").eq("user_id", app.user_id).maybeSingle(),
    ]);
    const investor = prof?.legal_name || "An investor";
    const fundName = fund?.name ?? "your fund";
    const copy = accreditationActivityCopy(event, investor, fundName);
    const ref = accreditationActivityRef(event);
    const portalPath = `/manager/fund/${app.offering_id}/approvals`;
    await d.from("notification_events").insert({
      event_kind: "client_work_update", offering_id: app.offering_id, application_id: applicationId,
      investor_user_id: app.user_id, field: `accreditation_${event.kind}`,
      metadata: { audience: "managers", headline: copy.headline, intro: copy.intro, portal_path: portalPath },
    }).then(() => undefined, () => undefined);
    const { data: mgrs } = await d.from("fund_managers").select("user_id").eq("offering_id", app.offering_id);
    const rows = ((mgrs ?? []) as any[]).filter((m) => m.user_id).map((m) => ({
      user_id: m.user_id, client_id: fund?.client_id ?? null, kind: `accreditation_${event.kind}`,
      title: copy.headline, body: copy.intro, path: portalPath, dedupe_key: ref,
    }));
    for (const r of rows) await d.from("client_notifications").insert(r).then(() => undefined, () => undefined);
    try { (await import("@/lib/manager-alerts.server")).kickManagerAlerts(); } catch { /* best effort */ }
    try {
      const { notifySubmission } = await import("@/lib/ops-slack-notify.server");
      await notifySubmission({ kind: "accreditation_pending", title: copy.headline, offeringId: app.offering_id, ref, once: true, path: `/ops/fund/${app.offering_id}` } as any);
    } catch (e) { console.error("accreditation activity slack", e); }
  } catch (e) { console.error("accreditation activity notify", e); }
}

/** Tells Harmonious (#operations) and the fund's managers that 506(c) paperwork is waiting. Best-effort. */
export async function notifyAccreditationPending(applicationId: string) {
  const d = await db();
  const { data: app } = await d.from("investor_applications").select("offering_id, user_id").eq("id", applicationId).maybeSingle();
  if (!app) return;
  const [{ data: fund }, { data: prof }] = await Promise.all([
    d.from("offerings").select("name").eq("id", app.offering_id).maybeSingle(),
    d.from("profiles").select("legal_name").eq("user_id", app.user_id).maybeSingle(),
  ]);
  const investor = prof?.legal_name || "An investor";
  try {
    const { notifySubmission } = await import("@/lib/ops-slack-notify.server");
    await notifySubmission({ kind: "accreditation_pending", title: `Accreditation paperwork pending review | ${investor}`, offeringId: app.offering_id, ref: `accreditation:${applicationId}:${Math.floor(Date.now() / 3_600_000)}`, once: true, path: `/ops/fund/${app.offering_id}` } as any);
  } catch (e) { console.error("accreditation slack", e); }
  const { data: mgrs } = await d.from("fund_managers").select("user_id").eq("offering_id", app.offering_id);
  const ids = ((mgrs ?? []) as any[]).map((m) => m.user_id).filter(Boolean);
  if (!ids.length) return;
  const { data: people } = await d.from("profiles").select("legal_name, email").in("user_id", ids);
  const { sendTemplateEmail } = await import("@/lib/email-templates/send-email");
  for (const p of (people ?? []) as any[]) {
    if (!p.email) continue;
    try {
      await sendTemplateEmail("manager-alert", p.email, {
        idempotencyKey: `accreditation-pending:${applicationId}:${Math.floor(Date.now() / 3_600_000)}:${String(p.email).toLowerCase()}`,
        templateData: {
          managerName: p.legal_name || "there",
          headline: "Accreditation paperwork is pending",
          intro: `${investor} uploaded accreditation paperwork. You or Harmonious can verify it under Approvals.`,
          offeringName: fund?.name ?? "your fund",
          details: [{ label: "Investor", value: investor }],
          portalUrl: `https://app.harmonious.co/manager/fund/${app.offering_id}/approvals`,
        },
      } as any);
    } catch (e) { console.error("accreditation email", e); }
  }
}

/**
 * Proof uploaded straight onto an onboarding (no application yet). The fund's
 * managers or Harmonious approve it or ask for more; never the investor themself.
 * Approval records a fund-scoped profile accreditation; the original file is kept.
 */
async function onboardingProofDoc(d: any, userId: string, documentId: string) {
  const { data: doc } = await d.from("investor_documents").select("id, onboarding_id, offering_id, user_id, investment_profile_id, storage_path, doc_kind, review_status").eq("id", documentId).maybeSingle();
  if (!doc || doc.doc_kind !== "accreditation_proof") throw new Error("Accreditation proof not found.");
  await assertManager(d, userId, doc.offering_id);
  return doc;
}

export async function onboardingProofUrl(userId: string, documentId: string) {
  const d = await db();
  const doc = await onboardingProofDoc(d, userId, documentId);
  const { data, error } = await d.storage.from("investor-uploads").createSignedUrl(doc.storage_path, 300);
  if (error || !data) throw new Error("Couldn't open the file.");
  return { url: data.signedUrl as string };
}

export async function decideOnboardingProof(userId: string, input: { documentId: string; decision: "approved" | "more_needed"; notes: string }) {
  const d = await db();
  const doc = await onboardingProofDoc(d, userId, input.documentId);
  const { data: ob } = await d.from("investor_onboardings").select("id, investor_user_id, investment_profile_id, questionnaire_responses").eq("id", doc.onboarding_id).maybeSingle();
  if (!ob) throw new Error("Investment not found.");
  // Only the investor themself is blocked; staff or managers who uploaded on an investor's behalf are recorded as the uploader but are not the investor.
  if (ob.investor_user_id && ob.investor_user_id === userId) throw new Error("You can't verify your own accreditation.");
  if (doc.review_status !== "new") throw new Error("This proof has already been reviewed.");
  if (input.decision === "more_needed" && input.notes.length < 3) throw new Error("Say what's missing so the investor knows what to send.");
  const now = new Date().toISOString();
  const up = await d.from("investor_documents").update({
    review_status: input.decision === "approved" ? "accepted" : "needs_followup",
    review_note: input.notes || null, reviewed_by: userId, reviewed_at: now,
  }).eq("id", doc.id).eq("review_status", "new");
  if (up.error) throw new Error(up.error.message);
  const profileId = ob.investment_profile_id ?? doc.investment_profile_id;
  if (profileId) {
    const { ACCREDITATION_QUESTION_KEY, basisFromAnswer } = await import("@/lib/accreditation-step");
    const basis = basisFromAnswer((ob.questionnaire_responses ?? {})[ACCREDITATION_QUESTION_KEY]);
    const patch = input.decision === "approved"
      ? { status: "approved", basis, verification_method: "document_review", verifier_kind: "reviewer", verified_at: now, expires_at: new Date(Date.now() + 90 * 86400000).toISOString(), updated_at: now }
      : { status: "pending", basis, verification_method: "document_review", updated_at: now };
    const { data: existing } = await d.from("profile_accreditations").select("id, status").eq("profile_id", profileId).eq("offering_id", doc.offering_id).maybeSingle();
    const res = existing
      ? existing.status === "approved" && input.decision !== "approved" ? { error: null } : await d.from("profile_accreditations").update(patch).eq("id", existing.id)
      : await d.from("profile_accreditations").insert({ profile_id: profileId, offering_id: doc.offering_id, evidence: { documents: [{ id: doc.id }] }, ...patch });
    if (res.error) throw new Error(res.error.message);
    await d.from("investment_profile_events").insert({ profile_id: profileId, actor_id: userId, event: input.decision === "approved" ? "accreditation_proof_approved" : "accreditation_proof_more_needed", detail: { document_id: doc.id, onboarding_id: ob.id, notes: input.notes || null } });
  }
  try {
    await (await import("@/lib/investor-onboarding.server")).reconcileInvestmentReadiness(ob.id, { actorUserId: userId, trigger: "accreditation_decided" } as any);
  } catch { /* readiness refresh never undoes the decision */ }
  return { ok: true };
}

/** True when this user may verify accreditation for the fund: staff roles or a fund manager. */
export async function canVerify(userId: string, offeringId: string) {
  const d = await db();
  const { fundMembershipAllows, fundAccessDb } = await import("@/lib/fund-access.server");
  const mgr = await fundMembershipAllows(await fundAccessDb(), userId, offeringId, "manager");
  if (mgr) return true;
  const { data: roles } = await d.from("user_roles").select("role").eq("user_id", userId);
  return ((roles ?? []) as any[]).some((r) => ["admin", "super_admin", "operations", "compliance", "fund_administration"].includes(r.role));
}

/**
 * Lets the fund's managers or Harmonious set the investor's accredited-investor
 * category and its status directly, when the investor can't complete that step
 * themself. The choice is recorded with who set it and any note; the investor's
 * own attestation is never fabricated. Approval follows the same rules as
 * paperwork review, and a verified status is never moved back to review.
 */
export async function setStatus(userId: string, input: { onboardingId: string; category: string; decision: "approved" | "review"; notes: string; proofDocumentIds?: string[] }) {
  const d = await db();
  const { data: ob } = await d.from("investor_onboardings").select("id, investor_user_id, application_id, offering_id, investment_profile_id, questionnaire_responses").eq("id", input.onboardingId).maybeSingle();
  if (!ob) throw new Error("Investment not found.");
  await assertManager(d, userId, ob.offering_id);
  if (ob.investor_user_id === userId) throw new Error("You can't set your own accreditation.");
  const category = input.category.trim();
  if (category.length < 2) throw new Error("Choose the accredited-investor category first.");
  const { ACCREDITATION_QUESTION_KEY, basisFromAnswer, accreditationSetGuard, accreditationApprovalError, accreditationProofRequired } = await import("@/lib/accreditation-step");
  const basis = basisFromAnswer(category);
  if (!basis) throw new Error("That category doesn't map to an accreditation basis.");
  const { currentOfferingRequirements } = await import("@/lib/investor-onboarding.server");
  const { requirements, regType } = await currentOfferingRequirements(ob.offering_id);
  if (!regType) throw new Error("The fund exemption could not be verified.");
  if (!requirements.accreditationRequired) throw new Error("This fund doesn't require accreditation.");
  const profileId = ob.investment_profile_id as string | null;
  const { data: existingAcc } = profileId
    ? await d.from("profile_accreditations").select("id, status, evidence").eq("profile_id", profileId).eq("offering_id", ob.offering_id).maybeSingle()
    : { data: null };
  const guard = accreditationSetGuard({ currentApproved: existingAcc?.status === "approved", decision: input.decision });
  if (guard) throw new Error(guard);
  // Proof attached with this status: only accreditation files this person just added to this same
  // investment, still unreviewed. Originals are kept; nothing else is touched.
  const proofIds = [...new Set(input.proofDocumentIds ?? [])];
  if (proofIds.length) {
    const { data: proofs } = await d.from("investor_documents").select("id, onboarding_id, doc_kind, uploaded_by, review_status").in("id", proofIds);
    const ok = ((proofs ?? []) as any[]).filter((p) => p.onboarding_id === ob.id && p.doc_kind === "accreditation_proof" && p.uploaded_by === userId && (p.review_status ?? "new") === "new");
    if (ok.length !== proofIds.length) throw new Error("One of the attached proof files isn't part of this investment. Nothing was saved.");
  }
  let proofCount = proofIds.length;
  if (input.decision === "approved" && accreditationProofRequired(requirements.accreditationMethod) && proofCount === 0) {
    // Existing reviewed proof counts too; staff never need to upload a duplicate just to set the category.
    const [onboardingProofs, applicationProofs] = await Promise.all([
      d.from("investor_documents").select("id").eq("onboarding_id", ob.id).eq("doc_kind", "accreditation_proof").in("review_status", ["accepted", "approved"]).limit(1),
      ob.application_id
        ? d.from("accreditation_documents").select("id").eq("application_id", ob.application_id).limit(1)
        : Promise.resolve({ data: [], error: null }),
    ]);
    if (onboardingProofs.error || applicationProofs.error) throw new Error("Accreditation proof could not be checked. Please try again.");
    proofCount = (onboardingProofs.data ?? []).length + (applicationProofs.data ?? []).length;
  }
  const proofError = accreditationApprovalError({ method: requirements.accreditationMethod, decision: input.decision, proofCount });
  if (proofError) throw new Error(proofError);
  const now = new Date().toISOString();
  const status = input.decision === "approved" ? "approved" : "review";
  const previous = (ob.questionnaire_responses ?? {})[ACCREDITATION_QUESTION_KEY] ?? null;
  await d.from("investor_onboardings").update({ questionnaire_responses: { ...(ob.questionnaire_responses ?? {}), [ACCREDITATION_QUESTION_KEY]: category }, updated_at: now }).eq("id", ob.id);
  if (profileId) {
    const patch = input.decision === "approved"
      ? { status: "approved" as const, basis, verification_method: "reviewer_selection", verifier_kind: "reviewer", verified_at: now, expires_at: new Date(Date.now() + 90 * 86400000).toISOString(), updated_at: now }
      : { status: "pending" as const, basis, verification_method: "reviewer_selection", updated_at: now };
    const priorDocs = Array.isArray((existingAcc?.evidence as any)?.documents) ? (existingAcc!.evidence as any).documents : [];
    const evidence = { ...(existingAcc?.evidence ?? {}), ...(proofIds.length ? { documents: [...priorDocs, ...proofIds.map((id) => ({ id }))] } : {}), selection: { by: userId, at: now, category, notes: input.notes || null, proof_document_ids: proofIds } };
    const res = existingAcc
      ? await d.from("profile_accreditations").update({ ...patch, evidence }).eq("id", existingAcc.id)
      : await d.from("profile_accreditations").insert({ profile_id: profileId, offering_id: ob.offering_id, evidence, ...patch });
    if (res.error) throw new Error(res.error.message);
    await d.from("investment_profile_events").insert({ profile_id: profileId, actor_id: userId, event: "accreditation_status_set", detail: { category, previous_category: previous, decision: input.decision, notes: input.notes || null, onboarding_id: ob.id, proof_document_ids: proofIds } });
  }
  // Verified with proof: the attached copies are the reviewed evidence for this decision.
  // Under review: they stay awaiting review like any other uploaded proof.
  if (proofIds.length && input.decision === "approved") {
    const pr = await d.from("investor_documents").update({ review_status: "accepted", review_note: input.notes || "Proof for verified accreditation", reviewed_by: userId, reviewed_at: now })
      .in("id", proofIds).eq("review_status", "new");
    if (pr.error) throw new Error(pr.error.message);
  }
  if (ob.application_id) {
    const payload = {
      application_id: ob.application_id, reg_type: regType, method: basis,
      questionnaire: { source: "harmonious_selection", category, set_at: now },
      status, reviewer_id: userId, review_notes: input.notes || null,
      verified_at: input.decision === "approved" ? now : null, updated_at: now,
    };
    const { data: rec } = await d.from("accreditation_records").select("id").eq("application_id", ob.application_id).maybeSingle();
    const rres = rec ? await d.from("accreditation_records").update(payload).eq("id", rec.id) : await d.from("accreditation_records").insert(payload);
    if (rres.error) throw new Error(rres.error.message);
    const up = await d.from("investor_applications").update({ accreditation_status: status, updated_at: now }).eq("id", ob.application_id);
    if (up.error) throw new Error(up.error.message);
    await d.from("admin_notes").insert({ application_id: ob.application_id, author_id: userId, body: `[accreditation → ${status}] Category set to "${category}"${input.notes ? `. ${input.notes}` : ""}` });
  }
  try {
    await (await import("@/lib/investor-onboarding.server")).reconcileInvestmentReadiness(ob.id, { actorUserId: userId, trigger: "accreditation_status_set" } as any);
  } catch { /* readiness refresh never undoes the decision */ }
  return { ok: true, status };
}
