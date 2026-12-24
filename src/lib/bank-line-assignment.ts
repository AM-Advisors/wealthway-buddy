/** One related party or investment per bank line; original descriptions and category are separate. */
export type BankAssignment = { investor: string | null; asset: string | null; label: string | null; vendor: string | null };
export const emptyBankAssignment = (): BankAssignment => ({ investor: null, asset: null, label: null, vendor: null });
export function bankAssignmentFromTag(tag: any): BankAssignment {
  return { investor: tag?.onboarding_id ?? null, asset: tag?.portfolio_asset_id ?? null, label: tag?.asset_label ?? null, vendor: tag?.vendor_name ?? null };
}
export function bankAssignmentCount(value: BankAssignment): number {
  return Number(!!value.investor) + Number(!!(value.asset || (value.label && value.label !== value.vendor))) + Number(!!value.vendor);
}
export function bankAssignmentProblem(value: BankAssignment, counted: string | null = null): string | null {
  if (Number(!!value.investor) + Number(!!(value.asset || value.label)) + Number(!!value.vendor) > 1) return "Choose one vendor, investor or asset.";
  if (counted && value.investor !== counted) return "This wire already counts toward an investor's funding, so the investor cannot be changed here.";
  return null;
}
