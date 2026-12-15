import { annualFeeBatchSchema, type AnnualFeeBatch } from "@/lib/annual-fees";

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
