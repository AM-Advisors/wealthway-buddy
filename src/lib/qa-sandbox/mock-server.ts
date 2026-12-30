import { addDistributionDestinationFn } from "@/lib/investor-record.functions";
import { handleQaCapitalActivity, QA_CAPITAL_ACTIVITY_FNS } from "./capital-activity-fixture";
import { capitalCallBoardFn, capitalCallDetailForStaffFn } from "@/lib/capital-calls.functions";
import { fundDistributionsFn, distributionSheetFn, distributionBankFileFn, saveDistributionSaleDetailsFn, setDistributionPayoutTimingFn, setInvestorPayoutDateFn, setPayoutGroupFn } from "@/lib/distributions-inkind.functions";
import { bankInstructionsViewFn, enterInvestorAmountFn, payoutInstructionDocumentUrlFn, requestPaymentInstructionFn } from "@/lib/distributions.functions";
import { managerApproveDistributionFn, managerDistributionBoardFn, distributionsWorkspaceFn, sendDistributionManagerReviewFn, decideLineWithholdingFn, reviewDistributionWithholdingFn, finalApproveDistributionFn, distributionExecutionCheckFn, executeDistributionPaymentFn, distributionAuditTrailFn, payoutDetailsStatusFn, confirmPayoutDetailsFn } from "@/lib/distributions.functions";
import { investorFundAssetsFn, fundSharingSettingsFn, saveFundSharingFn } from "@/lib/investor-fund-assets.functions";
import { createQaInvestorAssets, handleQaInvestorAssets, QA_INVESTOR_ASSETS_FNS, type QaInvestorAssets } from "./investor-fund-assets-fixture";
import { partyAmendmentsFn, partyAmendmentDetailFn, addAmendmentPartyFn, requestPartyAmendmentFn, signPartyAmendmentFn, excuseAmendmentSignerFn, finishPartyAmendmentFn, partyAmendmentCopyFn } from "@/lib/subscription-party-amendment.functions";
import { handleQaPartyAmendment, QA_PARTY_FNS } from "./party-amendment-fixture";
import { distributionInfoStatusFn, resendDistributionInfoRequestFn, myDistributionInfoRequestsFn } from "@/lib/distribution-info-request.functions";
import { infoConfirmationStatusFn, requestInfoConfirmationsFn, myInfoConfirmationsFn, confirmMyInformationFn, releaseConfirmationHoldFn } from "@/lib/investor-info-confirmation.functions";
import { createQaDistributionInfo, handleQaDistributionInfoCall, QA_DISTRIBUTION_INFO_FNS } from "./distribution-info-fixture";
import { fundTeamFn, checkTeamInviteDeliveryFn, resendTeamInviteFn, fundBooksFn, categorizeTransactionFn, categorizeTransactionsFn, setTransactionVendorFn, tagTransactionFn, assignBankLineFn, bankAssignmentConflictsFn, bankSuggestionsFn, bankCompletionMatchesFn, approveBankSuggestionsFn } from "@/lib/fund-tabs.functions";
import { createQaBankActivity, handleQaBankActivityCall, QA_BANK_ACTIVITY_FNS, qaMoneyNames, type QaBankActivity } from "./bank-activity-fixture";
import { createQaTeamInvitations, qaTeamCall } from "./team-invitation-fixture";
import { QA_BULK_INVITE_FNS, createQaBulkInvite, qaBulkInviteCall } from "./bulk-invite-fixture";
import { inviteUnfinishedBatchFn, inviteUnfinishedPreviewFn } from "@/lib/investor-bulk.functions";
import { QA_MANAGER_BOARD_FNS, createQaManagerBoard, qaManagerBoardCall } from "./manager-board-fixture";
import { askHarmoniousAboutItemFn, managerBoardFn, saveAttentionSettingsFn, sendItemReminderFn } from "@/lib/manager-board.functions";
import { QA_COMPANY_CHECK_FNS, createQaCompanyCheck, qaCompanyCheckCall } from "./entity-check-fixture";
import { QA_INVESTING_PARTY_FNS, createQaInvestingParty, qaInvestingPartyCall } from "./investing-party-fixture";
import { QA_RECORD_CHECK_FNS, qaRecordCheckCall } from "./record-check-fixture";
import { fundRecordCheckFn, refreshFundTodoListsFn } from "../fund-record-check.functions";
import { addJointOwnerFn, confirmInvestingTypeFn, coupleConsentViewFn, investingPartyCardFn, requestCoupleConsentFn, saveCoupleChoiceFn, saveTrustAnswersFn, signCoupleConsentFn, typeReviewListFn, withdrawCoupleConsentFn } from "@/lib/investing-party.functions";
import { attachCompanyCheckFn, companyCheckCardFn, runCompanyCheckFn, runCompanyLookupFn, sendFullCompanyCheckFn, syncCompanyCheckFn } from "@/lib/entity-check.functions";
import { reviewDetailFn, taggedDepositsFn, applyBankActivityFn } from "@/lib/investor-onboarding.functions";
import { getWealthPortfolioView, listWealthPortfolioSubjects, saveWealthPortfolioRecord, previewWealthImport, commitWealthImport, listWealthReports, getWealthReportSnapshot, publishWealthReport, getWealthAuditTrail } from "@/lib/wealth-portfolio.functions";
import { getWealthFinancialRecords, saveWealthFinancialRecord } from "@/lib/wealth-dashboard.functions";
import { saveWealthHolding } from "@/lib/wealth-services.functions";
import { additionalDepositReview, additionalDepositConfirmed } from "@/lib/manual-receipt-match";
import { resolveMoneyName } from "@/lib/fund-money-names";
import { createQaStatements, qaStatementDetail, qaApplyStatement, qaStatementList } from "./statements-fixture";
import { uploadOnboardingDocForFn, managerUploadReviewsFn, managerReviewUploadFn, managerUploadUrlFn, removeInvestorUploadFn } from "@/lib/investor-extras.functions";
/**
 * Client-side mock for the fictional QA sandbox (/qa-sandbox).
 *
 * The sandbox renders real product components (investor form, wire sender)
 * but must never touch the real backend. installQaFetchMock() wraps
 * window.fetch so every server-function call is answered from fictional
 * in-memory state, and any server function the sandbox does not explicitly
 * model is blocked with an error instead of reaching the network.
 *
 * Isolation rules:
 * - Only requests carrying the TanStack server-function header are handled.
 * - Unknown server functions are rejected, never forwarded.
 * - State lives in memory for the page session only; nothing is persisted.
 */
import {
  QA_BANK_PREFILL,
  QA_FUND_ID,
  QA_FUND_NAME,
  QA_PEOPLE,
  QA_WIRE_REQUIRED_FIELDS,
  type QaPerson,
} from "./fictional-data";
/** Seroval escapes control and HTML-sensitive characters inside strings (\\n, \\x3C, \\u2028…). */
function unescapeSeroval(text: string): string {
  return text.replace(/\\(?:x([0-9a-fA-F]{2})|u([0-9a-fA-F]{4})|(.))/g, (_m, hex: string | undefined, uni: string | undefined, ch: string | undefined) => {
    if (hex) return String.fromCharCode(parseInt(hex, 16));
    if (uni) return String.fromCharCode(parseInt(uni, 16));
    return ({ n: "\n", r: "\r", t: "\t", b: "\b", f: "\f", v: "\v", "0": "\0" } as Record<string, string>)[ch ?? ""] ?? ch ?? "";
  });
}
/** Minimal seroval cross-JSON decoder for plain data (objects, arrays, strings, numbers, booleans, null). */
function decodeCrossJson(node: any): any {
  if (node === null || typeof node !== "object") return node;
  if (Array.isArray(node)) return node.map(decodeCrossJson);
  if (typeof node.t !== "number") return node;
  if (node.t === 9 && Array.isArray(node.a)) return node.a.map(decodeCrossJson); // array
  if (node.t === 0) return node.s; // number
  if (node.t === 1) return unescapeSeroval(String(node.s)); // string
  if (node.t === 2) return [null, undefined, true, false, -0, Infinity, -Infinity, NaN][node.s as number]; // constant
  if (node.p && Array.isArray(node.p.k) && Array.isArray(node.p.v)) {
    const out: Record<string, unknown> = {};
    node.p.k.forEach((key: string, i: number) => {
      out[key] = decodeCrossJson(node.p.v[i]);
    });
    return out;
  }
  if (node.p && Array.isArray(node.p.v)) return node.p.v.map(decodeCrossJson);
  return null;
}
import { rankMatches, validateQuickAdd, createNewBlocker } from "@/lib/investor-record-model";
import { previewInvoiceFee } from "@/lib/invoice-fee-preview";
import { fictionalFeeFacts, QA_FEE_ID } from "./fee-fixture";
import { generatedDocumentReviewError } from "@/lib/fund-document-generation-policy";
import { IRS_FORM_REVISIONS } from "@/lib/onboarding-compliance-model";
import { taxReviewDetails } from "@/lib/investor-step-prefill";
import { amlFields, evaluateAml } from "@/lib/onboarding-intake-model";
import { createQaPortfolio, handleQaPortfolioCall, qaOwnerFamilyData, QA_PORTFOLIO_FNS, type QaPortfolio } from "./portfolio-fixture";
import { createQaFamily, handleQaFamilyCall, QA_FAMILY_FNS, type QaFamilyState } from "./family-fixture";
import { listMyFamilies, createWealthFamily, addWealthFamilyMember, respondToFamilyInvitation, setMyFamilySharing, removeWealthFamilyMember, changeWealthFamilyLead, getWealthFamilyView, saveHoldingForFamilyMember } from "@/lib/family-portfolio.functions";
import { createQaJourney, handleQaJourneyCall, QA_JOURNEY_FNS, type QaJourney } from "./investor-journey-fixture";
import { createQaFoundation, handleQaFoundationCall, QA_FOUNDATION_FNS, type QaFoundation } from "./foundation-fixture";
import { createQaCustomServices, handleQaCustomServiceCall, QA_CUSTOM_SERVICE_FNS, type QaCustomServices } from "./custom-services-fixture";
import { createQaFundSubmissions, handleQaFundSubmissionCall, QA_FUND_SUBMISSION_FNS, type QaFundSubmissions } from "./fund-submission-fixture";
import { createQaPowerOfAttorney, handleQaPowerOfAttorneyCall, QA_POA_FNS, type QaPowerOfAttorney } from "./poa-fixture";
import { createQaSignatures, handleQaSignatureCall, QA_SIGNATURE_FNS, type QaSignatures } from "./signatures-fixture";
import { issueAccountConfirmationCode, resendAccountConfirmation } from "@/lib/user-access.functions";
import { applyStatementFn, listStatementsFn, statementDetailFn, updateStatementLineFn, updateStatementLinesFn } from "@/lib/fund-books.functions";
import { transferHolderChoicesFn, readTransferPaperworkFn, cancelSignatureUpdateFn, decideTransferFn, fundInvestorChangesFn, investmentSignatureUpdatesFn, investorSavedDetailsFn, requestSignatureUpdateFn, requestTransferFn, signSignatureUpdateFn } from "@/lib/investor-changes.functions";
import { createQaInvestorChanges, handleQaInvestorChangeCall, QA_INVESTOR_CHANGE_FNS, type QaInvestorChanges } from "./investor-changes-fixture";
import { dateAmendmentsFn, requestDateAmendmentFn, signDateAmendmentFn, cancelDateAmendmentFn, dateAmendmentCopyFn } from "@/lib/subscription-date-amendment.functions";
import { handleQaDateAmendment, QA_DATE_AMENDMENT_FNS } from "./date-amendment-fixture";
import { handleQaAmountAmendment, QA_AMOUNT_AMENDMENT_FNS } from "./amount-amendment-fixture";
import { amountAmendmentsFn, requestAmountAmendmentFn, signAmountAmendmentFn, cancelAmountAmendmentFn, amountAmendmentCopyFn, recordAgreementAmountFn } from "@/lib/subscription-amount-amendment.functions";
import { amendmentEmailLogFn, sendAmendmentEmailsFn } from "@/lib/amendment-email.functions";
import { mayCoverEarlierReceipt } from "@/lib/manual-receipt-match";
import { fundK1ReportsFn } from "@/lib/fund-k1-report.functions";
import { fundServiceAccessFn, setFundServiceAccessFn } from "@/lib/fund-paid-services.functions";
import { createQaPaidServices, handleQaPaidServicesCall, QA_PAID_SERVICE_FNS, type QaPaidServices } from "./paid-services-fixture";
import { addAssetDocumentLinkFn, assetDetailFn, openAssetDocumentLinkFn, readAssetDocumentFn, uploadAssetDocumentFn, withdrawAssetDocumentLinkFn } from "@/lib/asset-documents.functions";
import { readAssetAgreementFn, saveAssetWithAgreementFn, assetConnectionsFn, assetBankActivityFn } from "@/lib/asset-intake.functions";
import { createQaAssetIntake, handleQaAssetIntakeCall, QA_ASSET_INTAKE_FNS, type QaAssetIntake } from "./asset-intake-fixture";
import { createQaAssetReader, handleQaAssetReaderCall, QA_ASSET_READER_FNS, type QaAssetReader } from "./asset-reader-fixture";
import { updateInvestorRecordFn } from "@/lib/investor-record.functions";
import { createQaInvestorContact, handleQaInvestorContactCall, QA_INVESTOR_CONTACT_FNS, type QaInvestorContact } from "./investor-contact-fixture";

export type QaRole = "staff" | "manager";

export type QaState = {
  investorAssets?: QaInvestorAssets;
  distributionInfo?: ReturnType<typeof createQaDistributionInfo>;
  teamInvitations?: ReturnType<typeof createQaTeamInvitations>;
  bulkInvite?: ReturnType<typeof createQaBulkInvite>;
  managerBoard?: ReturnType<typeof createQaManagerBoard>;
  companyCheck?: ReturnType<typeof createQaCompanyCheck>;
  investingParty?: ReturnType<typeof createQaInvestingParty>;
  recordCheck?: { refreshed: boolean };
  additionalWireCounted?: boolean;
  statements?: ReturnType<typeof createQaStatements>;
  bankActivity?: QaBankActivity;
  role: QaRole;
  wire: Record<string, string>;
  createdInvestors: { onboardingId: string; name: string; email: string; amountCents: number }[];
  people: QaPerson[];
  uploads: string[];
  /** Matches from the most recent search, so create can enforce the email blocker. */
  lastMatches: ReturnType<typeof rankMatches> | null;
  documentDraft: { created_by: string; version: number; self_serve_review_state: string; generation_issues: string[]; active: boolean } | null;
  investorCopies?: { id: string; fileName: string; kind: string; status: string; note: string | null; canReview: boolean; canRemove: boolean }[];
  routineMinimum?: number;
  taxSigned?: boolean;
  financialAnswers?: Record<string, string>;
  financialReview?: string;
  portfolio?: QaPortfolio;
  family?: QaFamilyState;
  journey?: QaJourney;
  foundation?: QaFoundation;
  customServices?: QaCustomServices;
  fundSubmissions?: QaFundSubmissions;
  powerOfAttorney?: QaPowerOfAttorney;
  investorChanges?: QaInvestorChanges;
  assetReader?: QaAssetReader;
  assetIntake?: QaAssetIntake;
  paidServices?: QaPaidServices;
  investorContact?: QaInvestorContact;
  signatures?: QaSignatures;
};

export function createQaState(role: QaRole = "staff"): QaState {
  return { role, wire: {}, createdInvestors: [], people: [...QA_PEOPLE], uploads: [], lastMatches: null, documentDraft: null };
}

const SERVER_FN_HEADER = "x-tsr-serverfn";

const KNOWN_FNS = [
  ...QA_PAID_SERVICE_FNS,
  "fundTeamFn", "checkTeamInviteDeliveryFn", "resendTeamInviteFn",
  "searchInvestorsFn",
  "createInvestorFn",
  "listManagedWireInstructions",
  "saveManagedWireInstructions",
  "prefillWireFromBank",
  "uploadFundFileFn",
  "previewInvoiceFeeEntry",
  "fundDocumentGenerationAccessFn", "fundTypeTemplatesFn", "generateFundTypeDocumentsFn", "listFundTemplateDocumentsFn", "templateDocSendStatusFn", "reviewGeneratedDocumentFn", "activateDocumentVersionFn",
  "getFundLinkFn",
  "uploadOnboardingDocForFn", "managerUploadReviewsFn", "managerReviewUploadFn", "managerUploadUrlFn", "removeInvestorUploadFn",
  "getFundSetupOverview", "saveFundSetupFieldsFn",
  "investorComplianceFn", "previewTaxFormFn", "certifyTaxFormFn", "myTaxDocumentUrlFn", "submitAmlFn",
  ...QA_PORTFOLIO_FNS,
  ...QA_FAMILY_FNS,
  ...QA_JOURNEY_FNS,
  ...QA_FOUNDATION_FNS,
  ...QA_CUSTOM_SERVICE_FNS,
  ...QA_FUND_SUBMISSION_FNS,
  ...QA_POA_FNS,
  ...QA_INVESTOR_CHANGE_FNS,
  ...QA_PARTY_FNS,
  ...QA_SIGNATURE_FNS,
  ...QA_BANK_ACTIVITY_FNS, ...QA_AMOUNT_AMENDMENT_FNS,
  ...QA_CAPITAL_ACTIVITY_FNS, "addDistributionDestinationFn",
  ...QA_DISTRIBUTION_INFO_FNS,
  ...QA_ASSET_READER_FNS,
  ...QA_INVESTOR_ASSETS_FNS,
  ...QA_INVESTOR_CONTACT_FNS,
  ...QA_BULK_INVITE_FNS,
  ...QA_MANAGER_BOARD_FNS,
  ...QA_COMPANY_CHECK_FNS,
  ...QA_INVESTING_PARTY_FNS,
  ...QA_RECORD_CHECK_FNS,
  "reviewDetailFn", "taggedDepositsFn", "applyBankActivityFn",
  "updateStatementLineFn", "updateStatementLinesFn", "listStatementsFn", "statementDetailFn", "removeStatementFn", "applyStatementFn", "resendAccountConfirmation", "issueAccountConfirmationCode",
] as const;

/** Map a server-function URL to the export name it was built from. Ids are base64 JSON: { file, export }. */
function resolveFnName(url: string): string | null {
  for (const [name, fn] of Object.entries({ investingPartyCardFn, saveCoupleChoiceFn, addJointOwnerFn, saveTrustAnswersFn, confirmInvestingTypeFn, typeReviewListFn, requestCoupleConsentFn, withdrawCoupleConsentFn, coupleConsentViewFn, signCoupleConsentFn, companyCheckCardFn, runCompanyLookupFn, sendFullCompanyCheckFn, syncCompanyCheckFn, attachCompanyCheckFn, runCompanyCheckFn, managerBoardFn, sendItemReminderFn, askHarmoniousAboutItemFn, saveAttentionSettingsFn, inviteUnfinishedPreviewFn, inviteUnfinishedBatchFn, addDistributionDestinationFn, capitalCallBoardFn, capitalCallDetailForStaffFn, fundDistributionsFn, distributionSheetFn, distributionBankFileFn, saveDistributionSaleDetailsFn, enterInvestorAmountFn, requestPaymentInstructionFn, payoutInstructionDocumentUrlFn, managerDistributionBoardFn, distributionsWorkspaceFn, sendDistributionManagerReviewFn, decideLineWithholdingFn, reviewDistributionWithholdingFn, finalApproveDistributionFn, distributionExecutionCheckFn, executeDistributionPaymentFn, distributionAuditTrailFn, payoutDetailsStatusFn, confirmPayoutDetailsFn, amountAmendmentsFn, requestAmountAmendmentFn, signAmountAmendmentFn, cancelAmountAmendmentFn, amountAmendmentCopyFn, recordAgreementAmountFn, amendmentEmailLogFn, sendAmendmentEmailsFn, fundServiceAccessFn, setFundServiceAccessFn, investorFundAssetsFn, fundSharingSettingsFn, saveFundSharingFn, readAssetAgreementFn, saveAssetWithAgreementFn, assetConnectionsFn, assetBankActivityFn, fundK1ReportsFn, distributionInfoStatusFn, resendDistributionInfoRequestFn, myDistributionInfoRequestsFn, infoConfirmationStatusFn, requestInfoConfirmationsFn, myInfoConfirmationsFn, confirmMyInformationFn, releaseConfirmationHoldFn, partyAmendmentsFn, partyAmendmentDetailFn, addAmendmentPartyFn, requestPartyAmendmentFn, signPartyAmendmentFn, excuseAmendmentSignerFn, finishPartyAmendmentFn, partyAmendmentCopyFn, transferHolderChoicesFn, dateAmendmentsFn, requestDateAmendmentFn, signDateAmendmentFn, cancelDateAmendmentFn, dateAmendmentCopyFn, fundBooksFn, categorizeTransactionFn, categorizeTransactionsFn, setTransactionVendorFn, tagTransactionFn, assignBankLineFn, bankAssignmentConflictsFn, bankSuggestionsFn, bankCompletionMatchesFn, approveBankSuggestionsFn, fundTeamFn, checkTeamInviteDeliveryFn, resendTeamInviteFn, reviewDetailFn, taggedDepositsFn, applyBankActivityFn, getWealthPortfolioView, listWealthPortfolioSubjects, saveWealthPortfolioRecord, previewWealthImport, commitWealthImport, listWealthReports, getWealthReportSnapshot, publishWealthReport, getWealthAuditTrail, getWealthFinancialRecords, saveWealthFinancialRecord, saveWealthHolding, listMyFamilies, createWealthFamily, addWealthFamilyMember, respondToFamilyInvitation, setMyFamilySharing, removeWealthFamilyMember, changeWealthFamilyLead, getWealthFamilyView, saveHoldingForFamilyMember, resendAccountConfirmation, issueAccountConfirmationCode, listStatementsFn, statementDetailFn, updateStatementLineFn, updateStatementLinesFn, applyStatementFn, readTransferPaperworkFn, cancelSignatureUpdateFn, decideTransferFn, fundInvestorChangesFn, investmentSignatureUpdatesFn, investorSavedDetailsFn, requestSignatureUpdateFn, requestTransferFn, signSignatureUpdateFn, assetDetailFn, readAssetDocumentFn, uploadAssetDocumentFn, addAssetDocumentLinkFn, openAssetDocumentLinkFn, withdrawAssetDocumentLinkFn, updateInvestorRecordFn })) {
    if (url.split("?")[0]?.endsWith(fn.url.split("?")[0] ?? fn.url)) return name;
  }
  for (const [name, fn] of Object.entries({ setPayoutGroupFn, bankInstructionsViewFn, setDistributionPayoutTimingFn, setInvestorPayoutDateFn, managerApproveDistributionFn, fundRecordCheckFn, refreshFundTodoListsFn, uploadOnboardingDocForFn, managerUploadReviewsFn, managerReviewUploadFn, managerUploadUrlFn, removeInvestorUploadFn })) {
    if (url.split("?")[0]?.endsWith(fn.url.split("?")[0] ?? fn.url)) return name;
  }
  const match = (text: string) => KNOWN_FNS.find((name) => text.includes(name)) ?? null;
  const direct = match(url);
  if (direct) return direct;
  try {
    const segment = (url.split("?")[0] ?? "").split("/").pop() ?? "";
    const decoded = atob(segment.replace(/-/g, "+").replace(/_/g, "/"));
    // Ids are either JSON { file, export } or "file#export".
    if (decoded.includes("#")) return KNOWN_FNS.find((name) => decoded.split("#").pop() === name || decoded.endsWith(`#${name}`)) ?? match(decoded.split("#").pop() ?? "");
    const parsed = JSON.parse(decoded);
    if (typeof parsed?.export === "string") return match(parsed.export);
  } catch {
    /* not a decodable function id */
  }
  return null;
}

export class QaBlockedError extends Error {}

/** Pure handler for one mocked server-function call. Throws Error with a user-facing message on failure. */
export function handleQaServerCall(fnName: string, data: any, state: QaState): unknown {
  if (fnName === "addDistributionDestinationFn") {
    handleQaCapitalActivity("requestPaymentInstructionFn", { ...data, offeringId: QA_FUND_ID }, state.role);
    return { ok: true };
  }
  if ((QA_CAPITAL_ACTIVITY_FNS as readonly string[]).includes(fnName)) return handleQaCapitalActivity(fnName, data, state.role);
  if (["fundTeamFn", "checkTeamInviteDeliveryFn", "resendTeamInviteFn"].includes(fnName)) return qaTeamCall(fnName, data, state);
  if ((QA_BULK_INVITE_FNS as readonly string[]).includes(fnName)) return qaBulkInviteCall(fnName, data, state);
  if ((QA_MANAGER_BOARD_FNS as readonly string[]).includes(fnName)) return qaManagerBoardCall(fnName, data, state);
  if ((QA_COMPANY_CHECK_FNS as readonly string[]).includes(fnName)) return qaCompanyCheckCall(fnName, data, state);
  if ((QA_INVESTING_PARTY_FNS as readonly string[]).includes(fnName)) return qaInvestingPartyCall(fnName, data, state);
  if ((QA_RECORD_CHECK_FNS as readonly string[]).includes(fnName)) return qaRecordCheckCall(fnName, data, state);
  if ((QA_FAMILY_FNS as readonly string[]).includes(fnName)) return handleQaFamilyCall(fnName, data, (state.family ??= createQaFamily()), qaOwnerFamilyData((state.portfolio ??= createQaPortfolio())));
  if ((QA_PORTFOLIO_FNS as readonly string[]).includes(fnName)) return handleQaPortfolioCall(fnName, data, (state.portfolio ??= createQaPortfolio()));
  if ((QA_JOURNEY_FNS as readonly string[]).includes(fnName)) return handleQaJourneyCall(fnName, data, (state.journey ??= createQaJourney()));
  if ((QA_FOUNDATION_FNS as readonly string[]).includes(fnName)) return handleQaFoundationCall(fnName, data, (state.foundation ??= createQaFoundation()));
  if ((QA_CUSTOM_SERVICE_FNS as readonly string[]).includes(fnName)) return handleQaCustomServiceCall(fnName, data, (state.customServices ??= createQaCustomServices()));
  if ((QA_FUND_SUBMISSION_FNS as readonly string[]).includes(fnName)) return handleQaFundSubmissionCall(fnName, data, (state.fundSubmissions ??= createQaFundSubmissions()));
  if ((QA_DISTRIBUTION_INFO_FNS as readonly string[]).includes(fnName)) return handleQaDistributionInfoCall(fnName, data, (state.distributionInfo ??= createQaDistributionInfo()), state.role === "staff" ? "staff" : "manager");
  if ((QA_PARTY_FNS as readonly string[]).includes(fnName)) return handleQaPartyAmendment(fnName, data, state.role, (state.investorChanges ??= createQaInvestorChanges()));
  if ((QA_AMOUNT_AMENDMENT_FNS as readonly string[]).includes(fnName)) return handleQaAmountAmendment(fnName, data, state.role, (state.investorChanges ??= createQaInvestorChanges()));
  if ((QA_DATE_AMENDMENT_FNS as readonly string[]).includes(fnName)) return handleQaDateAmendment(fnName, data, state.role, (state.investorChanges ??= createQaInvestorChanges()));
  if ((QA_INVESTOR_CHANGE_FNS as readonly string[]).includes(fnName)) return handleQaInvestorChangeCall(fnName, data, state.role, (state.investorChanges ??= createQaInvestorChanges()));
  if ((QA_POA_FNS as readonly string[]).includes(fnName)) return handleQaPowerOfAttorneyCall(fnName, data, (state.powerOfAttorney ??= createQaPowerOfAttorney()));
  if ((QA_BANK_ACTIVITY_FNS as readonly string[]).includes(fnName)) return handleQaBankActivityCall(fnName, data, state.role, (state.bankActivity ??= createQaBankActivity()));
  if ((QA_INVESTOR_ASSETS_FNS as readonly string[]).includes(fnName)) return handleQaInvestorAssets(fnName, data, state.role, (state.investorAssets ??= createQaInvestorAssets()));
  if ((QA_PAID_SERVICE_FNS as readonly string[]).includes(fnName)) return handleQaPaidServicesCall(fnName, data, QA_FUND_ID, (state.paidServices ??= createQaPaidServices()));
  if ((QA_ASSET_INTAKE_FNS as readonly string[]).includes(fnName)) return handleQaAssetIntakeCall(fnName, data, QA_FUND_ID, (state.assetIntake ??= createQaAssetIntake()));
  if ((QA_ASSET_READER_FNS as readonly string[]).includes(fnName)) return handleQaAssetReaderCall(fnName, data, QA_FUND_ID, (state.assetReader ??= createQaAssetReader()));
  if ((QA_INVESTOR_CONTACT_FNS as readonly string[]).includes(fnName)) return handleQaInvestorContactCall(fnName, data, (state.investorContact ??= createQaInvestorContact()));
  if ((QA_SIGNATURE_FNS as readonly string[]).includes(fnName)) return handleQaSignatureCall(fnName, data, state.role, (state.signatures ??= createQaSignatures()));
  if (fnName === "applyBankActivityFn" && String(data?.bankTransactionId ?? "").startsWith("qa-bank-")) {
    // Fictional wire review from Bank activity or Statement review: an invented investment already holds $100,000 of earlier recorded money.
    if (state.role !== "staff") throw new QaBlockedError("This investment has earlier imported receipts, so Harmonious reviews this wire before it is counted.");
    const bank = (state.bankActivity ??= createQaBankActivity());
    const row = bank.transactions.find((t) => t.id === data.bankTransactionId) as any;
    if (!row || row.countedOnboardingId || row.direction !== "in") throw new QaBlockedError("Deposit unavailable or already counted.");
    const covered = Number((state as any).qaCoveredCents ?? 0);
    const review = row.earlierImportedReceipt ? additionalDepositReview([{ id: "qa-earlier", amountCents: 10000000, source: "wix_import" }], [{ confirmsManualReceiptId: null, coversHistoricalCents: covered }], 10000000, Math.abs(Number(row.amount_cents))) : null;
    const covers = Boolean(review && additionalDepositConfirmed(review, data.coverEarlierReceipt));
    if (covers && review && !mayCoverEarlierReceipt(review)) throw new QaBlockedError("This wire is larger than the earlier recorded money that is still unaccounted for. Review it as an additional deposit instead.");
    if (review && !covers && !additionalDepositConfirmed(review, data.additionalDepositConfirmation)) return { matched: false, needsHistoricalConfirmation: true, historicalReview: review, bankTransactionId: row.id, onboardingId: data.onboardingId };
    if (covers) (state as any).qaCoveredCents = covered + Math.abs(Number(row.amount_cents));
    row.countedOnboardingId = data.onboardingId; row.earlierImportedReceipt = false;
    return { matched: true, onboardingId: data.onboardingId, fundingStatus: "partially_funded", fundedAmountCents: review ? review.currentCents + (covers ? 0 : review.depositCents) : Math.abs(Number(row.amount_cents)), addedCents: covers ? 0 : Math.abs(Number(row.amount_cents)) };
  }
  if (["reviewDetailFn", "taggedDepositsFn", "applyBankActivityFn"].includes(fnName)) {
    if (data?.onboardingId !== "qa-additional-wire" || state.role !== "staff") throw new QaBlockedError("Only the fictional staff receipt check is available.");
    if (fnName === "reviewDetailFn") return { onboarding: { funded_amount_cents: state.additionalWireCounted ? 17500000 : 10000000, accepted_amount_cents: 17500000, funding_status: state.additionalWireCounted ? "funded" : "partially_funded", stage: "awaiting_funds" }, canAdmit: false };
    if (fnName === "taggedDepositsFn") return { deposits: [{ bankTransactionId: "qa-additional-deposit", amountCents: 7500000, postedOn: "2026-12-21", description: "Fictional additional deposit", source: "Example", matched: Boolean(state.additionalWireCounted), matchedHere: Boolean(state.additionalWireCounted) }] };
    if (data.bankTransactionId !== "qa-additional-deposit" || state.additionalWireCounted) throw new QaBlockedError("Deposit unavailable or already counted.");
    const historicalReview = additionalDepositReview([{ id: "qa-historical", amountCents: 10000000, source: "wix_import" }], [], 10000000, 7500000)!;
    if (additionalDepositConfirmed(historicalReview, data.coverEarlierReceipt)) { (state as any).additionalWireCovered = true; return { matched: true, fundingStatus: "partially_funded", fundedAmountCents: 10000000, addedCents: 0 }; }
    if (!additionalDepositConfirmed(historicalReview, data.additionalDepositConfirmation)) return { matched: false, needsHistoricalConfirmation: true, historicalReview, bankTransactionId: data.bankTransactionId };
    state.additionalWireCounted = true;
    return { matched: true, fundingStatus: "funded", fundedAmountCents: 17500000 };
  }
  switch (fnName) {
    case "issueAccountConfirmationCode": {
      if (state.role !== "staff" || data?.userId !== "qa-unconfirmed-user") throw new QaBlockedError("Only the fictional staff account confirmation is available.");
      return { code: "QATEST22", expiresAt: new Date(Date.now() + 30 * 60_000).toISOString() };
    }
    case "resendAccountConfirmation": {
      if (state.role !== "staff" || data?.userId !== "qa-unconfirmed-user") throw new QaBlockedError("Only the fictional staff account confirmation is available.");
      return { ok: true };
    }
    case "listStatementsFn": return qaStatementList(state.statements ??= createQaStatements(), data ?? {});
    case "updateStatementLineFn": case "updateStatementLinesFn": {
      const saveLine = (data: any) => {
        const rows = state.statements ??= createQaStatements();
        const line = rows.flatMap((u) => u.lines).find((l) => l.id === data.lineId);
        if (!line || line.applied_tx_id) throw new Error("This line is already in Bank activity or not in this fund.");
        const target = line as any;
        if (data.assignmentChanged) {
          if ([data.onboardingId, data.assetId, data.vendor].filter(Boolean).length > 1) throw new Error("Choose one vendor, investor or asset.");
          const old = { investor: target.matched_onboarding_id ?? null, asset: target.matched_asset_id ?? null, vendor: target.matched_vendor ?? null };
          if (data.expectedAssignment && JSON.stringify(old) !== JSON.stringify(data.expectedAssignment)) throw new Error("This line changed. Refresh before saving.");
          const bank = (state.bankActivity ??= createQaBankActivity());
          const vendor = data.vendor ? resolveMoneyName(data.vendor, qaMoneyNames(bank)) : null;
          target.matched_onboarding_id = data.onboardingId; target.matched_asset_id = data.assetId; target.matched_vendor = vendor;
          if (vendor) { bank.statementVendors.push(vendor); if (data.category === "Management fee") bank.statementFeeNames.push(vendor); }
        }
        target.confirmed_category = data.category; target.skip = data.skip;
        return { ok: true };
      };
      if (fnName === "updateStatementLineFn") return saveLine(data);
      // Same per-line checks as one save; each selected line reports its own result.
      return { outcomes: (data.lines as any[]).map((item) => { try { saveLine(item); return { lineId: item.lineId, saved: true, note: null }; } catch (error) { return { lineId: item.lineId, saved: false, note: error instanceof Error ? error.message : "This line was not saved." }; } }) };
    }
    case "statementDetailFn": return qaStatementDetail(state.statements ??= createQaStatements(), String(data?.uploadId ?? ""), (state.bankActivity ??= createQaBankActivity()));
    case "removeStatementFn": {
      const rows = state.statements ??= createQaStatements();
      const row = rows.find((u) => u.id === data.uploadId);
      if (!row || row.lines.some((l) => l.applied_tx_id)) throw new Error("That statement cannot be removed.");
      state.statements = rows.filter((u) => u.id !== data.uploadId);
      return { ok: true };
    }
    case "applyStatementFn": {
      return qaApplyStatement(state.statements ??= createQaStatements(), String(data?.uploadId ?? ""), (state.bankActivity ??= createQaBankActivity()));
    }

    case "investorComplianceFn": {
      if (data?.onboardingId === "qa-financial-investment") return {
        aml: { state: state.financialReview === "review_required" ? "review_required" : state.financialReview ? "valid" : "missing", answers: state.financialAnswers ?? { occupation: "Engineer" }, fields: amlFields({}, { profileType: "individual", commitmentCents: 25000000, known: { citizenship: "US", residence: "US" }, answers: state.financialAnswers as any }) },
      };
      if (data?.onboardingId !== "qa-tax-investment") throw new QaBlockedError("Only the fictional tax investment is available.");
      return { profileName: "John Smith", profileType: "individual", taxIntake: { answers: { usPerson: "yes" }, questions: [], state: "valid" }, tax: { state: state.taxSigned ? "valid" : "missing", form: IRS_FORM_REVISIONS.w9, needsTin: true, tinKind: "ssn", uploadedCopy: null, reviewDetails: taxReviewDetails({ address_line1: "10 Fictional St", city: "Denver" }, { profile_type: "individual", legal_name: "John Smith" }), current: state.taxSigned ? { formType: "w9", revision: IRS_FORM_REVISIONS.w9.revision, tinMasked: "•••-••-6789" } : null } };
    }
    case "submitAmlFn": {
      if (data?.onboardingId !== "qa-financial-investment" || data?.certifiedName !== "John Smith") throw new QaBlockedError("Only the fictional financial questionnaire is available.");
      const result = evaluateAml({}, { profileType: "individual", commitmentCents: 25000000, known: { citizenship: "US", residence: "US" }, answers: data.answers });
      if (!result.complete) throw new Error("Please answer every question shown.");
      state.financialAnswers = { ...data.answers };
      state.financialReview = result.reviewStatus;
      return { ok: true, reviewStatus: result.reviewStatus };
    }
    case "previewTaxFormFn": {
      if (data?.onboardingId !== "qa-tax-investment") throw new QaBlockedError("Only the fictional tax investment is available.");
      const pdf = "%PDF-1.1\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 300 200]>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF";
      return { pdfBase64: btoa(pdf), revision: IRS_FORM_REVISIONS.w9.revision };
    }
    case "certifyTaxFormFn": {
      if (data?.onboardingId !== "qa-tax-investment" || data?.certifiedName !== "John Smith") throw new QaBlockedError("Only the fictional signer is available.");
      state.taxSigned = true;
      return { ok: true };
    }
    case "myTaxDocumentUrlFn": return { url: "about:blank" };
    case "getFundSetupOverview": return { canEdit: false, routineOnly: true, isStaff: false, offering: { displayName: QA_FUND_NAME, minInvestmentCents: state.routineMinimum ?? 10000000 }, economics: { canEdit: true, canApprove: true, status: "draft", terms: {}, classes: [] } };
    case "saveFundSetupFieldsFn": {
      if (data.offeringId !== QA_FUND_ID || Object.keys(data.fields ?? {}).some(k => k !== "minInvestmentCents")) throw new QaBlockedError("Protected or outside-fund edit blocked.");
      state.routineMinimum = data.fields.minInvestmentCents;
      return { ok: true };
    }
    case "managerUploadReviewsFn": return state.investorCopies ?? [];
    case "uploadOnboardingDocForFn": {
      const copies = state.investorCopies ??= [];
      const id = `fictional-copy-${copies.length}`;
      copies.push({ id, fileName: data.fileName, kind: data.kind, status: "new", note: null, canReview: ["entity_formation", "operating_agreement", "ownership_list", "tax_form"].includes(data.kind), canRemove: true });
      return { ok: true, id };
    }
    case "managerReviewUploadFn": {
      const row = state.investorCopies?.find(r => r.id === data.id);
      if (!row?.canReview || row.status !== "new") throw new Error("This copy cannot be reviewed.");
      row.status = data.status; row.note = data.note; row.canReview = false;
      return { ok: true };
    }
    case "managerUploadUrlFn": return { url: "about:blank" };
    case "removeInvestorUploadFn": {
      if (String(data?.reason ?? "").trim().length < 8) throw new Error("A reason is required.");
      const before = state.investorCopies?.length ?? 0;
      state.investorCopies = (state.investorCopies ?? []).filter((r) => r.id !== data.id);
      if ((state.investorCopies?.length ?? 0) === before) throw new Error("That file is not available.");
      return { ok: true };
    }
    case "getFundLinkFn": return { fundName: QA_FUND_NAME, url: "https://example.test/join/fictional-only", status: "active", createdAt: "2026-10-27T08:00:00Z", regeneratedAt: null, lastUsedAt: null, starts: 0, canManage: false };
    case "fundDocumentGenerationAccessFn": return { templates: true, starter: false, staff: state.role === "staff" };
    case "fundTypeTemplatesFn": return { fundType: "SPV", templates: [{ id: "qa-template", title: "Fablewood Operating Agreement", approvedVersion: 1, generated: Boolean(state.documentDraft) }] };
    case "generateFundTypeDocumentsFn": {
      state.documentDraft = { created_by: state.role, version: 1, self_serve_review_state: "pending", generation_issues: [], active: false };
      return { made: [{ title: "Fablewood Operating Agreement", documentId: "qa-document", open: [] }] };
    }
    case "templateDocSendStatusFn": return {};
    case "listFundTemplateDocumentsFn": {
      const draft = state.documentDraft;
      return draft ? [{ id: "qa-document", title: "Fablewood Operating Agreement", usedAt: "2026-10-27T08:00:00Z", version: 1, versionId: "qa-version", fileName: "fablewood.docx", isActive: draft.active, signers: [], signingStatus: "confirmed", canDelete: false, reviewState: draft.self_serve_review_state, canReview: draft.created_by !== state.role && draft.self_serve_review_state === "pending", generationIssues: [], approvedAt: draft.self_serve_review_state === "approved" ? "2026-10-27T08:05:00Z" : null }] : [];
    }
    case "reviewGeneratedDocumentFn": {
      if (!state.documentDraft) throw new QaBlockedError("Generate a fictional draft first.");
      const issue = generatedDocumentReviewError(state.documentDraft, state.role, 1);
      if (issue) throw new Error(issue);
      if (data?.decision === "return" && !data?.note?.trim()) throw new Error("Give a reason.");
      state.documentDraft.self_serve_review_state = data?.decision === "approve" ? "approved" : "returned";
      return { ok: true };
    }
    case "activateDocumentVersionFn": {
      if (state.documentDraft?.self_serve_review_state !== "approved") throw new Error("Approve this version first.");
      state.documentDraft.active = true;
      return { ok: true, resign: 0 };
    }
    case "searchInvestorsFn": {
      const matches = rankMatches(
        { email: data?.email ?? null, name: data?.name ?? null, entityName: data?.entityName ?? null },
        state.people,
      );
      state.lastMatches = matches;
      return { matches };
    }
    case "createInvestorFn": {
      if (!data?.confirmedNew && state.lastMatches) {
        const blocker = createNewBlocker(state.lastMatches, false);
        if (blocker && !data?.personId) throw new Error(blocker);
      }
      if (!data?.personId) {
        const amountCents = Number(data?.investment?.amountCents ?? 0);
        const errs = validateQuickAdd({
          firstName: data?.person?.firstName,
          lastName: data?.person?.lastName,
          email: data?.person?.email ?? data?.contact?.email ?? "",
          profileType: data?.profile?.type,
          amountCents,
        });
        if (errs.length) throw new Error(errs[0]);
      }
      const first = String(data?.person?.firstName ?? "").trim();
      const last = String(data?.person?.lastName ?? "").trim();
      const email = String(data?.person?.email ?? data?.contact?.email ?? "").trim();
      const onboardingId = `qa-onboarding-${String(state.createdInvestors.length + 1).padStart(4, "0")}`;
      state.createdInvestors.push({
        onboardingId,
        name: `${first} ${last}`.trim() || "Existing investor",
        email,
        amountCents: Number(data?.investment?.amountCents ?? 0),
      });
      if (email && !data?.personId) {
        state.people.push({
          personId: `qa-person-new-${state.people.length + 1}`,
          email,
          firstName: first || null,
          lastName: last || null,
          inFund: true,
          profiles: [{ id: `qa-profile-new-${state.people.length + 1}`, type: data?.profile?.type ?? "individual", legalName: data?.profile?.legalName ?? null }],
        });
      }
      return { onboardingId, emailSent: true };
    }
    case "listManagedWireInstructions": {
      return {
        isAdmin: state.role === "staff",
        funds: [{ id: QA_FUND_ID, name: QA_FUND_NAME, wire_instructions: { ...state.wire } }],
      };
    }
    case "prefillWireFromBank": {
      return { ...QA_BANK_PREFILL };
    }
    case "saveManagedWireInstructions": {
      if (state.role !== "staff") throw new Error("Bank details are verified and saved by Harmonious.");
      for (const key of QA_WIRE_REQUIRED_FIELDS) {
        if (!String(data?.[key] ?? "").trim()) throw new Error(`Enter the ${key.replace(/_/g, " ")}.`);
      }
      if (!/^\d{9}$/.test(String(data?.routing_number ?? ""))) throw new Error("Wire routing (ABA) must be 9 digits.");
      state.wire = Object.fromEntries(
        Object.entries(data ?? {}).filter(([k, v]) => k !== "offering_id" && typeof v === "string" && v.trim()),
      ) as Record<string, string>;
      return { ok: true };
    }
    case "uploadFundFileFn": {
      const name = String(data?.fileName ?? "wire-instructions");
      state.uploads.push(name);
      return { ok: true, fileId: `qa-file-${state.uploads.length}` };
    }
    case "previewInvoiceFeeEntry": {
      if (state.role !== "staff") throw new Error("You don't have authority for these fee records.");
      if (data?.lineId !== QA_FEE_ID) throw new QaBlockedError("Only the fictional invoice fee can be previewed here.");
      return previewInvoiceFee(fictionalFeeFacts(), { entryDate: String(data?.entryDate ?? ""), category: String(data?.category ?? "") });
    }
    default:
      throw new QaBlockedError(`Blocked in the fictional QA sandbox: ${fnName}`);
  }
}

/**
 * Wrap window.fetch so server-function calls are answered by the fictional
 * handler. Returns a restore function. Any server function not explicitly
 * modeled is rejected; ordinary asset/data requests pass through untouched.
 */
export function installQaFetchMock(state: QaState): () => void {
  if (typeof window === "undefined") return () => {};
  const original = window.fetch.bind(window);
  window.fetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    const headers = new Headers(input instanceof Request ? input.headers : undefined);
    if (init?.headers) new Headers(init.headers).forEach((v, k) => headers.set(k, v));
    const isServerFn = headers.get(SERVER_FN_HEADER) === "true" || /\/_?serverFn\//.test(url) || url.includes("serverFn");
    if (!isServerFn) return original(input as any, init);
    const fnName = resolveFnName(url);
    // The client middleware executor unwraps { result, error, context }.
    const json = (payload: unknown, status = 200) =>
      new Response(JSON.stringify({ result: payload, error: null, context: {} }), { status, headers: { "content-type": "application/json" } });
    const fail = (message: string, status = 400) =>
      new Response(message, { status, headers: { "content-type": "text/plain" } });
    if (!fnName) return fail(`Blocked in the fictional QA sandbox: this action is not modeled here.`, 403);
    let data: any = null;
    try {
      const body = init?.body;
      if (typeof body === "string") {
        const parsed = JSON.parse(body);
        // Server-function payloads are seroval cross-JSON; plain JSON is accepted too.
        data = (parsed && typeof parsed === "object" && "t" in parsed ? decodeCrossJson(parsed.t) : parsed)?.data ?? null;
      }
    } catch {
      return fail("Could not read the request.");
    }
    try {
      return json(await handleQaServerCall(fnName, data, state));
    } catch (e) {
      return fail((e as Error).message, e instanceof QaBlockedError || (e as Error).name === "QaBlockedError" ? 403 : 400);
    }
  };
  return () => {
    window.fetch = original;
  };
}
