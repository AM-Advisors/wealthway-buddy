import {
  annualFeeBatchSchema,
  annualFeePaymentUploadSchema,
  type AnnualFeeBatch,
  type AnnualFeePaymentUpload,
} from "@/lib/annual-fees";
import { validateUpload } from "@/lib/upload-validation";

const PAYMENT_BUCKET = "fund-compliance";
const MAX_PAYMENT_BYTES = 10 * 1024 * 1024;

type AnnualFeeDatabase = {
  rpc: (
    name: "save_fund_annual_fees",
    args: {
      _offering: string;
      _actor: string;
      _entries: Array<Record<string, string | number | null>>;
    },
  ) => Promise<{ data: { count?: number } | null; error: unknown }>;
};

/** The caller authorizes the exact fund before this service-role-only atomic write. */
export async function saveAnnualFeeBatch(
  db: AnnualFeeDatabase,
  actor: string,
  input: AnnualFeeBatch,
): Promise<{ count: number }> {
  const parsed = annualFeeBatchSchema.parse(input);
  const entries = parsed.entries.map((entry) => ({
    id: entry.id,
    fee_type: entry.feeType,
    fee_year: entry.feeYear,
    state: entry.state,
    state_entity_id: entry.stateEntityId,
    description: entry.description,
    amount_cents: entry.amountCents,
    due_date: entry.dueDate,
    filed_on: entry.filedOn,
    paid_on: entry.paidOn,
    confirmation: entry.confirmation,
    link_url: entry.linkUrl,
  }));
  const { data, error } = await db.rpc("save_fund_annual_fees", {
    _offering: parsed.fundId,
    _actor: actor,
    _entries: entries,
  });
  if (error) throw new Error("Couldn't save the annual fees. Check the entries and try again.");
  return { count: Number(data?.count ?? parsed.entries.length) };
}

type AnnualFeeRow = { id: string; file_path: string | null };
type AnnualFeeQuery = {
  select: (columns: string) => AnnualFeeQuery;
  update: (values: { file_path: string }) => AnnualFeeQuery;
  eq: (column: string, value: string) => AnnualFeeQuery;
  is: (column: string, value: null) => AnnualFeeQuery;
  maybeSingle: () => Promise<{ data: AnnualFeeRow | null; error: unknown }>;
};
type AnnualFeePaymentDatabase = {
  from: (table: "fund_franchise_fees") => AnnualFeeQuery;
  storage: {
    from: (bucket: string) => {
      upload: (
        path: string,
        bytes: Uint8Array,
        options: { contentType: string; upsert: boolean },
      ) => Promise<{ error: unknown }>;
      remove: (paths: string[]) => Promise<unknown>;
      createSignedUrl: (
        path: string,
        expiresIn: number,
      ) => Promise<{ data: { signedUrl: string } | null; error: unknown }>;
    };
  };
};

function paymentPath(input: AnnualFeePaymentUpload): string {
  const safeName = input.fileName.replace(/[^a-zA-Z0-9._-]+/g, "_");
  return `annual-fee-payments/${input.fundId}/${input.id}/${crypto.randomUUID()}-${safeName}`;
}

/** The caller authorizes the exact fund. Existing payment evidence is never overwritten. */
export async function uploadAnnualFeePayment(
  db: AnnualFeePaymentDatabase,
  input: AnnualFeePaymentUpload,
): Promise<{ ok: true }> {
  const parsed = annualFeePaymentUploadSchema.parse(input);
  const bytes = Uint8Array.from(atob(parsed.base64), (character) => character.charCodeAt(0));
  const { contentType } = validateUpload(bytes, parsed.fileName, {
    allowed: ["pdf"],
    maxBytes: MAX_PAYMENT_BYTES,
    label: "Payment PDF",
  });
  const { data: fee, error: readError } = await db
    .from("fund_franchise_fees")
    .select("id, file_path")
    .eq("id", parsed.id)
    .eq("offering_id", parsed.fundId)
    .is("removed_at", null)
    .maybeSingle();
  if (readError || !fee) throw new Error("Annual fee not found for this fund.");
  if (fee.file_path) throw new Error("A payment PDF is already attached to this fee.");

  const path = paymentPath(parsed);
  const uploaded = await db.storage
    .from(PAYMENT_BUCKET)
    .upload(path, bytes, { contentType, upsert: false });
  if (uploaded.error) throw new Error("The payment PDF couldn't be uploaded. Please try again.");

  const { data: attached, error: attachError } = await db
    .from("fund_franchise_fees")
    .update({ file_path: path })
    .eq("id", parsed.id)
    .eq("offering_id", parsed.fundId)
    .is("removed_at", null)
    .is("file_path", null)
    .select("id")
    .maybeSingle();
  if (attachError || !attached) {
    await db.storage.from(PAYMENT_BUCKET).remove([path]);
    throw new Error(
      "The fee changed before the PDF could be attached. Please review it and try again.",
    );
  }
  return { ok: true };
}

/** Short-lived access is issued only after the caller's exact-fund check. */
export async function openAnnualFeePayment(
  db: AnnualFeePaymentDatabase,
  fundId: string,
  id: string,
): Promise<{ url: string }> {
  const { data: fee, error: readError } = await db
    .from("fund_franchise_fees")
    .select("id, file_path")
    .eq("id", id)
    .eq("offering_id", fundId)
    .is("removed_at", null)
    .maybeSingle();
  if (readError || !fee?.file_path) throw new Error("No payment PDF is attached to this fee.");
  const { data, error } = await db.storage.from(PAYMENT_BUCKET).createSignedUrl(fee.file_path, 300);
  if (error || !data?.signedUrl)
    throw new Error("The payment PDF couldn't be opened. Please try again.");
  return { url: data.signedUrl };
}
