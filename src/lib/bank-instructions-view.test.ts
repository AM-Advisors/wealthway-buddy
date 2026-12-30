import { describe, expect, it } from "vitest";
import { bankStatusLabel, bankViewAllowed, enteredByLabel, splitBankVersions } from "./bank-instructions-view";

describe("full bank instructions", () => {
  it("only Harmonious and the fund's own manager may open them", () => {
    expect(bankViewAllowed("harmonious")).toBe(true);
    expect(bankViewAllowed("manager")).toBe(true);
    expect(bankViewAllowed("investor")).toBe(false);
  });
  it("keeps entries in use apart from replaced or removed ones, newest first", () => {
    const rows = [
      { id: "a", status: "superseded", version: 1, createdAt: "2026-12-24T00:00:00Z" },
      { id: "b", status: "pending_verification", version: 2, createdAt: "2026-12-28T00:00:00Z" },
      { id: "c", status: "approved", version: 3, createdAt: "2026-12-29T00:00:00Z" },
      { id: "d", status: "revoked", version: 4, createdAt: "2026-12-30T00:00:00Z" },
    ];
    const s = splitBankVersions(rows);
    expect(s.current.map((r) => r.id)).toEqual(["c", "b"]);
    expect(s.earlier.map((r) => r.id)).toEqual(["d", "a"]);
  });
  it("says plainly where each entry stands and who entered it", () => {
    expect(bankStatusLabel("approved", "verified")).toBe("Confirmed");
    expect(bankStatusLabel("pending_verification", "unverified")).toBe("Waiting to be confirmed");
    expect(bankStatusLabel("revoked", "unverified")).toBe("Removed");
    expect(enteredByLabel("manager", false)).toBe("Fund manager");
    expect(enteredByLabel(null, true)).toBe("Investor, from their own login");
  });
});
