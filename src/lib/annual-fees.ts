import { z } from "zod";

export const ANNUAL_FEE_TYPES = [
  "franchise_tax",
  "registered_agent",
  "annual_report",
  "other",
] as const;
export type AnnualFeeType = (typeof ANNUAL_FEE_TYPES)[number];

export const ANNUAL_FEE_TYPE_LABELS: Record<AnnualFeeType, string> = {
  franchise_tax: "Franchise tax",
  registered_agent: "Registered agent",
  annual_report: "Annual report",
  other: "Other",
};

export type AnnualFeeRecord = {
  id: string;
  state: string;
  state_entity_id: string | null;
  description: string | null;
  amount_cents: number;
  due_date: string | null;
  filed_on: string | null;
  paid_on: string | null;
  confirmation_number: string | null;
  link_url: string | null;
  fee_year: number | null;
  fee_type: string;
  has_payment_pdf: boolean;
};

const day = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Enter a valid date.")
  .nullable();
export const annualFeeEntrySchema = z
  .object({
    id: z.string().uuid().nullable(),
    feeType: z.enum(ANNUAL_FEE_TYPES),
    feeYear: z
      .number()
      .int()
      .min(2000, "Enter a year from 2000 onward.")
      .max(2100, "Enter a year up to 2100."),
    state: z.string().trim().min(2, "Enter the state.").max(40),
    stateEntityId: z.string().trim().max(120, "State entity IDs must be 120 characters or fewer."),
    description: z.string().trim().max(200),
    amountCents: z.number().int().min(0, "Enter a valid amount.").max(1e10),
    dueDate: day,
    filedOn: day,
    paidOn: day,
    confirmation: z.string().trim().max(100),
    linkUrl: z
      .string()
      .trim()
      .max(1000)
      .refine((v) => !v || /^https?:\/\//i.test(v), "Use a link starting with https://"),
  })
  .superRefine((value, context) => {
    if (value.feeType === "other" && !value.description) {
      context.addIssue({
        code: "custom",
        path: ["description"],
        message: "Describe the other fee.",
      });
    }
  });
export type AnnualFeeEntry = z.infer<typeof annualFeeEntrySchema>;
export const annualFeeBatchSchema = z.object({
  fundId: z.string().uuid(),
  entries: z
    .array(annualFeeEntrySchema)
    .min(1, "Add at least one annual fee.")
    .max(50, "Save up to 50 annual fees at a time."),
});
export type AnnualFeeBatch = z.infer<typeof annualFeeBatchSchema>;

export const annualFeePaymentUploadSchema = z.object({
  fundId: z.string().uuid(),
  id: z.string().uuid(),
  fileName: z.string().trim().min(1, "Choose a payment PDF.").max(200),
  base64: z.string().min(1).max(14_000_000, "Payment PDFs must be 10 MB or smaller."),
});
export type AnnualFeePaymentUpload = z.infer<typeof annualFeePaymentUploadSchema>;

export function annualFeeTypeOf(value: string | null | undefined): AnnualFeeType {
  return (ANNUAL_FEE_TYPES as readonly string[]).includes(value ?? "")
    ? (value as AnnualFeeType)
    : "other";
}

export function annualFeeUsesFilingDate(type: AnnualFeeType): boolean {
  return type === "franchise_tax" || type === "annual_report";
}

export function annualFeeCompletionLabel(type: AnnualFeeType): string {
  return annualFeeUsesFilingDate(type) ? "Filing date" : "Payment date";
}

/** Franchise tax covers the prior year. Other annual charges use their due year by default. */
export function defaultAnnualFeeYear(
  type: AnnualFeeType,
  dueDate: string | null,
  today = new Date().toISOString().slice(0, 10),
): number {
  const source = dueDate && /^\d{4}-\d{2}-\d{2}$/.test(dueDate) ? dueDate : today;
  return Number(source.slice(0, 4)) - (type === "franchise_tax" ? 1 : 0);
}

export function annualFeeCompletedOn(
  fee: Pick<AnnualFeeRecord, "filed_on" | "paid_on">,
): string | null {
  return fee.filed_on ?? fee.paid_on;
}

export function annualFeeYearLabel(year: number | null | undefined): string {
  return year == null ? "Year not recorded" : String(year);
}

export function annualFeeTitle(
  fee: Pick<AnnualFeeRecord, "state" | "fee_type" | "fee_year">,
): string {
  const type = annualFeeTypeOf(fee.fee_type);
  return `${fee.state} ${ANNUAL_FEE_TYPE_LABELS[type]}${fee.fee_year == null ? "" : ` · ${fee.fee_year}`}`;
}

/** Copy only reusable details. Dates, confirmations and receipt links belong to one year only. */
export function copyAnnualFeeToNextYear<
  T extends {
    id: string | null;
    feeYear: number | null;
    dueDate: string | null;
    filedOn: string | null;
    paidOn: string | null;
    confirmation: string;
    linkUrl: string;
  },
>(fee: T): T {
  return {
    ...fee,
    id: null,
    feeYear: fee.feeYear == null ? null : fee.feeYear + 1,
    dueDate: null,
    filedOn: null,
    paidOn: null,
    confirmation: "",
    linkUrl: "",
  };
}
