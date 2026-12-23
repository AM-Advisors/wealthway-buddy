/**
 * Membership transfers and updated signature requests for investors in a fund.
 * Pure rules only: shared by the staff and manager screens, the investor's signing
 * card, the server and the fictional QA sandbox. Nothing here saves or sends.
 */
import type { RequirementResult } from "@/lib/investor-onboarding-model";
import { PROFILE_TYPES, type ProfileType } from "@/lib/investor-record-model";

export const DETAIL_MODES = ["saved", "edited", "entered", "restart"] as const;
export type DetailMode = (typeof DETAIL_MODES)[number];
export function isDetailMode(v: unknown): v is DetailMode { return DETAIL_MODES.includes(v as DetailMode); }

/** The four ways details can be supplied, in the words shown on screen. */
export const DETAIL_MODE_COPY: Record<DetailMode, { label: string; transfer: string; signature: string }> = {
  saved: {
    label: "Use the details already provided",
    transfer: "Keeps the current investor's contact details and address. You only name the new holder, such as their trust or company.",
    signature: "The document uses the details already on file. The investor only reviews and signs.",
  },
  edited: {
    label: "Edit the details already provided",
    transfer: "Starts from the current investor's details so you can change what is different for the new holder.",
    signature: "Starts from the details on file so you can correct what isn't aligned before the investor signs.",
  },
  entered: {
    label: "Enter the details myself",
    transfer: "A blank form. You type the new holder's details.",
    signature: "A blank form. You type the details that should appear on the document.",
  },
  restart: {
    label: "Have them start from the beginning",
    transfer: "You give a name and email. The new holder is invited and completes every step themselves.",
    signature: "The investor enters their details again themselves, then signs.",
  },
};

export type PartyDetails = {
  type: ProfileType;
  legalName: string;
  firstName: string;
  lastName: string;
  signerTitle: string;
  email: string;
  phone: string;
  addressLine1: string;
  addressLine2: string;
  city: string;
  region: string;
  postalCode: string;
  country: string;
};

export const EMPTY_DETAILS: PartyDetails = {
  type: "individual", legalName: "", firstName: "", lastName: "", signerTitle: "", email: "", phone: "",
  addressLine1: "", addressLine2: "", city: "", region: "", postalCode: "", country: "",
};

export const DETAIL_LABELS: Record<keyof PartyDetails, string> = {
  type: "Investing as", legalName: "Legal name of the investing party", firstName: "First name", lastName: "Last name", signerTitle: "Signer's title",
  email: "Email", phone: "Phone", addressLine1: "Address", addressLine2: "Address line 2", city: "City", region: "State or region",
  postalCode: "ZIP or postal code", country: "Country",
};
const DETAIL_KEYS = Object.keys(EMPTY_DETAILS) as (keyof PartyDetails)[];

const text = (v: unknown, max = 200) => String(v ?? "").trim().slice(0, max);
const isEmail = (v: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v);

/** Trims every field and drops anything that is not one of the known details. */
export function cleanDetails(raw: unknown): PartyDetails {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const type = PROFILE_TYPES.includes(r["type"] as ProfileType) ? (r["type"] as ProfileType) : "individual";
  return {
    type, legalName: text(r["legalName"]), firstName: text(r["firstName"], 80), lastName: text(r["lastName"], 80), signerTitle: text(r["signerTitle"], 120),
    email: text(r["email"], 200).toLowerCase(), phone: text(r["phone"], 40), addressLine1: text(r["addressLine1"]), addressLine2: text(r["addressLine2"]),
    city: text(r["city"], 120), region: text(r["region"], 120), postalCode: text(r["postalCode"], 20), country: text(r["country"], 80),
  };
}

/** What the form opens with: saved details for the first two choices, blank for the others. */
export function startingDetails(mode: DetailMode, saved: PartyDetails): PartyDetails {
  if (mode === "saved" || mode === "edited") return { ...saved };
  return { ...EMPTY_DETAILS };
}

/** Whether the person filling in the form may type in this field for this choice. */
export function detailEditable(mode: DetailMode, purpose: "transfer" | "signature", field: keyof PartyDetails): boolean {
  if (mode === "edited" || mode === "entered") return true;
  if (mode === "saved") return purpose === "transfer" && (field === "type" || field === "legalName" || field === "signerTitle");
  // Starting over: a new holder needs a name and email to be invited; an investor re-enters everything themselves.
  return purpose === "transfer" && (field === "firstName" || field === "lastName" || field === "email");
}

/** The fields shown for a choice. Starting over shows only what an invitation needs. */
export function detailFields(mode: DetailMode, purpose: "transfer" | "signature"): (keyof PartyDetails)[] {
  if (mode === "restart") return purpose === "transfer" ? ["firstName", "lastName", "email"] : [];
  // How someone invests is never changed by a signature; only a transfer names a new kind of holder.
  return purpose === "signature" ? DETAIL_KEYS.filter((k) => k !== "type") : DETAIL_KEYS;
}

export function partyName(d: PartyDetails): string {
  return d.type === "individual" ? `${d.firstName} ${d.lastName}`.trim() || d.legalName : d.legalName || `${d.firstName} ${d.lastName}`.trim();
}

/** Why the details can't be used yet, in plain words; null when they can. */
export function detailsProblem(mode: DetailMode, purpose: "transfer" | "signature", d: PartyDetails, saved?: PartyDetails | null): string | null {
  if (mode === "restart") {
    if (purpose === "signature") return null;
    if (!d.firstName || !d.lastName) return "Enter the new holder's first and last name.";
    if (!isEmail(d.email)) return "Enter the new holder's email so they can be invited.";
    return null;
  }
  if (mode === "saved" && purpose === "signature") return null;
  if (mode === "saved") {
    if (d.type === "individual") return "The details already provided belong to the current investor, so the new holder must be their trust, company, joint account or retirement account. Choose Edit to name a different person.";
    if (!d.legalName) return "Enter the legal name of the new holder.";
    if (saved && d.legalName.toLowerCase() === saved.legalName.toLowerCase() && d.type === saved.type) return "The new holder has the same name as the current investor. Enter the new holder's legal name.";
    return null;
  }
  if (!d.firstName || !d.lastName) return purpose === "transfer" ? "Enter the first and last name of the new holder or their contact person." : "Enter the first and last name.";
  if (purpose === "transfer" && !isEmail(d.email)) return "Enter a valid email for the new holder.";
  if (d.email && !isEmail(d.email)) return "Enter a valid email address.";
  if (d.type !== "individual" && !d.legalName) return "Enter the legal name of the investing party.";
  return null;
}

/** Each detail that differs from what is on file, for review before sending and for the change history. */
export function changedDetails(saved: PartyDetails, next: PartyDetails): { field: keyof PartyDetails; label: string; from: string; to: string }[] {
  return DETAIL_KEYS.filter((k) => String(saved[k] ?? "").trim().toLowerCase() !== String(next[k] ?? "").trim().toLowerCase())
    .map((k) => ({ field: k, label: DETAIL_LABELS[k], from: String(saved[k] ?? ""), to: String(next[k] ?? "") }));
}

/** Details in a fixed order, so the same details always produce the same fingerprint. */
export function stableDetailsText(d: PartyDetails): string {
  return JSON.stringify(DETAIL_KEYS.map((k) => [k, String(d[k] ?? "").trim()]));
}

/* ------------------------------------------------------------- transfers */

export type TransferKind = "full" | "partial";
export type InvestmentAmounts = { commitmentCents: number | null; requestedCents: number | null; fundedCents: number | null };

/** What the investor holds today: the commitment, or the first amount entered when no commitment is saved. */
export function holdingCents(a: InvestmentAmounts): number {
  return Math.max(0, Number(a.commitmentCents ?? a.requestedCents ?? 0));
}

/** A full transfer moves everything; a partial transfer moves the entered commitment and its share of money received unless one is typed. */
export function transferAmounts(input: { kind: TransferKind; from: InvestmentAmounts; commitmentCents?: number | null; fundedCents?: number | null }): { commitmentCents: number; fundedCents: number } {
  const holding = holdingCents(input.from);
  const funded = Math.max(0, Number(input.from.fundedCents ?? 0));
  if (input.kind === "full") return { commitmentCents: holding, fundedCents: funded };
  const commitment = Math.max(0, Math.round(Number(input.commitmentCents ?? 0)));
  const share = input.fundedCents != null ? Math.max(0, Math.round(Number(input.fundedCents))) : holding > 0 ? Math.min(funded, Math.round((funded * commitment) / holding)) : 0;
  return { commitmentCents: commitment, fundedCents: share };
}

export function transferProblem(input: {
  kind: TransferKind; from: InvestmentAmounts; commitmentCents: number; fundedCents: number;
  effectiveDate: string; reason: string; fromOnboardingId: string; toOnboardingId?: string | null; openTransfer?: boolean;
}): string | null {
  const holding = holdingCents(input.from);
  const funded = Math.max(0, Number(input.from.fundedCents ?? 0));
  if (input.openTransfer) return "This investor already has a transfer waiting for approval. Approve or cancel it first.";
  if (holding <= 0) return "This investor has no commitment to transfer yet. Enter their amount first.";
  if (input.toOnboardingId && input.toOnboardingId === input.fromOnboardingId) return "Choose a different investor to receive the transfer.";
  if (!Number.isFinite(input.commitmentCents) || input.commitmentCents <= 0) return "Enter the amount of commitment to transfer.";
  if (input.commitmentCents > holding) return "The transfer is more than this investor holds.";
  if (input.kind === "partial" && input.commitmentCents === holding) return "This moves everything the investor holds. Choose Full transfer instead.";
  if (input.fundedCents < 0 || input.fundedCents > funded) return "The money received to move can't be more than this investor has paid in.";
  if (input.fundedCents > input.commitmentCents) return "The money received to move can't be more than the commitment transferred.";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.effectiveDate)) return "Choose the date the transfer takes effect.";
  if (input.reason.trim().length < 3) return "Add a short reason for the transfer. It is kept with both investors' records.";
  return null;
}

/** The amounts each side shows once the transfer is approved. The database applies the same arithmetic. */
export function transferOutcome(from: InvestmentAmounts, to: InvestmentAmounts, move: { commitmentCents: number; fundedCents: number }) {
  return {
    from: { commitmentCents: holdingCents(from) - move.commitmentCents, fundedCents: Math.max(0, Number(from.fundedCents ?? 0)) - move.fundedCents },
    to: { commitmentCents: holdingCents(to) + move.commitmentCents, fundedCents: Math.max(0, Number(to.fundedCents ?? 0)) + move.fundedCents },
  };
}

export const TRANSFER_STATUS_LABELS: Record<string, string> = { requested: "Waiting for approval", completed: "Completed", cancelled: "Cancelled" };

/* ---------------------------------------------------- updated signatures */

export const SIGNATURE_UPDATE_DISCLOSURE_VERSION = 1;

/** The exact statements the investor agrees to; the saved record keeps the text they saw. */
export function signatureUpdateDisclosures(documentTitle: string): string[] {
  const title = documentTitle.trim() || "fund document";
  return [
    `I reviewed the current ${title} for this fund and the details shown above, and they are true, complete and correct.`,
    `This signature updates my earlier signature on the ${title}. My earlier signed copy stays on file as it was signed.`,
    "If I am signing for a company, trust or another person, I have the authority to sign for them.",
    "I agree to sign electronically. Typing my full legal name below is my signature and has the same effect as signing on paper.",
  ];
}

export type SignatureUpdateInput = { signerName: string; agreed: boolean; disclosureVersion: number };

export function signatureUpdateProblem(input: Partial<SignatureUpdateInput> | null | undefined): string | null {
  if (!input) return "Agree to the statements and type your full legal name to sign.";
  if (input.agreed !== true) return "Tick the box to agree to the statements before you sign.";
  if (String(input.signerName ?? "").trim().length < 2) return "Type your full legal name to sign.";
  if (input.disclosureVersion !== SIGNATURE_UPDATE_DISCLOSURE_VERSION) return "The statements were updated. Reload the page, read them again and sign.";
  return null;
}

export function signatureRequestProblem(input: { documentId: string | null | undefined; reason: string; mode: DetailMode; details: PartyDetails; openForDocument?: boolean }): string | null {
  if (!input.documentId) return "Choose the fund document that needs an updated signature.";
  if (input.openForDocument) return "An updated signature is already requested for this document. Cancel it first to send a new one.";
  if (input.reason.trim().length < 3) return "Say what isn't aligned, so the investor knows why they are signing again.";
  return detailsProblem(input.mode, "signature", input.details);
}

export const SIGNATURE_STATUS_LABELS: Record<string, string> = { open: "Waiting for the investor", signed: "Signed", cancelled: "Cancelled" };

/** Transfer recipients need approved checks, never sign-only screening exceptions. */
export function transferVerificationProblem(requirements: RequirementResult[]): string | null {
  for (const key of ["identity_verification", "aml"] as const) {
    if (requirements.find((r) => r.key === key)?.state !== "valid") return "The new holder's identity check and screening must be approved before this transfer can be approved.";
  }
  if (requirements.some((r) => ["entity_verification", "beneficial_owners"].includes(r.key) && !["valid", "not_applicable"].includes(r.state))) return "The new holder's entity and required owners or signers must be verified before this transfer can be approved.";
  return null;
}

export const UPDATED_SIGNATURE_HOLD = "Funding and acceptance are on hold until the updated signature is signed or the request is cancelled.";
/** Project the hold through the existing signature requirement, without changing signed history. */
export function signatureHoldRequirements(requirements: RequirementResult[], open: boolean): RequirementResult[] {
  if (!open) return requirements;
  const held: RequirementResult = { key: "signature", label: "Updated signature required", state: "missing", reason: UPDATED_SIGNATURE_HOLD };
  return [...requirements.filter((r) => r.key !== "signature"), held];
}
