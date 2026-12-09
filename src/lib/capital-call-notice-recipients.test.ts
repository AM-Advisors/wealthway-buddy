import { describe, expect, it } from "vitest";
import { noticeCc, noticeLines, noticeRecipientEmail } from "./capital-call-notice-recipients";

describe("capital call notice recipients", () => {
  it("emails only included investors with an amount due", () => {
    const lines = [
      { id: "a", participating: true, called_cents: 100, investor_user_id: "u1" },
      { id: "b", participating: false, called_cents: 100, investor_user_id: "u2" },
      { id: "c", participating: true, called_cents: 0, fee_cents: 0, investor_user_id: "u3" },
      { id: "d", participating: true, called_cents: 0, fee_cents: 50, investor_user_id: "u4" },
    ];
    expect(noticeLines(lines).map((l) => l.id)).toEqual(["a", "d"]);
  });
  it("copies fund managers but never Harmonious staff or the investor", () => {
    expect(noticeCc(["Nick@Fund.com", "nick@fund.com", "jenner@harmonious.co", "inv@x.com"], "inv@x.com")).toEqual(["nick@fund.com"]);
  });
  it("includes an investor without a linked login", () => {
    expect(noticeLines([{ id: "no-login", participating: true, total_due_cents: 619227, investor_user_id: null }])).toHaveLength(1);
    expect(noticeRecipientEmail("Investor@example.com", null)).toBe("investor@example.com");
  });
  it("uses the recorded investor email rather than a stale login email", () => {
    expect(noticeRecipientEmail("recorded@example.com", "old@example.com")).toBe("recorded@example.com");
  });
  it("keeps legacy login-only notices working and rejects invalid addresses", () => {
    expect(noticeRecipientEmail(null, "legacy@example.com")).toBe("legacy@example.com");
    expect(noticeRecipientEmail("invalid", "legacy@example.com")).toBeNull();
    expect(noticeRecipientEmail(null, null)).toBeNull();
  });
});
