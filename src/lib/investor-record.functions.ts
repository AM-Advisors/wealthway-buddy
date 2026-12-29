import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/lib/require-auth";

const srv = () => import("@/lib/investor-record.server");
const uuid = z.string().uuid();
const str = z.string().max(500).nullable().optional();
const cents = z.number().int().nonnegative().max(1e14).nullable().optional();

const person = z.object({
  firstName: z.string().max(120).optional(), middleName: str, lastName: z.string().max(120).optional(), preferredName: str,
  email: z.string().max(254).optional(), phone: str, dateOfBirth: str, citizenship: str,
  addressLine1: str, addressLine2: str, city: str, region: str, postalCode: str, country: str,
  mailingAddress: z.record(z.string(), z.string().max(300)).nullable().optional(),
});
const details = z.record(z.string(), z.union([z.string().max(500), z.number(), z.boolean(), z.null()])).optional();
const investment = z.object({
  amountCents: cents, commitmentCents: cents, acceptedCents: cents, investmentDate: str, unitCount: z.number().nonnegative().nullable().optional(),
  sourceReferral: str, managerNotes: z.string().max(4000).nullable().optional(), internalNotes: z.string().max(4000).nullable().optional(),
});
const related = z.array(z.object({ firstName: z.string().max(120), lastName: z.string().max(120), email: str, role: z.string().max(40), ownershipPercent: z.number().min(0).max(100).nullable().optional(), isSigner: z.boolean().optional() })).max(20);

export const searchInvestorsFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .validator(z.object({ offeringId: uuid, email: str, name: str, entityName: str }).parse)
  .handler(async ({ data, context }) => (await srv()).searchInvestors(context.userId, data as any));

export const createInvestorFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .validator(z.object({
    offeringId: uuid, personId: uuid.nullable().optional(), profileId: uuid.nullable().optional(), confirmedNew: z.boolean().optional(),
    person, profile: z.object({ type: z.string().max(40), subType: str, legalName: str, details }), investment, related: related.optional(),
    taxId: z.string().regex(/^\d{9}$/, "The SSN / Tax ID must be 9 digits.").nullable().optional(),
    contact: z.object({ firstName: str, lastName: str, email: z.string().max(254).nullable().optional(), relationship: z.string().max(40).nullable().optional() }).nullable().optional(),
    confirmedProfileMismatch: z.boolean().optional(),
    withoutEmail: z.boolean().optional(),
    helper: z.object({ fullName: z.string().min(1).max(160), email: z.string().trim().email().max(254) }).nullable().optional(),
  }).parse)
  .handler(async ({ data, context }) => (await srv()).createInvestorAndInvite(context.userId, data as any));

export const updateInvestorRecordFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .validator(z.object({ onboardingId: uuid, person: person.optional(), profile: z.object({ legalName: str, details, phone: str, addressLine1: str, addressLine2: str, city: str, region: str, postalCode: str, country: str }).optional(), investment: investment.optional(), taxId: z.string().regex(/^\d{9}$/, "The tax ID must be 9 digits.").nullable().optional(), taxIdType: z.enum(["ssn", "itin", "ein"]).optional(), changeTaxIdType: z.boolean().optional(), taxIdTypeReason: z.string().max(500).nullable().optional(), reason: z.string().trim().max(500).nullable().optional() }).parse)
  .handler(async ({ data, context }) => (await import("@/lib/record-locks.server")).lockedSave("investor", context as any, data, async () => (await srv()).updateInvestorRecord(context.userId, data as any)));

export const removeFromFundFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .validator(z.object({ onboardingId: uuid, reason: str }).parse)
  .handler(async ({ data, context }) => (await srv()).removeFromFund(context.userId, data as any));

export const fundInvestorRecordsFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .validator(z.object({ offeringId: uuid }).parse)
  .handler(async ({ data, context }) => (await srv()).fundInvestorRecords(context.userId, data.offeringId));

export const investorRecordDetailFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .validator(z.object({ onboardingId: uuid }).parse)
  .handler(async ({ data, context }) => (await srv()).investorRecordDetail(context.userId, data.onboardingId));

export const resolveSuggestionFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .validator(z.object({ id: uuid, action: z.enum(["accept", "reject", "review_later", "update"]), value: z.string().max(300).nullish() }).parse)
  .handler(async ({ data, context }) => (await srv()).resolveSuggestion(context.userId, data));

export const bulkPreviewFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .validator(z.object({ offeringId: uuid, csv: z.string().max(500_000) }).parse)
  .handler(async ({ data, context }) => JSON.parse(JSON.stringify(await (await srv()).bulkPreview(context.userId, data))) as { importId: string; summary: Record<string, number>; rows: { index: number; cls: string; errors: string[]; name: string; email: string; amount: string; conflicts: { field: string; current: string | number | null; proposed: string | number | null }[] }[] });

export const bulkCommitFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .validator(z.object({ importId: uuid, decisions: z.record(z.string(), z.enum(["keep", "use_imported", "later"])).optional() }).parse)
  .handler(async ({ data, context }) => (await srv()).bulkCommit(context.userId, data as any));

export const bulkCancelFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .validator(z.object({ importId: uuid }).parse)
  .handler(async ({ data, context }) => (await srv()).bulkCancel(context.userId, data.importId));

export const prefillForInvestorFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .validator(z.object({ onboardingId: uuid }).parse)
  .handler(async ({ data, context }) => (await srv()).prefillForInvestor(context.userId, data.onboardingId));

export const confirmInvestorInformationFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .validator(z.object({ onboardingId: uuid, corrections: z.record(z.string(), z.string().max(300)).optional() }).parse)
  .handler(async ({ data, context }) => (await srv()).confirmInvestorInformation(context.userId, data as any));

/* ------------------------------------------------ related-person review (staff) */

export const listRelatedPersonReviewsFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { assertStaff } = await import("@/lib/investor-onboarding.server");
    await assertStaff(context.userId);
    const { listRelatedPersonReviews } = await import("@/lib/related-person.server");
    return { items: await listRelatedPersonReviews() };
  });

export const resolveRelatedPersonReviewFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => z.object({
    reviewId: z.string().uuid(), resolution: z.enum(["use_existing", "keep_new", "review_later"]),
    personId: z.string().uuid().nullable().optional(), note: z.string().trim().max(500).optional(),
  }).parse(d))
  .handler(async ({ context, data }) => {
    const { assertStaff } = await import("@/lib/investor-onboarding.server");
    await assertStaff(context.userId);
    const { resolveRelatedPersonReview } = await import("@/lib/related-person.server");
    return resolveRelatedPersonReview({ ...data, actorUserId: context.userId });
  });

export const readInvestorDocumentFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .validator(z.object({
    onboardingId: uuid, fileName: z.string().max(200),
    mimeType: z.enum(["application/pdf", "image/png", "image/jpeg", "image/webp"]),
    base64: z.string().max(14_000_000),
    expectedKind: z.string().max(40).nullish(),
  }).parse)
  .handler(async ({ data, context }) => (await (await import("@/lib/investor-document-ai.server")).readInvestorDocument(context.userId, data)) as unknown as import("@/lib/investor-document-save-model").DocumentReadResult);

const docAi = () => import("@/lib/investor-document-ai.server");
export const confirmDocumentOwnerFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .validator(z.object({ onboardingId: uuid, targetOnboardingId: uuid, fileName: z.string().max(200), values: z.record(z.string().max(60), z.string().max(300)), within: z.enum(["entity", "signer", "owner"]).nullish() }).parse)
  .handler(async ({ data, context }) => (await (await docAi()).confirmDocumentOwner(context.userId, data)) as unknown as { found: import("@/lib/investor-document-save-model").FoundRow[]; onboardingId: string });
export const documentOwnerOptionsFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .validator(z.object({ onboardingId: uuid }).parse)
  .handler(async ({ data, context }) => (await docAi()).documentOwnerOptions(context.userId, data.onboardingId));
export const recentDocumentReadsFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .validator(z.object({ onboardingId: uuid }).parse)
  .handler(async ({ data, context }): Promise<import("@/lib/investor-document-save-model").RecentRead[]> => (await (await docAi()).recentDocumentReads(context.userId, data.onboardingId)).map((e) => ({ event: e.event, at: e.at, fileName: e.fileName, type: e.detail?.type ?? e.detail?.expectedType ?? e.detail?.detectedType ?? null, owner: e.detail?.owner ?? null })));
export const recordDocumentStepFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .validator(z.object({ onboardingId: uuid, fileName: z.string().max(200), step: z.enum(["saved", "used"]), type: z.string().max(40), use: z.string().max(40).nullish() }).parse)
  .handler(async ({ data, context }) => (await docAi()).recordDocumentStep(context.userId, data));

/** Reads a Google Sheet shared "anyone with the link" as CSV. Only docs.google.com sheet ids are fetched. */
export const fetchGoogleSheetCsvFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .validator(z.object({ url: z.string().url().max(2000) }).parse)
  .handler(async ({ data }) => {
    const m = data.url.match(/docs\.google\.com\/spreadsheets\/d\/([a-zA-Z0-9_-]{20,})/);
    if (!m) throw new Error("That isn't a Google Sheets link.");
    const gid = data.url.match(/[#&?]gid=(\d+)/)?.[1];
    const res = await fetch(`https://docs.google.com/spreadsheets/d/${m[1]}/export?format=csv${gid ? `&gid=${gid}` : ""}`, { redirect: "follow" });
    const text = await res.text();
    if (!res.ok || /^\s*<(!doctype|html)/i.test(text)) throw new Error("Couldn't open that sheet. Set sharing to \"Anyone with the link can view\", or download it as Excel and upload the file.");
    return { csv: text.slice(0, 500_000) };
  });

const relatedInput = z.object({ firstName: z.string().trim().min(1).max(80), lastName: z.string().trim().min(1).max(80), email: z.string().trim().email().max(255).nullable().optional(), role: z.string().max(40), ownershipPercent: z.number().min(0).max(100).nullable().optional(), isSigner: z.boolean().optional(), phone: z.string().max(40).nullable().optional(), dateOfBirth: z.string().max(10).nullable().optional(), ssn: z.string().max(20).nullable().optional() });

export const editRelatedPartyFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .validator(z.object({
    onboardingId: uuid,
    add: relatedInput.optional(),
    link: z.object({ personId: uuid, role: z.string().max(40), ownershipPercent: z.number().min(0).max(100).nullable().optional(), isSigner: z.boolean().optional() }).optional(),
    update: z.object({ relationshipId: uuid, role: z.string().max(40), ownershipPercent: z.number().min(0).max(100).nullable().optional(), isSigner: z.boolean().optional() }).optional(),
    details: z.object({ relationshipId: uuid, email: z.string().max(200).nullable().optional(), phone: z.string().max(40).nullable().optional(), dateOfBirth: z.string().max(10).nullable().optional(), ssn: z.string().max(20).nullable().optional(), citizenship: z.string().max(80).nullable().optional(), addressLine1: z.string().max(200).nullable().optional(), addressLine2: z.string().max(200).nullable().optional(), city: z.string().max(100).nullable().optional(), region: z.string().max(100).nullable().optional(), postalCode: z.string().max(20).nullable().optional(), country: z.string().max(80).nullable().optional() }).optional(),
    taxFormSignerId: uuid.optional(),
    responsiblePartyId: uuid.optional(),
    removeId: uuid.optional(),
  }).parse)
  .handler(async ({ data, context }) => (await srv()).editRelatedParty(context.userId, data as any));

export const syncRelatedPartyVerificationFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .validator(z.object({ onboardingId: uuid, relationshipId: uuid, sessionId: uuid.nullable().optional() }).parse)
  .handler(async ({ data, context }) => (await import("@/lib/related-party-verification.server")).syncRelatedPartyVerification(context.userId, data));

export const reinviteRelatedPartyFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .validator(z.object({ onboardingId: uuid, relationshipId: uuid }).parse)
  .handler(async ({ data, context }) => (await import("@/lib/related-party-verification.server")).reinviteRelatedParty(context.userId, data));

export const addDistributionDestinationFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .validator(z.object({
    onboardingId: uuid,
    label: z.string().trim().max(80).nullable().optional(),
    destination: z.object({
      method: z.enum(["wire", "ach"]),
      beneficiaryName: z.string().trim().min(1).max(160),
      bankName: z.string().trim().min(1).max(160),
      accountNumber: z.string().trim().regex(/^\d{4,17}$/, "Account number must be 4-17 digits."),
      routingNumber: z.string().trim().regex(/^\d{9}$/, "Routing number must be 9 digits."),
      country: z.string().trim().max(60).nullable().optional(),
      currency: z.string().trim().max(3).nullable().optional(),
    }),
    instructionDocument: z.object({
      fileName: z.string().trim().min(1).max(200),
      contentType: z.string().trim().max(80).nullable().optional(),
      base64: z.string().min(4).max(21_000_000),
    }).nullable().optional(),
  }).parse)
  .handler(async ({ data, context }) => (await srv()).addDistributionDestination(context.userId, data as any));

/** AI reading of one uploaded investor document: suggestions only, nothing saved or stored. */
export const readNewInvestorDocumentFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .validator(z.object({
    offeringId: uuid, fileName: z.string().min(1).max(200), contentType: z.string().max(60),
    base64: z.string().min(16).max(14_500_000),
  }).parse)
  .handler(async ({ data, context }) => (await import("@/lib/investor-doc-extract.server")).readNewInvestorDocument(context.userId, data));

/* ------------------------------------------------ Google Drive picker for the AI reader (staff) */
const driveId = z.string().regex(/^[\w-]{10,120}$/);
export const browseDriveFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .validator(z.object({ onboardingId: uuid, folderId: driveId.nullish(), search: z.string().max(300).nullish(), start: z.boolean().optional() }).parse)
  .handler(async ({ data, context }) => (await import("@/lib/drive-picker.server")).browseDrive(context.userId, data));
export const downloadDriveFileFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .validator(z.object({ onboardingId: uuid, fileId: driveId }).parse)
  .handler(async ({ data, context }) => (await import("@/lib/drive-picker.server")).downloadDriveFile(context.userId, data));
const draftStr = z.string().max(300);
export const createInvestorFromDocumentFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .validator(z.object({
    onboardingId: uuid, fileName: z.string().max(200), values: z.record(z.string().max(60), z.string().max(300)),
    draft: z.object({ type: z.enum(["individual", "entity", "trust"]), firstName: draftStr, middleName: draftStr, lastName: draftStr, email: z.string().trim().max(254), legalName: draftStr,
      phone: draftStr, dateOfBirth: draftStr, citizenship: draftStr, addressLine1: draftStr, addressLine2: draftStr, city: draftStr, region: draftStr, postalCode: draftStr, country: draftStr }),
  }).parse)
  .handler(async ({ data, context }) => (await (await docAi()).createInvestorFromDocument(context.userId, data)) as unknown as { found: import("@/lib/investor-document-save-model").FoundRow[]; onboardingId: string; label: string; hasEmail: boolean });

export const saveMyOwnPartyDetailsFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .validator(z.object({ onboardingId: uuid, phone: z.string().max(40).nullable().optional(), dateOfBirth: z.string().max(10).nullable().optional(), ssn: z.string().max(20).nullable().optional(), citizenship: z.string().max(80).nullable().optional(), addressLine1: z.string().max(200).nullable().optional(), addressLine2: z.string().max(200).nullable().optional(), city: z.string().max(100).nullable().optional(), region: z.string().max(100).nullable().optional(), postalCode: z.string().max(20).nullable().optional(), country: z.string().max(80).nullable().optional() }).parse)
  .handler(async ({ data, context }) => (await srv()).saveMyOwnPartyDetails(context.userId, data as any));
