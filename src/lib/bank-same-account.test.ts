import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { currentBankAccounts, destinationAccountKey, destinationMissingError, hasDifferentAccounts, sameAccountOpenEntries } from "./distributions-model";
import { otherMethodsText } from "./bank-method-text";

const dest = (o: Record<string, unknown> = {}) => ({ method: "wire", beneficiaryName: "Pat Example", bankName: "Chase", accountNumber: "000123458500", routingNumber: "021000021", ...o });
const row = (o: Record<string, unknown>) => ({ id: "a", method: "wire", status: "pending_verification", version: 1, accountKey: destinationAccountKey(dest()), maskedRouting: "••••0021", profileId: "p1", ...o });

describe("wire and ACH into one account are the same bank details", () => {
  it("shares one account key across method, routing number and bank wording", () => {
    expect(destinationAccountKey(dest({ method: "ach", routingNumber: "111000614", bankName: "JPMorgan Chase" }))).toBe(destinationAccountKey(dest()));
    expect(destinationAccountKey(dest({ accountNumber: "0001 2345-8500", beneficiaryName: " pat  example " }))).toBe(destinationAccountKey(dest()));
  });
  it("a retyped account name on the same account is still the same account", () => {
    expect(destinationAccountKey(dest({ beneficiaryName: "Patricia Q Example" }))).toBe(destinationAccountKey(dest()));
  });
  it("a different account number is a different account", () => {
    expect(destinationAccountKey(dest({ accountNumber: "999" }))).not.toBe(destinationAccountKey(dest()));
  });
  it("saving wire then ACH for one account leaves one entry waiting", () => {
    const wire = row({ id: "wire" });
    const replaced = sameAccountOpenEntries([wire], destinationAccountKey(dest({ method: "ach", routingNumber: "111000614" })), "p1");
    expect(replaced.map((r) => r.id)).toEqual(["wire"]);
  });
  it("never replaces confirmed details, another account or another investing profile", () => {
    const key = destinationAccountKey(dest());
    expect(sameAccountOpenEntries([row({ status: "approved" })], key, "p1")).toEqual([]);
    expect(sameAccountOpenEntries([row({ accountKey: "other" })], key, "p1")).toEqual([]);
    expect(sameAccountOpenEntries([row({ profileId: "p2" })], key, "p1")).toEqual([]);
  });
  it("shows the account once with both methods and their routing numbers", () => {
    const list = currentBankAccounts([row({ id: "new", method: "ach", version: 2, maskedRouting: "••••0614" }), row({ id: "old", status: "superseded" })]);
    expect(list).toHaveLength(1);
    expect(list[0]!.otherMethods).toEqual([{ method: "wire", maskedRouting: "••••0021" }]);
    expect(otherMethodsText(list[0]!.otherMethods)).toMatch(/same account also saved for wire \(routing ending 0021\)/);
    expect(otherMethodsText(list[0]!.otherMethods)).not.toMatch(/mismatch|conflict|differ/i);
  });
  it("only two different accounts count as a difference to review", () => {
    expect(hasDifferentAccounts([row({ id: "1" }), row({ id: "2", method: "ach" })])).toBe(false);
    expect(hasDifferentAccounts([row({ id: "1" }), row({ id: "2", accountKey: "999" })])).toBe(true);
  });
});

describe("empty bank details are refused", () => {
  it("needs an account number and a routing number", () => {
    expect(destinationMissingError(dest({ accountNumber: "", routingNumber: "" }))).toMatch(/account number/);
    expect(destinationMissingError(dest({ routingNumber: " " }))).toMatch(/routing number/);
    expect(destinationMissingError(dest())).toBeNull();
    expect(destinationMissingError(dest({ method: "custodian", routingNumber: "" }))).toBeNull();
  });
  it("is checked on the server before anything is saved", () => {
    const src = readFileSync("src/lib/distributions.server.ts", "utf8");
    expect(src.indexOf("destinationMissingError(input.destination)")).toBeGreaterThan(0);
    expect(src.indexOf("destinationMissingError(input.destination)")).toBeLessThan(src.indexOf('.from("investor_payment_instructions")\n    .insert('));
  });
});
