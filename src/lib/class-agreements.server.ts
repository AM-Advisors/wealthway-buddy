/**
 * Per-class subscription agreements for an investor in more than one class.
 * Callers pass the signed-in user; every action re-checks the exact investment
 * (investor, that fund's manager or Harmonious staff). A signed agreement is
 * never rewritten: a changed amount gets a new agreement and the old one is kept.
 */
import {
  CLASS_FUND_STATEMENT,
  CLASS_INVESTOR_STATEMENT,
  CLASS_SIGNING_METHOD,
  classAgreementLines,
  classSendCheck,
  classSigningApplies,
  classSigningComplete,
  fundSignCompletesAll,
  parseClassSigningMode,
  type ClassAgreementLine,
  type ClassAgreementRow,
} from "@/lib/class-agreements";
import { splitInSync, type ClassPart } from "@/lib/class-split";
import { investmentAmountCents } from "@/lib/investment-amounts";
import { usdCents } from "@/lib/subscription-commitment";

const COLUMNS =
  "id, onboarding_id, class_key, class_name, amount_cents, agreement_document_id, agreement_title, agreement_version, status, sent_at, signer_name, signed_at, signer_statement, fund_signer_name, fund_signed_at, fund_signer_role, fund_statement";
const toRow = (r: any): ClassAgreementRow => ({
  id: String(r.id),
  classKey: String(r.class_key),
  className: String(r.class_name),
  amountCents: Number(r.amount_cents),
  status: String(r.status),
  sentAt: r.sent_at ?? null,
  signedAt: r.signed_at ?? null,
  signerName: r.signer_name ?? null,
  fundSignedAt: r.fund_signed_at ?? null,
  fundSignerName: r.fund_signer_name ?? null,
});
const day = (iso: unknown) =>
  typeof iso === "string" && Number.isFinite(Date.parse(iso))
    ? new Date(iso).toLocaleDateString("en-US", {
        timeZone: "America/Chicago",
        year: "numeric",
        month: "long",
        day: "numeric",
      })
    : "Not recorded";

async function agreementRows(db: any, onboardingId: string): Promise<any[]> {
  const { data, error } = await db
    .from("investment_class_agreements")
    .select(COLUMNS)
    .eq("onboarding_id", onboardingId)
    .order("created_at")
    .limit(200);
  if (error) throw new Error("The class agreements could not be loaded. Please try again.");
  return (data ?? []) as any[];
}

async function classNames(db: any, offeringId: string): Promise<Map<string, string>> {
  const { data: setup } = await db
    .from("fund_setups")
    .select("id")
    .eq("offering_id", offeringId)
    .maybeSingle();
  const { data: approved } = setup
    ? await db
        .from("fund_economics_versions")
        .select("classes")
        .eq("setup_id", setup.id)
        .eq("status", "approved")
        .maybeSingle()
    : { data: null };
  return new Map(
    ((approved?.classes ?? []) as any[]).map((c) => [String(c.key), String(c.name ?? c.key)]),
  );
}

async function linesFor(
  db: any,
  row: any,
): Promise<{ parts: ClassPart[]; lines: ClassAgreementLine[]; addsUp: boolean; raw: any[] }> {
  const { liveClassSplit } = await import("@/lib/class-split.server");
  const [parts, raw, names] = await Promise.all([
    liveClassSplit(row.id),
    agreementRows(db, row.id),
    classNames(db, row.offering_id),
  ]);
  return {
    parts,
    raw,
    addsUp: splitInSync(parts, investmentAmountCents(row)),
    lines: classAgreementLines(parts, raw.map(toRow), (k) => names.get(k) ?? k),
  };
}

/**
 * For the Sign step. Reads nothing unless the fund chose per-class signing (or this investment was
 * submitted that way), so every other investment costs no extra query.
 */
export async function classSigningFacts(
  db: any,
  row: any,
  offering: any,
): Promise<{
  applies: boolean;
  complete: boolean;
  signatures: { signer_name: string; signed_at: string }[];
}> {
  const none = { applies: false, complete: false, signatures: [] };
  const snap = row.executed_snapshot as Record<string, unknown> | null;
  const submittedThisWay = Boolean(
    snap && typeof snap === "object" && snap["signingMethod"] === CLASS_SIGNING_METHOD,
  );
  if (
    !submittedThisWay &&
    (snap ||
      parseClassSigningMode(offering?.class_signing_mode) !== "per_class" ||
      !offering?.has_multiple_classes)
  )
    return none;
  const { parts, lines, addsUp } = await linesFor(db, row);
  if (
    !classSigningApplies({
      mode: offering?.class_signing_mode,
      hasMultipleClasses: Boolean(offering?.has_multiple_classes),
      partCount: parts.length,
      snapshot: snap,
    })
  )
    return none;
  const signatures = lines
    .filter((l) => l.agreement?.signedAt && l.agreement.signerName)
    .map((l) => ({
      signer_name: String(l.agreement!.signerName),
      signed_at: String(l.agreement!.signedAt),
    }));
  // A submitted investment keeps its signature; a later change of an amount is handled with a new class agreement.
  return {
    applies: true,
    complete: submittedThisWay || (addsUp && classSigningComplete(lines)),
    signatures,
  };
}

type Access = {
  row: any;
  role: "staff" | "investor" | "manager";
  actor: { userId: string; isStaff: boolean };
};
const access = async (userId: string, onboardingId: string): Promise<Access> =>
  (await (
    await import("@/lib/investor-onboarding.server")
  ).assertOnboardingAccess(userId, onboardingId)) as Access;
const available = (row: any) => {
  if (row.removed_at || row.merged_into_onboarding_id)
    throw new Error("This investment is no longer available.");
};
const event = (db: any, row: any, name: string, a: Access, detail: Record<string, unknown>) =>
  db
    .from("investor_onboarding_events")
    .insert({
      onboarding_id: row.id,
      offering_id: row.offering_id,
      event: name,
      actor_user_id: a.actor.userId,
      actor_role: a.role === "staff" ? "harmonious" : a.role,
      detail,
    })
    .then(
      () => null,
      () => null,
    );

export async function classAgreementsView(db: any, userId: string, onboardingId: string) {
  const a = await access(userId, onboardingId);
  const { row, role } = a;
  const { data: offering } = await db
    .from("offerings")
    .select("class_signing_mode, has_multiple_classes")
    .eq("id", row.offering_id)
    .maybeSingle();
  const mode = parseClassSigningMode(offering?.class_signing_mode);
  const { parts, lines, addsUp, raw } = await linesFor(db, row);
  const perClass = mode === "per_class" && Boolean(offering?.has_multiple_classes);
  const hasAny = raw.some((r) => r.status === "sent" || r.status === "signed");
  // Nothing to show for an investment in one class, or when the fund signs once and no class agreement exists.
  if (parts.length < 2 || (!perClass && !hasAny)) return { show: false as const };
  const { subscriptionAgreementFor } = await import("@/lib/subscription-commitment.server");
  const agreement = await subscriptionAgreementFor(db, row.offering_id);
  const title = agreement?.title ?? "Subscription Agreement";
  const team = role !== "investor";
  const own = row.investor_user_id === userId;
  let paperCopies = 0;
  if (team) {
    const { count } = await db
      .from("prior_signed_documents")
      .select("id", { count: "exact", head: true })
      .eq("onboarding_id", row.id);
    paperCopies = Number(count ?? 0);
  }
  return {
    show: true as const,
    perClass,
    addsUp,
    agreementTitle: title,
    agreementReady: Boolean(agreement),
    paperCopies,
    canSend: team && perClass && !row.removed_at,
    lines: lines
      // Investors see a class once its agreement has been sent to them.
      .filter((l) => team || l.agreement)
      .map((l) => ({
        classKey: l.classKey,
        className: l.className,
        amountCents: l.amountCents,
        state: l.state,
        agreementId: l.agreement?.id ?? null,
        sentAt: l.agreement?.sentAt ?? null,
        signedAt: l.agreement?.signedAt ?? null,
        signerName: l.agreement?.signerName ?? null,
        fundSignedAt: l.agreement?.fundSignedAt ?? null,
        fundSignerName: l.agreement?.fundSignerName ?? null,
        agreementAmountCents: l.agreement?.amountCents ?? null,
        canSign: own && l.state === "sent",
        canFundSign: team && !own && l.state === "signed",
        canWithdraw: team && l.agreement?.status === "sent",
        investorStatement: CLASS_INVESTOR_STATEMENT(
          String(raw.find((r) => String(r.id) === l.agreement?.id)?.agreement_title ?? title),
          l.className,
          usdCents(l.amountCents),
        ),
        fundStatement: CLASS_FUND_STATEMENT(title, l.className, usdCents(l.amountCents)),
      })),
  };
}

async function investorContact(db: any, row: any): Promise<{ email: string | null; name: string }> {
  const [{ data: profile }, { data: person }] = await Promise.all([
    row.investor_user_id
      ? db
          .from("profiles")
          .select("email, legal_name")
          .eq("user_id", row.investor_user_id)
          .maybeSingle()
      : Promise.resolve({ data: null }),
    row.person_id
      ? db
          .from("persons")
          .select("email, legal_first_name, legal_last_name")
          .eq("id", row.person_id)
          .maybeSingle()
      : Promise.resolve({ data: null }),
  ]);
  const name =
    [person?.legal_first_name, person?.legal_last_name].filter(Boolean).join(" ") ||
    String(profile?.legal_name ?? "");
  return {
    email: String(profile?.email ?? person?.email ?? "").trim() || null,
    name: name || "there",
  };
}

/** Sends one class's agreement to the investor. The record is kept even when the email does not go out. */
export async function sendClassAgreement(
  db: any,
  userId: string,
  input: { onboardingId: string; classKey: string },
) {
  const a = await access(userId, input.onboardingId);
  const { row, role } = a;
  if (role === "investor" || row.investor_user_id === userId)
    throw new Error("Only the fund's managers or Harmonious can send a class agreement.");
  available(row);
  if (["declined", "cancelled"].includes(String(row.stage)))
    throw new Error("This investment is no longer open.");
  const { data: offering } = await db
    .from("offerings")
    .select("class_signing_mode, has_multiple_classes")
    .eq("id", row.offering_id)
    .maybeSingle();
  if (
    parseClassSigningMode(offering?.class_signing_mode) !== "per_class" ||
    !offering?.has_multiple_classes
  )
    throw new Error(
      "This fund signs one agreement for the whole investment. Change the choice on the fund's Documents page to send an agreement for each class.",
    );
  const { lines, addsUp } = await linesFor(db, row);
  const line = lines.find((l) => l.classKey === input.classKey);
  const check = classSendCheck(line, addsUp);
  if (!check.ok) throw new Error(check.error);
  const { subscriptionAgreementFor } = await import("@/lib/subscription-commitment.server");
  const agreement = await subscriptionAgreementFor(db, row.offering_id);
  if (!agreement)
    throw new Error(
      "Add the fund's Subscription Agreement under Documents before sending a class agreement.",
    );
  const contact = await investorContact(db, row);
  if (!contact.email)
    throw new Error("This investor has no email address yet. Add one to their record first.");

  const now = new Date().toISOString();
  let id = line!.agreement?.id ?? null;
  if (check.replace === "withdraw" || check.replace === "replace") {
    const { error } = await db
      .from("investment_class_agreements")
      .update({
        status: check.replace === "replace" ? "replaced" : "withdrawn",
        ended_at: now,
        ended_by: userId,
        ended_reason: "The amount in this class changed.",
      })
      .eq("id", id)
      .eq("status", check.replace === "replace" ? "signed" : "sent");
    if (error) throw new Error("The earlier agreement could not be closed. Please try again.");
    id = null;
  }
  if (!id) {
    const { data: created, error } = await db
      .from("investment_class_agreements")
      .insert({
        onboarding_id: row.id,
        offering_id: row.offering_id,
        class_key: line!.classKey,
        class_name: line!.className,
        amount_cents: line!.amountCents,
        agreement_document_id: agreement.id,
        agreement_title: agreement.title,
        agreement_version: agreement.version,
        sent_by: userId,
      })
      .select("id")
      .single();
    // The unique live index makes a second send at the same moment land on the first record.
    if (error || !created)
      throw new Error("This class's agreement was just sent by someone else. Refresh to see it.");
    id = String(created.id);
  }
  await event(db, row, "class_agreement_sent", a, {
    agreementId: id,
    classKey: line!.classKey,
    amountCents: line!.amountCents,
    again: check.replace === "resend",
  });

  let emailed = true;
  let emailProblem: string | null = null;
  try {
    const { sendSigningReminder } = await import("@/lib/signing-reminder.server");
    await sendSigningReminder(userId, {
      offeringId: row.offering_id,
      reminderKey: `class-agreement:${id}`,
      documentTitle: `${agreement.title} for ${line!.className}`,
      recipientEmail: contact.email,
      recipientName: contact.name,
      recipientUserId: row.investor_user_id ?? null,
      path: `/investment/${row.id}?tab=documents`,
      steps: [
        `Open your investment and find ${line!.className} (${usdCents(line!.amountCents)})`,
        "Read the agreement",
        "Tick the box, type your full legal name and sign",
      ],
    });
  } catch (e) {
    emailed = false;
    emailProblem =
      e instanceof Error && /24 hours/.test(e.message)
        ? "An email for this agreement already went out in the last 24 hours, so another was not sent."
        : "The email could not be sent. The agreement is still waiting on the investor's page.";
  }
  await db
    .from("investment_class_agreements")
    .update({ email_delivered: emailed })
    .eq("id", id)
    .then(
      () => null,
      () => null,
    );
  return { ok: true, emailed, emailProblem };
}

/** The investor signs one class's agreement: tick, typed legal name, for the amount shown. */
export async function signClassAgreement(
  db: any,
  userId: string,
  input: { agreementId: string; signerName: string; agreed: boolean },
) {
  const { data: ag } = await db
    .from("investment_class_agreements")
    .select(COLUMNS)
    .eq("id", input.agreementId)
    .maybeSingle();
  if (!ag) throw new Error("That agreement was not found.");
  const a = await access(userId, String(ag.onboarding_id));
  const { row } = a;
  if (row.investor_user_id !== userId)
    throw new Error("Only the investor can sign their own agreement.");
  available(row);
  if (["declined", "cancelled"].includes(String(row.stage)))
    throw new Error("This investment is no longer open.");
  if (input.agreed !== true) throw new Error("Tick the box to agree before you sign.");
  const signerName = input.signerName.trim().slice(0, 120);
  if (signerName.length < 2) throw new Error("Type your full legal name to sign.");
  const { lines, addsUp } = await linesFor(db, row);
  const line = lines.find((l) => l.agreement?.id === String(ag.id));
  if (!line || !addsUp || line.state === "amount_changed")
    throw new Error(
      "The amount in this class changed after the agreement was sent. A new agreement will be sent to you.",
    );
  if (line.state !== "sent") return { signed: true, already: true, onboardingId: String(row.id) };
  // Same identity rule as every investor signature.
  await (
    await import("@/lib/investor-onboarding.server")
  ).assertOnboardingSigningVerification(row.id);
  const statement = CLASS_INVESTOR_STATEMENT(
    String(ag.agreement_title),
    String(ag.class_name),
    usdCents(Number(ag.amount_cents)),
  );
  const { data: saved, error } = await db
    .from("investment_class_agreements")
    .update({
      status: "signed",
      signer_name: signerName,
      signed_at: new Date().toISOString(),
      signed_by_user_id: userId,
      signer_statement: statement,
    })
    .eq("id", ag.id)
    .eq("status", "sent")
    .select("id")
    .maybeSingle();
  if (error) throw new Error("Your signature could not be saved. Please try again.");
  if (saved)
    await event(db, row, "class_agreement_signed", a, {
      agreementId: ag.id,
      classKey: ag.class_key,
      amountCents: Number(ag.amount_cents),
    });
  return { signed: true, already: !saved, onboardingId: String(row.id) };
}

/** The fund signs back one class. Signing the last class is also the approval, with the usual checks. */
export async function fundSignClassAgreement(
  db: any,
  userId: string,
  input: { agreementId: string; signerName: string; agreed: boolean },
) {
  const { data: ag } = await db
    .from("investment_class_agreements")
    .select(COLUMNS)
    .eq("id", input.agreementId)
    .maybeSingle();
  if (!ag) throw new Error("That agreement was not found.");
  const a = await access(userId, String(ag.onboarding_id));
  const { row, role, actor } = a;
  if (role === "investor" || row.investor_user_id === userId)
    throw new Error("Someone else at the fund must sign for your own subscription.");
  available(row);
  if (input.agreed !== true) throw new Error("Tick the box to confirm before you sign.");
  const signerName = input.signerName.trim().slice(0, 120);
  if (signerName.length < 2) throw new Error("Type your full name to sign.");
  const { lines } = await linesFor(db, row);
  const line = lines.find((l) => l.agreement?.id === String(ag.id));
  if (!line) throw new Error("This agreement is no longer current.");
  if (line.state === "fully_signed")
    return { signed: true, already: true, approved: false, onboardingId: String(row.id) };
  if (line.state !== "signed")
    throw new Error(
      "The investor has not signed this class's agreement for its current amount yet.",
    );
  let approved = false;
  if (fundSignCompletesAll(lines, line.classKey) && !row.approved_to_fund_at) {
    await (
      await import("@/lib/investor-onboarding.server")
    ).approveToFund(userId, { onboardingId: row.id });
    approved = true;
  }
  const { data: saved, error } = await db
    .from("investment_class_agreements")
    .update({
      fund_signer_name: signerName,
      fund_signed_at: new Date().toISOString(),
      fund_signed_by: userId,
      fund_signer_role: actor.isStaff ? "harmonious" : "fund_manager",
      fund_statement: CLASS_FUND_STATEMENT(
        String(ag.agreement_title),
        String(ag.class_name),
        usdCents(Number(ag.amount_cents)),
      ),
    })
    .eq("id", ag.id)
    .eq("status", "signed")
    .is("fund_signed_at", null)
    .select("id")
    .maybeSingle();
  if (error) throw new Error("The fund's signature could not be saved. Please try again.");
  if (saved)
    await event(db, row, "class_agreement_fund_signed", a, {
      agreementId: ag.id,
      classKey: ag.class_key,
      approved,
    });
  return { signed: true, already: !saved, approved, onboardingId: String(row.id) };
}

/** Takes back an agreement the investor has not signed yet. A signed one is never withdrawn. */
export async function withdrawClassAgreement(
  db: any,
  userId: string,
  input: { agreementId: string; reason: string },
) {
  const { data: ag } = await db
    .from("investment_class_agreements")
    .select("id, onboarding_id, class_key, status")
    .eq("id", input.agreementId)
    .maybeSingle();
  if (!ag) throw new Error("That agreement was not found.");
  const a = await access(userId, String(ag.onboarding_id));
  if (a.role === "investor" || a.row.investor_user_id === userId)
    throw new Error("Only the fund's managers or Harmonious can take back a class agreement.");
  const reason = input.reason.trim().slice(0, 500);
  if (reason.length < 3) throw new Error("Write a short reason for taking this agreement back.");
  if (ag.status !== "sent")
    throw new Error("Only an agreement the investor has not signed yet can be taken back.");
  const { data: saved, error } = await db
    .from("investment_class_agreements")
    .update({
      status: "withdrawn",
      ended_at: new Date().toISOString(),
      ended_by: userId,
      ended_reason: reason,
    })
    .eq("id", ag.id)
    .eq("status", "sent")
    .select("id")
    .maybeSingle();
  if (error || !saved) throw new Error("This agreement changed. Refresh and try again.");
  await event(db, a.row, "class_agreement_withdrawn", a, {
    agreementId: ag.id,
    classKey: ag.class_key,
  });
  return { ok: true };
}

/** The agreement for one class: the fund's agreement (when it is a PDF) followed by the class page and its signatures. */
export async function classAgreementCopy(db: any, userId: string, agreementId: string) {
  const { data: ag } = await db
    .from("investment_class_agreements")
    .select(COLUMNS)
    .eq("id", agreementId)
    .maybeSingle();
  if (!ag) throw new Error("That agreement was not found.");
  const a = await access(userId, String(ag.onboarding_id));
  const { row } = a;
  if (ag.status === "withdrawn") throw new Error("This agreement was taken back.");
  const { investmentNames, storeRecordCopy } = await import("@/lib/subscription-commitment.server");
  const names = await investmentNames(db, row);
  let agreementPdf: Uint8Array | null = null;
  if (ag.agreement_document_id) {
    try {
      const { investmentDocumentSource } = await import("@/lib/investment-document-source.server");
      const source = await investmentDocumentSource(
        db,
        String(ag.agreement_document_id),
        row.application_id ?? null,
      );
      const b = source.bytes as Uint8Array | null;
      if (b && b[0] === 0x25 && b[1] === 0x50 && b[2] === 0x44 && b[3] === 0x46) agreementPdf = b;
    } catch {
      agreementPdf = null;
    }
  }
  const title = String(ag.agreement_title);
  const version = ag.agreement_version != null ? ` · Version ${ag.agreement_version}` : "";
  const { buildRecordPdf } = await import("@/lib/record-pdf");
  const bytes = await buildRecordPdf({
    appendTo: agreementPdf,
    title: ag.signed_at ? "Signature record" : "Class and amount",
    subtitle: `${title} · ${names.fund}${version}`,
    sections: [
      { heading: "Investor", lines: [names.investor] },
      {
        heading: "Class and amount",
        lines: [
          `Class: ${ag.class_name}`,
          `Amount in this class: ${usdCents(Number(ag.amount_cents))}`,
          "This agreement covers only this class. Each other class has its own agreement.",
        ],
      },
      {
        heading: "Investor signature",
        lines: ag.signed_at
          ? [
              `Signed by: ${ag.signer_name}`,
              `Signed on: ${day(ag.signed_at)}`,
              "How: ticked to agree and typed full legal name on the investment page.",
              String(ag.signer_statement ?? ""),
            ].filter(Boolean)
          : ["Not yet signed by the investor."],
      },
      {
        heading: "Fund signature",
        lines: ag.fund_signed_at
          ? [
              `Signed by: ${ag.fund_signer_name}`,
              `Signed on: ${day(ag.fund_signed_at)}`,
              ag.fund_signer_role === "harmonious"
                ? "Signed by Harmonious as the fund's administrator."
                : "Signed for the fund by its manager.",
              String(ag.fund_statement ?? ""),
            ].filter(Boolean)
          : ["Not yet signed for the fund."],
      },
      ...(ag.status === "replaced"
        ? [
            {
              heading: "About this copy",
              lines: [
                "The amount in this class changed later. This copy is kept as it was signed, and a new agreement covers the new amount.",
              ],
            },
          ]
        : []),
      ...(agreementPdf
        ? []
        : [
            {
              heading: "Where the agreement is",
              lines: [`This page belongs to ${title}, which is in the fund's documents.`],
            },
          ]),
    ],
    footer: `${title} · ${ag.class_name} · ${names.fund}`,
  });
  const stage = ag.fund_signed_at ? "fully-signed" : ag.signed_at ? "signed" : "to-sign";
  return storeRecordCopy(db, `class-agreements/${row.id}/${ag.id}-${stage}.pdf`, bytes);
}
