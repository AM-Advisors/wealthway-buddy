import { describe, expect, it } from "vitest";
import { providerFailureAlert } from "./delivery-alert-model";

describe("providerFailureAlert", () => {
  it("alerts on a bounce and carries the reason", () => {
    expect(providerFailureAlert("hard_bounce", "550 no such user")).toEqual({ eventLabel: "Bounced", detail: "The mailbox rejected this message. Check the email address before sending again. Reason given: 550 no such user" });
  });
  it("alerts on blocked, invalid and spam reports", () => {
    expect(providerFailureAlert("blocked")?.eventLabel).toBe("Blocked");
    expect(providerFailureAlert("invalid_email")?.eventLabel).toBe("Invalid address");
    expect(providerFailureAlert("spam")?.eventLabel).toBe("Marked as spam");
  });
  it("stays quiet for delivered, opened and clicked messages", () => {
    for (const event of ["delivered", "opened", "click", "request", "deferred"]) expect(providerFailureAlert(event)).toBeNull();
  });
  it("never alerts about a failed alert", () => {
    expect(providerFailureAlert("hard_bounce", null, ["delivery-alert"])).toBeNull();
    expect(providerFailureAlert("hard_bounce", null, "delivery-alert")).toBeNull();
  });
});
