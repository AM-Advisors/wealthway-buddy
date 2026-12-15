/**
 * Append-only commitment history beside the Subscription Agreement. Callers
 * authorize the exact investment first. The signed copy and the executed
 * snapshot are never rewritten here.
 */
import { investmentAmountCents } from "@/lib/investment-amounts";
import { isSubscriptionAgreementCategory, usdCents, type CommitmentUpdateView } from "@/lib/subscription-commitment";

export async function subscriptionAgreementFor(db: any, offeringId: string): Promise<{ id: string; title: string; version: number | null } | null> {
  const { data } = await db.from("offering_documents").select("id, title, doc_type, document_category, active_version, current_version, removed_at").eq("offering_id", offeringId).order("sort_order");
  const d = ((data ?? []) as any[]).find((x) => !x.removed_at && isSubscriptionAgreementCategory(x.document_category ?? x.doc_type));
  return d ? { id: String(d.id), title: String(d.title ?? "Subscription Agreement"), version: (d.active_version ?? d.current_version ?? null) as number | null } : null;
}

/** Records one change of the amount that counts. Returns whether an unsigned request with the old amount is still out. */
export async function recordCommitmentUpdate(db: any, input: { before: any; after: any; reason?: string | null | undefined; actorUserId: string | null; source: "staff_edit" | "manager_edit" | "approved_edit" }) {
  const previous = investmentAmountCents(input.before);
  const next = investmentAmountCents(input.after);
  if (next == null || previous === next) return { recorded: false, requestOut: false };
  const row = input.before;
  const agreement = await subscriptionAgreementFor(db, row.offering_id);
  let signed = Boolean(row.executed_snapshot);
  let requestOut = false;
  if (agreement && row.application_id) {
    const { data: sigs } = await db.from("document_signatures").select("provider_sent_at, provider_completed_at, signed_at, cancelled_at, superseded_by")
      .eq("application_id", row.application_id).eq("offering_document_id", agreement.id);
    const live = ((sigs ?? []) as any[]).filter((s) => !s.cancelled_at && !s.superseded_by);
    signed = signed || live.some((s) => s.provider_completed_at || s.signed_at);
    requestOut = !signed && live.some((s) => s.provider_sent_at);
  }
  const { error } = await db.from("subscription_commitment_updates").insert({
    onboarding_id: row.id, offering_id: row.offering_id, agreement_document_id: agreement?.id ?? null, agreement_title: agreement?.title ?? null,
    agreement_version: row.document_template_version ?? agreement?.version ?? null, agreement_signed: signed,
    previous_amount_cents: previous, new_amount_cents: next, reason: String(input.reason ?? "").trim().slice(0, 500) || null,
    source: input.source, actor_user_id: input.actorUserId,
  });
  if (error) throw new Error("The amount was saved, but the Subscription Agreement record could not be updated. Please try again.");
  return { recorded: true, requestOut };
}

export async function listCommitmentUpdates(db: any, onboardingId: string): Promise<CommitmentUpdateView[]> {
  const { data, error } = await db.from("subscription_commitment_updates")
    .select("id, previous_amount_cents, new_amount_cents, created_at, agreement_title, agreement_signed, reason")
    .eq("onboarding_id", onboardingId).order("created_at", { ascending: false }).limit(100);
  if (error) throw new Error("Commitment updates could not be loaded. Please try again.");
  return ((data ?? []) as any[]).map((u) => ({
    id: String(u.id), previousCents: u.previous_amount_cents == null ? null : Number(u.previous_amount_cents), newCents: Number(u.new_amount_cents),
    at: String(u.created_at), agreementTitle: (u.agreement_title ?? null) as string | null, agreementSigned: Boolean(u.agreement_signed), reason: (u.reason ?? null) as string | null,
  }));
}

export async function investmentNames(db: any, row: any): Promise<{ fund: string; investor: string }> {
  const [{ data: off }, { data: profile }] = await Promise.all([
    db.from("offerings").select("name, legal_entity_name").eq("id", row.offering_id).maybeSingle(),
    row.investment_profile_id ? db.from("investment_profiles").select("legal_name, display_label").eq("id", row.investment_profile_id).maybeSingle() : Promise.resolve({ data: null }),
  ]);
  const snap = (row.executed_snapshot ?? {}) as Record<string, unknown>;
  return {
    fund: String(off?.legal_entity_name ?? off?.name ?? "Fund"),
    investor: String(profile?.legal_name ?? profile?.display_label ?? snap["profileLegalName"] ?? snap["signerName"] ?? "Investor"),
  };
}

async function storeAndLink(db: any, path: string, bytes: Uint8Array): Promise<{ url: string }> {
  const up = await db.storage.from("signed-documents").upload(path, bytes, { contentType: "application/pdf", upsert: true });
  if (up.error) throw new Error("The copy could not be prepared. Please try again.");
  const link = await db.storage.from("signed-documents").createSignedUrl(path, 300, { download: true });
  if (link.error || !link.data?.signedUrl) throw new Error("The copy could not be opened. Please try again.");
  return { url: link.data.signedUrl as string };
}
export { storeAndLink as storeRecordCopy };

/** One-page notice for a single commitment change. `showReason` only for the fund team. */
export async function commitmentUpdateCopy(db: any, row: any, updateId: string, showReason: boolean) {
  const update = (await listCommitmentUpdates(db, row.id)).find((u) => u.id === updateId);
  if (!update) throw new Error("That commitment update is not part of this investment.");
  if (!showReason && !update.agreementSigned) throw new Error("That commitment update is not available.");
  const names = await investmentNames(db, row);
  const { buildRecordPdf } = await import("@/lib/record-pdf");
  const when = new Date(update.at).toLocaleDateString("en-US", { timeZone: "America/Chicago", year: "numeric", month: "long", day: "numeric" });
  const bytes = await buildRecordPdf({
    title: "Commitment update",
    subtitle: `${names.fund} · ${update.agreementTitle ?? "Subscription Agreement"}`,
    sections: [
      { heading: "Investor", lines: [names.investor] },
      { heading: "Change", lines: [`Commitment before: ${usdCents(update.previousCents)}`, `Commitment now: ${usdCents(update.newCents)}`, `Recorded: ${when}`, "Recorded by: Harmonious"] },
      ...(showReason && update.reason ? [{ heading: "Reason", lines: [update.reason] }] : []),
      { heading: "About this notice", lines: [
        update.agreementSigned
          ? "This notice is kept with the signed Subscription Agreement for this investment. The signed agreement itself is unchanged and remains on file as signed."
          : "This change was recorded before the Subscription Agreement was signed. The agreement is prepared with the current commitment.",
        "This notice records a change to the commitment amount only. It does not record money received or paid.",
      ] },
    ],
    footer: `Commitment update · ${names.fund}`,
  });
  return storeAndLink(db, `commitment-updates/${row.id}/${update.id}.pdf`, bytes);
}
