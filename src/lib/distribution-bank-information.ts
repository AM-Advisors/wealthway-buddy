/**
 * The bank account information sheet for a distribution: one row per investor
 * with the fields a bank asks for on an outgoing wire. Cells stay text so
 * leading zeroes survive, and a detail that was never saved stays blank.
 */
export const BANK_INFORMATION_HEADER = [
  "Beneficiary name", "Beneficiary address", "Bank name", "Bank address", "ABA routing number",
  "Account number", "Account type", "Wire amount", "Payment reference", "For Further Credit (FFC)", "Notes",
] as const;

export type BankInformationInput = {
  beneficiaryName?: string | null | undefined; fallbackName?: string | null | undefined;
  address: { line1?: string | null | undefined; line2?: string | null | undefined; city?: string | null | undefined; region?: string | null | undefined; postalCode?: string | null | undefined; country?: string | null | undefined } | null;
  bankName?: string | null | undefined; bankAddress?: string | null | undefined;
  routingNumber?: string | null | undefined; swift?: string | null | undefined;
  accountNumber?: string | null | undefined; custodianAccount?: string | null | undefined;
  accountType?: string | null | undefined; furtherCredit?: string | null | undefined;
  method: string; netCents: number; reference: string;
};

const clean = (v: string | null | undefined) => String(v ?? "").trim();

export function beneficiaryAddress(a: BankInformationInput["address"]): string {
  if (!a) return "";
  const street = [clean(a.line1), clean(a.line2)].filter(Boolean).join(", ");
  const cityLine = [clean(a.city), [clean(a.region), clean(a.postalCode)].filter(Boolean).join(" ")].filter(Boolean).join(", ");
  const country = clean(a.country);
  const showCountry = country && !["us", "usa", "united states", "united states of america"].includes(country.toLowerCase());
  return [street, cityLine, showCountry ? country : ""].filter(Boolean).join(", ");
}

export function bankInformationRow(i: BankInformationInput): string[] {
  const routing = clean(i.routingNumber);
  const swift = clean(i.swift);
  const address = beneficiaryAddress(i.address);
  const notes: string[] = [];
  if (i.method.toLowerCase() === "ach") notes.push("Saved as ACH details. Confirm the wire routing number with the investor.");
  if (!routing && swift) notes.push(`No ABA routing number saved. SWIFT code: ${swift}.`);
  else if (routing && !/^\d{9}$/.test(routing)) notes.push("Routing number is not nine digits. Check it before sending.");
  if (!address) notes.push("No beneficiary address saved.");
  if (!clean(i.bankAddress)) notes.push("Bank address not collected.");
  return [
    clean(i.beneficiaryName) || clean(i.fallbackName), address, clean(i.bankName), clean(i.bankAddress), routing,
    clean(i.accountNumber) || clean(i.custodianAccount), clean(i.accountType), (i.netCents / 100).toFixed(2),
    i.reference, clean(i.furtherCredit), notes.join(" "),
  ];
}
