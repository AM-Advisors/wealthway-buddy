import { expect, it } from "vitest";
import { routineApprovalAllowed, routineApprovalType, routineLockedEditAllowed, ROUTINE_APPROVAL_ACTIONS } from "./routine-approval-policy";
it.each(ROUTINE_APPROVAL_ACTIONS)("permits one existing authorized approver for %s", (action) => {
  expect(routineApprovalAllowed(action, true)).toBe(true);
  expect(routineApprovalAllowed(action, false)).toBe(false);
});
it.each(["payment", "banking", "tax_filing", "accreditation", "identity", "access_grant", "unknown"])("does not waive protected or unclassified action %s", (action) => {
  expect(routineApprovalAllowed(action, true)).toBe(false);
});
it("only simplifies known nonfinancial Approval Center categories", () => {
  expect(routineApprovalType("SERVICE_CHANGE")).toBe(true);
  expect(routineApprovalType("ENTITY_ACTION")).toBe(true);
  expect(routineApprovalType("SERVICE_CHANGE", 100)).toBe(false);
  expect(routineApprovalType("ENTITY_ACTION", 0)).toBe(false);
  for (const type of ["PAYMENT", "BANKING", "NAV", "REPORT_RELEASE", "REGULATORY", "INVESTOR_TRANSFER", "OTHER"]) expect(routineApprovalType(type)).toBe(false);
});
it("allows one authorized save for routine fund setup corrections", () => {
  for (const action of ["fund_fields", "legal_name", "economics", "administration"]) expect(routineLockedEditAllowed(action)).toBe(true);
});
it("keeps investor, client and EIN corrections protected", () => {
  for (const action of ["investor", "client", "ein", "unknown"]) expect(routineLockedEditAllowed(action)).toBe(false);
});
