/** Restore saved text; masked identifiers cannot be used as editable numbers. */
export function bankFieldsFromSaved(prior: Record<string, string>) {
  const account = /^\d+$/.test(prior["account_number"] ?? "") ? prior["account_number"] ?? "" : "";
  const routing = /^\d{9}$/.test(prior["routing_number"] ?? "") ? prior["routing_number"] ?? "" : "";
  return {
    bankName: prior["bank_name"] ?? "",
    accountName: prior["account_name"] ?? "",
    bankAddress: prior["bank_address"] ?? "",
    beneficiaryAddress: prior["beneficiary_address"] ?? "",
    account, account2: account, routing, routing2: routing,
  };
}