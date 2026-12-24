import { describe, expect, it } from "vitest";
import { amendmentEmailDecision } from "./amendment-email";

const now = new Date("2026-12-24T12:00:00Z");
describe("amendment signature emails", () => {
  it("emails each signer once when the amendment is saved", () => {
    expect(amendmentEmailDecision({ email: "a@example.com", alreadySigned: false, resend: false, priorSentAt: [], now })).toBe("send");
    expect(amendmentEmailDecision({ email: "a@example.com", alreadySigned: false, resend: false, priorSentAt: ["2026-12-20T12:00:00Z"], now })).toBe("already_sent");
  });
  it("resends at most once a day", () => {
    expect(amendmentEmailDecision({ email: "a@example.com", alreadySigned: false, resend: true, priorSentAt: ["2026-12-24T09:00:00Z"], now })).toBe("sent_today");
    expect(amendmentEmailDecision({ email: "a@example.com", alreadySigned: false, resend: true, priorSentAt: ["2026-12-22T09:00:00Z"], now })).toBe("send");
  });
  it("never emails someone who signed or has no address", () => {
    expect(amendmentEmailDecision({ email: "a@example.com", alreadySigned: true, resend: true, priorSentAt: [], now })).toBe("already_signed");
    expect(amendmentEmailDecision({ email: " ", alreadySigned: false, resend: false, priorSentAt: [], now })).toBe("no_email");
  });
});
