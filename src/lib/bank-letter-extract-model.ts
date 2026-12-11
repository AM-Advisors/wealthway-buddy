/** Bank letter AI reader: schema and normalization (client-safe). Suggestions only; staff review and save. */
export type BankLetterReading = { bankName: string; accountName: string; bankAddress: string; beneficiaryAddress: string; accountNumber: string; routingNumber: string; swift: string };
const KEYS = ["bankName", "accountName", "bankAddress", "beneficiaryAddress", "accountNumber", "routingNumber", "swift"] as const;
export const BANK_LETTER_SCHEMA = {
  type: "object", additionalProperties: false, required: [...KEYS],
  properties: Object.fromEntries(KEYS.map((k) => [k, { type: "string" }])),
} as const;
export const BANK_LETTER_INSTRUCTIONS = "You read a bank wire instructions letter. Return only values printed in the document; use an empty string when a value is absent. bankName: the receiving bank (not a fintech front end if a separate bank is named as receiving bank). accountName: beneficiary/account holder name. bankAddress: receiving bank address on one line. beneficiaryAddress: beneficiary address on one line. accountNumber and routingNumber: digits only (ABA routing for domestic wires). swift: SWIFT/BIC if printed.";
const digits = (s: unknown) => String(s ?? "").replace(/\D/g, "");
const text = (s: unknown) => String(s ?? "").replace(/\s+/g, " ").trim().slice(0, 300);
export function normalizeBankLetter(raw: any): BankLetterReading {
  const routing = digits(raw?.routingNumber);
  return {
    bankName: text(raw?.bankName), accountName: text(raw?.accountName), bankAddress: text(raw?.bankAddress), beneficiaryAddress: text(raw?.beneficiaryAddress),
    accountNumber: digits(raw?.accountNumber).slice(0, 34), routingNumber: routing.length === 9 ? routing : "", swift: text(raw?.swift).replace(/\s/g, "").toUpperCase().slice(0, 11),
  };
}
