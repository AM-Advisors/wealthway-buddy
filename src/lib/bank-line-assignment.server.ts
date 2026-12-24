import { assertFund, db } from "./fund-tabs.server";
import { bankAssignmentFromTag, bankAssignmentProblem, type BankAssignment } from "./bank-line-assignment";

/** Caller has a live exact-fund grant; the database locks, compares and clears all fields in one transaction. */
export async function saveBankAssignment(uid: string, fundId: string, txId: string, value: BankAssignment, expected?: BankAssignment) {
  await assertFund(uid, fundId);
  const problem = bankAssignmentProblem(value);
  if (problem) throw new Error(problem);
  const d = await db();
  const { data: prior, error: readError } = await d.from("fund_transaction_tags").select("*").eq("offering_id", fundId).eq("bank_transaction_id", txId).maybeSingle();
  if (readError) throw new Error("Couldn't check this assignment. Try again.");
  const { error } = await d.rpc("save_bank_line_assignment", { p_fund: fundId, p_tx: txId, p_actor: uid, p_investor: value.investor, p_asset: value.asset, p_label: value.label, p_vendor: value.vendor, p_expected: expected ?? bankAssignmentFromTag(prior) });
  if (error) throw new Error(error.message || "Couldn't save this assignment. Try again.");
}
