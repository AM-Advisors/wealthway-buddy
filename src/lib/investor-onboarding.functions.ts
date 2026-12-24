/**
 * Authenticated server-function surface for investor onboarding (Phase B).
 *
 * Every handler re-resolves authority inside the engine from the signed-in
 * user. Nothing trusts a role, fund id, profile id, amount or funding state
 * supplied by the browser.
 */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth, requireSupabaseAuthUnverified } from "@/lib/require-auth";

const engine = () => import("@/lib/investor-onboarding.server");

/** Run a mutation, then reconcile readiness for the affected investment (mutation completion trigger). */
async function reconciled<T>(onboardingId: string | null | undefined, userId: string, trigger: string, run: Promise<T>): Promise<T> {
  const out = await run;
  await (await engine()).reconcileAfter([onboardingId], { actorUserId: userId, trigger });
  return out;
}

const onboardingInput = z.object({ onboardingId: z.string().min(1) });

/** One owner of 25% or more; the full rules live in entity-owners.ts and are re-checked on the server. */
const ownerSchema = z.object({
  firstName: z.string().trim().max(100),
  lastName: z.string().trim().max(100),
  email: z.string().trim().max(255),
  phone: z.string().trim().max(40),
  ownershipPercent: z.union([z.number(), z.string().max(12)]),
  isSelf: z.boolean().optional(),
});

/** Public fund landing: launched offerings only, investor-facing fields only. */
export const getOfferingLanding = createServerFn({ method: "POST" })
  .validator(z.object({ slug: z.string().min(1) }).parse)
  .handler(async ({ data }) => (await engine()).offeringLanding(data.slug));

export const startOnboardingFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(z.object({ slugOrId: z.string().min(1), invitationToken: z.string().nullish() }).parse)
  .handler(async ({ data, context }) =>
    (await engine()).startOnboarding(context.userId, {
      slugOrId: data.slugOrId,
      invitationToken: data.invitationToken ?? null,
    }),
  );

export const myInvestmentsFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => (await engine()).myInvestments(context.userId));

export const eligibleProfilesFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => (await engine()).eligibleProfiles(context.userId));

export const onboardingDetailFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(onboardingInput.parse)
  .handler(async ({ data, context }) => (await engine()).onboardingDetail(context.userId, data.onboardingId));

export const chooseProfileFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(
    z.object({
      onboardingId: z.string().min(1),
      profileId: z.string().nullish(),
      create: z
        .object({
          profileType: z.string().min(1),
          displayLabel: z.string().min(1),
          legalName: z.string().nullish(),
          kyc: z.record(z.string(), z.string().max(500)).optional(),
          owners: z.array(ownerSchema).max(4).optional(),
          noOwnersOver25: z.boolean().optional(),
        })
        .optional(),
    }).parse,
  )
  .handler(async ({ data, context }) =>
    reconciled(data.onboardingId, context.userId, "chooseProfile", (await engine()).chooseProfile(context.userId, {
      onboardingId: data.onboardingId,
      profileId: data.profileId ?? null,
      ...(data.create ? { create: {
        profileType: data.create.profileType, displayLabel: data.create.displayLabel, legalName: data.create.legalName ?? null,
        ...(data.create.kyc ? { kyc: data.create.kyc } : {}),
        ...(data.create.owners ? { owners: data.create.owners.map((o) => ({ ...o, isSelf: o.isSelf === true })) } : {}),
        ...(data.create.noOwnersOver25 ? { noOwnersOver25: true } : {}),
      } } : {}),
    })),
  );

// ------------------------------------------------ owners of 25% or more
export const listEntityOwnersFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(onboardingInput.parse)
  .handler(async ({ data, context }) => (await engine()).listEntityOwners(context.userId, data.onboardingId));

export const addEntityOwnerFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(z.object({ onboardingId: z.string().min(1), owner: ownerSchema }).parse)
  .handler(async ({ data, context }) =>
    reconciled(data.onboardingId, context.userId, "entityOwnerAdded", (await engine()).addEntityOwner(context.userId, {
      onboardingId: data.onboardingId,
      owner: { ...data.owner, isSelf: data.owner.isSelf === true },
    })),
  );

export const resendEntityOwnerCheckFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(z.object({ onboardingId: z.string().min(1), relationshipId: z.string().uuid() }).parse)
  .handler(async ({ data, context }) => (await engine()).resendEntityOwnerCheck(context.userId, data));

export const confirmNoEntityOwnersFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(z.object({ onboardingId: z.string().min(1), none: z.boolean() }).parse)
  .handler(async ({ data, context }) =>
    reconciled(data.onboardingId, context.userId, "entityNoOwners", (await engine()).confirmNoEntityOwners(context.userId, data)),
  );

export const setInvestmentAmountFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(z.object({ onboardingId: z.string().min(1), amountCents: z.number().int() }).parse)
  .handler(async ({ data, context }) => reconciled(data.onboardingId, context.userId, "setInvestmentAmount", (await engine()).setInvestmentAmount(context.userId, data)));

export const saveQuestionnaireFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(
    z.object({
      onboardingId: z.string().min(1),
      answers: z.record(z.string(), z.any()),
      submit: z.boolean().optional(),
      signature: z.object({ signerName: z.string().min(2).max(120), agreed: z.boolean(), disclosureVersion: z.number().int() }).optional(),
    }).parse,
  )
  .handler(async ({ data, context }) =>
    reconciled(data.onboardingId, context.userId, "saveQuestionnaire", (await engine()).saveQuestionnaire(context.userId, {
      onboardingId: data.onboardingId,
      answers: data.answers,
      ...(data.submit === undefined ? {} : { submit: data.submit }),
      ...(data.signature === undefined ? {} : { signature: data.signature }),
    })),
  );

export const teamPrepareContextFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(onboardingInput.parse)
  .handler(async ({ data, context }) => (await engine()).teamPrepareContext(context.userId, data.onboardingId));

/** Manager, fund team or Harmonious fills in answers; the investor confirms them before signing. */
export const teamSaveInvestorAnswersFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(z.object({ onboardingId: z.string().min(1), answers: z.record(z.string(), z.string().max(2000)) }).parse)
  .handler(async ({ data, context }) => reconciled(data.onboardingId, context.userId, "teamSaveInvestorAnswers", (await engine()).teamSaveInvestorAnswers(context.userId, data)));

export const prepareSubscriptionDocumentsFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(onboardingInput.parse)
  .handler(async ({ data, context }) => {
    await (await import("@/lib/investor-extras.server")).assertFeesAccepted(context.userId, data.onboardingId);
    return reconciled(data.onboardingId, context.userId, "prepareSubscriptionDocuments", (await engine()).prepareSubscriptionDocuments(context.userId, data.onboardingId));
  });

export const recordSubscriptionSignatureFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(
    z.object({
      onboardingId: z.string().min(1),
      signerName: z.string().min(2).max(120),
      capacity: z.string().max(120).nullish(),
      agreed: z.boolean().optional(),
      disclosureVersion: z.number().optional(),
    }).parse,
  )
  .handler(async ({ data, context }) => {
    await (await import("@/lib/investor-extras.server")).assertFeesAccepted(context.userId, data.onboardingId);
    return reconciled(data.onboardingId, context.userId, "recordSubscriptionSignature", (await engine()).recordSubscriptionSignature(context.userId, {
      onboardingId: data.onboardingId,
      signerName: data.signerName,
      capacity: data.capacity ?? null,
      agreed: data.agreed,
      disclosureVersion: data.disclosureVersion,
    }));
  });

export const fundingInstructionsFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(onboardingInput.parse)
  .handler(async ({ data, context }) => (await engine()).fundingInstructions(context.userId, data.onboardingId));

const wireSentInput = onboardingInput.extend({
  sentOn: z.string().max(10).nullish(),
  amountCents: z.number().int().positive().max(1e13).nullish(),
  sendingBank: z.string().max(120).nullish(),
  reference: z.string().max(120).nullish(),
});

export const investorReportsFundsSentFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(wireSentInput.parse)
  .handler(async ({ data, context }) =>
    reconciled(data.onboardingId, context.userId, "investorReportsFundsSent", (await engine()).investorReportsFundsSent(context.userId, data.onboardingId, data)),
  );

export const investorFundingLedgerFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(onboardingInput.parse)
  .handler(async ({ data, context }) => (await engine()).investorFundingLedger(context.userId, data.onboardingId));

// ------------------------------------------------------ operations

export const reviewQueueFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(
    z
      .object({
        offeringId: z.string().nullish(),
        bucket: z.string().nullish(),
        investorUserId: z.string().nullish(),
        assignedTo: z.string().nullish(),
      })
      .parse,
  )
  .handler(async ({ data, context }) =>
    (await engine()).reviewQueue(context.userId, {
      offeringId: data.offeringId ?? null,
      bucket: data.bucket ?? null,
      investorUserId: data.investorUserId ?? null,
      assignedTo: data.assignedTo ?? null,
    }),
  );

export const reviewDetailFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(onboardingInput.parse)
  .handler(async ({ data, context }) => (await engine()).reviewDetail(context.userId, data.onboardingId));

export const approveToFundFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(
    z.object({ onboardingId: z.string().min(1), acceptedAmountCents: z.number().int().optional() }).parse,
  )
  .handler(async ({ data, context }) =>
    reconciled(data.onboardingId, context.userId, "approveToFund", (await engine()).approveToFund(context.userId, {
      onboardingId: data.onboardingId,
      ...(data.acceptedAmountCents === undefined ? {} : { acceptedAmountCents: data.acceptedAmountCents }),
    })),
  );

/** The fund's typed confirmation of a questionnaire-signed Subscription Agreement: countersignature and approval together. */
export const confirmQuestionnaireSubscriptionFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(z.object({ onboardingId: z.string().uuid(), signerName: z.string().trim().min(2).max(120), agreed: z.boolean() }).parse)
  .handler(async ({ data, context }) =>
    reconciled(data.onboardingId, context.userId, "fundConfirmedSubscription",
      (await import("@/lib/questionnaire-signed-copy.server")).confirmQuestionnaireSubscription((await import("@/integrations/supabase/client.server")).supabaseAdmin as any, context.userId, data)),
  );

export const setOnboardingStageFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(z.object({ onboardingId: z.string().min(1), stage: z.string().min(1) }).parse)
  .handler(async ({ data, context }) => reconciled(data.onboardingId, context.userId, "setOnboardingStage", (await engine()).setOnboardingStage(context.userId, data)));

export const assignOnboardingFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(z.object({ onboardingId: z.string().min(1), assignee: z.string().nullable() }).parse)
  .handler(async ({ data, context }) => (await engine()).assignOnboarding(context.userId, data));

export const raiseExceptionFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(
    z.object({
      onboardingId: z.string().min(1),
      type: z.string().min(1),
      severity: z.string().optional(),
      owner: z.string().optional(),
      detail: z.string().nullish(),
    }).parse,
  )
  .handler(async ({ data, context }) =>
    reconciled(data.onboardingId, context.userId, "raiseException", (await engine()).raiseException(context.userId, {
      onboardingId: data.onboardingId,
      type: data.type,
      ...(data.severity === undefined ? {} : { severity: data.severity }),
      ...(data.owner === undefined ? {} : { owner: data.owner }),
      detail: data.detail ?? null,
    })),
  );

export const resolveExceptionFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(z.object({ exceptionId: z.string().min(1), resolution: z.string().min(2) }).parse)
  .handler(async ({ data, context }) => {
    const out = await (await engine()).resolveException(context.userId, data);
    await (await engine()).reconcileForException(data.exceptionId, context.userId);
    return out;
  });

export const openExceptionsFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(onboardingInput.parse)
  .handler(async ({ data, context }) => (await engine()).listOpenExceptions(context.userId, data.onboardingId));

export const applyBankActivityFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(
    z.object({ bankTransactionId: z.string().min(1), onboardingId: z.string().nullish(), additionalDepositConfirmation: z.object({ receiptKey: z.string().min(1), currentCents: z.number().int().nonnegative(), depositCents: z.number().int().positive() }).nullish(), coverEarlierReceipt: z.object({ receiptKey: z.string().min(1), currentCents: z.number().int().nonnegative(), depositCents: z.number().int().positive() }).nullish() }).parse,
  )
  .handler(async ({ data, context }) => {
    const out = await (await engine()).applyBankActivity(context.userId, {
      bankTransactionId: data.bankTransactionId,
      onboardingId: data.onboardingId ?? null,
      requestHistoricalReview: true,
      additionalDepositConfirmation: data.additionalDepositConfirmation ?? null,
      coverEarlierReceipt: data.coverEarlierReceipt ?? null,
    });
    if (out.matched && data.onboardingId) await (await engine()).reconcileAfter([data.onboardingId], { actorUserId: context.userId, trigger: "applyBankActivity" });
    // An automatic match names its investment only in the result; reconcile that one too.
    const matchedId = (out as { onboardingId?: string }).onboardingId;
    if (out.matched && !data.onboardingId && matchedId) await (await engine()).reconcileAfter([matchedId], { actorUserId: context.userId, trigger: "applyBankActivity" });
    return out;
  });

export const recordManualReceiptFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(
    z.object({
      onboardingId: z.string().min(1),
      amountCents: z.number().int().positive(),
      receivedOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      reference: z.string().min(2).max(120),
      note: z.string().max(500).nullish(),
    }).parse,
  )
  .handler(async ({ data, context }) => reconciled(data.onboardingId, context.userId, "recordManualReceipt", (await engine()).recordManualReceipt(context.userId, data)));

export const recordedReceiptsFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(z.object({ onboardingId: z.string().uuid() }).parse)
  .handler(async ({ data, context }) => (await engine()).listRecordedReceipts(context.userId, data.onboardingId));

export const removeRecordedReceiptFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(z.object({ onboardingId: z.string().uuid(), receiptEventId: z.string().uuid(), reason: z.string().trim().min(5).max(500) }).parse)
  .handler(async ({ data, context }) => reconciled(data.onboardingId, context.userId, "removeRecordedReceipt", (await engine()).removeRecordedReceipt(context.userId, data)));

export const taggedDepositsFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(onboardingInput.parse)
  .handler(async ({ data, context }) => (await engine()).taggedDepositsFor(context.userId, data.onboardingId));

export const acceptSubscriptionFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(
    z.object({
      onboardingId: z.string().min(1),
      signerName: z.string().min(2),
      capacity: z.string().min(2),
    }).parse,
  )
  .handler(async ({ data, context }) => reconciled(data.onboardingId, context.userId, "acceptSubscription", (await engine()).acceptSubscription(context.userId, data)));

export const closeInvestmentFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(z.object({ onboardingId: z.string().min(1), closingDate: z.string().optional() }).parse)
  .handler(async ({ data, context }) =>
    reconciled(data.onboardingId, context.userId, "closeInvestment", (await engine()).closeInvestment(context.userId, {
      onboardingId: data.onboardingId,
      ...(data.closingDate === undefined ? {} : { closingDate: data.closingDate }),
    })),
  );

export const managerOnboardingBoardFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(z.object({ offeringId: z.string().nullish() }).parse)
  .handler(async ({ data, context }) =>
    (await engine()).managerOnboardingBoard(context.userId, data.offeringId ?? null),
  );

export const inviteInvestorFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(
    z.object({
      offeringId: z.string().min(1),
      email: z.string().trim().email(),
      name: z.string().nullish(),
      intendedAmountCents: z.number().int().nullish(),
      source: z.string().nullish(),
      expiresInDays: z.number().int().min(1).max(365).optional(),
    }).parse,
  )
  .handler(async ({ data, context }) =>
    (await engine()).inviteInvestor(context.userId, {
      offeringId: data.offeringId,
      email: data.email,
      name: data.name ?? null,
      intendedAmountCents: data.intendedAmountCents ?? null,
      source: data.source ?? null,
      ...(data.expiresInDays === undefined ? {} : { expiresInDays: data.expiresInDays }),
    }),
  );

export const startInvestmentVerificationFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(onboardingInput.parse)
  .handler(async ({ data, context }) => {
    const { getRequest } = await import("@tanstack/react-start/server");
    let origin = "https://app.harmonious.co";
    try {
      const url = getRequest()?.url;
      if (url) origin = new URL(url).origin;
    } catch {
      /* production origin */
    }
    return (await engine()).startInvestmentVerification(context.userId, data.onboardingId, origin, null, context.supabase);
  });

// ------------------------------------------- /onboard investor portal

export const claimOnboardInvitationFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuthUnverified])
  .validator(z.object({ reference: z.string().regex(/^[A-Za-z0-9]{16,64}$/) }).parse)
  .handler(async ({ data, context }) => (await engine()).claimOnboardInvitation(context.userId, data.reference));

export const onboardPortalDetailFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(onboardingInput.parse)
  .handler(async ({ data, context }) => (await engine()).onboardPortalDetail(context.userId, data.onboardingId));

/** For a non-investor who opened the investor's page: where their own view of it lives. */
export const onboardingViewerHomeFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(onboardingInput.parse)
  .handler(async ({ data, context }) => (await engine()).onboardingViewerHome(context.userId, data.onboardingId));

export const resendOnboardInvitationFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(z.object({ invitationId: z.string().uuid() }).parse)
  .handler(async ({ data, context }) => (await engine()).resendOnboardInvitation(context.userId, data.invitationId));

/** Didit session that returns the investor to this exact investment in the portal. */
export const startPortalVerificationFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(onboardingInput.parse)
  .handler(async ({ data, context }) => {
    const { getRequest } = await import("@tanstack/react-start/server");
    let origin = (await import("@/lib/app-origins")).CLIENT_ORIGIN_DEFAULT;
    try {
      const url = getRequest()?.url;
      if (url) origin = new URL(url).origin;
    } catch {
      /* production origin */
    }
    const { safeOnboardReturnPath } = await import("@/lib/onboard-portal-model");
    const returnPath = safeOnboardReturnPath(`/onboard/i/${data.onboardingId}`);
    return (await engine()).startInvestmentVerification(context.userId, data.onboardingId, origin, returnPath, context.supabase);
  });

// ------------------------------------------------ investment readiness
export const investmentReadinessFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(onboardingInput.parse)
  .handler(async ({ data, context }) => (await engine()).investmentReadiness(context.userId, data.onboardingId));

export const fundReadinessFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(z.object({ offeringId: z.string().uuid() }).parse)
  .handler(async ({ data, context }) => (await engine()).fundReadiness(context.userId, data.offeringId));

export const readinessQueueFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => (await engine()).readinessQueue(context.userId));

/** Harmonious staff (checked on the server): recount one fund's already-recorded money against current commitments. */
export const staffRecheckFundFundingFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((x: unknown) => z.object({ offeringId: z.string().uuid() }).parse(x))
  .handler(async ({ data, context }) => (await engine()).staffRecheckFundFunding(context.userId, data.offeringId));

/** Explicitly authorized Harmonious-staff reconciliation for one investment (audited via readiness history). */
export const staffReconcileReadinessFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(onboardingInput.parse)
  .handler(async ({ data, context }) => (await engine()).staffReconcileReadiness(context.userId, data.onboardingId));
