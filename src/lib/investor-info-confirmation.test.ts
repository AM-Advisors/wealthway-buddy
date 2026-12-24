import { describe, expect, it } from "vitest";
import { copyChoices, copySummaryLines, resolveCopyRecipients, addressLine, askProblem, confirmationEligible, confirmationState, confirmationSummary, detailLine, includedInAskAll } from "./investor-info-confirmation";

const investor = { removedAt: null, mergedInto: null, isTest: false, fundedCents: 10_000_000, acceptedAt: null, closedAt: null };
const now = new Date("2026-12-24T15:00:00Z");

describe("asking investors to confirm their information", () => {
  it("asks investors who hold a place in the fund, never removed, merged or test investors", () => {
    expect(confirmationEligible(investor)).toBe(true);
    expect(confirmationEligible({ ...investor, fundedCents: 0, acceptedAt: "2026-01-01T00:00:00Z" })).toBe(true);
    expect(confirmationEligible({ ...investor, fundedCents: 0 })).toBe(false);
    expect(confirmationEligible({ ...investor, isTest: true })).toBe(false);
    expect(confirmationEligible({ ...investor, removedAt: "2026-01-01T00:00:00Z" })).toBe(false);
    expect(confirmationEligible({ ...investor, mergedInto: "x" })).toBe(false);
  });
  it("shows not asked, waiting, then confirmed", () => {
    expect(confirmationState(null)).toBe("not_asked");
    expect(confirmationState({ requestedAt: "2026-12-20T00:00:00Z", lastEmailedAt: null, emailOutcome: null, confirmedAt: null })).toBe("asked");
    expect(confirmationState({ requestedAt: "2026-12-20T00:00:00Z", lastEmailedAt: null, emailOutcome: "sent", confirmedAt: "2026-12-21T00:00:00Z" })).toBe("confirmed");
  });
  it("emails one investor at most once a day, and only a sent email counts", () => {
    const sentToday = { requestedAt: "2026-12-24T10:00:00Z", lastEmailedAt: "2026-12-24T10:00:00Z", emailOutcome: "sent", confirmedAt: null };
    expect(askProblem(sentToday, now)).toMatch(/already emailed today/);
    expect(askProblem({ ...sentToday, emailOutcome: "not_sent" }, now)).toBeNull();
    expect(askProblem({ ...sentToday, lastEmailedAt: "2026-12-23T10:00:00Z" }, now)).toBeNull();
    expect(askProblem(null, now)).toBeNull();
  });
  it("ask all skips investors who confirmed in the last 30 days and includes older confirmations", () => {
    const base = { requestedAt: "2026-11-01T00:00:00Z", lastEmailedAt: "2026-11-01T00:00:00Z", emailOutcome: "sent" };
    expect(includedInAskAll({ ...base, confirmedAt: "2026-12-10T00:00:00Z" }, now)).toBe(false);
    expect(includedInAskAll({ ...base, confirmedAt: "2026-11-02T00:00:00Z" }, now)).toBe(true);
    expect(includedInAskAll({ ...base, confirmedAt: null }, now)).toBe(true);
    expect(includedInAskAll(null, now)).toBe(true);
  });
  it("summarizes progress and marks blank details as not on file", () => {
    expect(confirmationSummary({ total: 67, confirmed: 20, asked: 40 })).toBe("20 of 67 confirmed · 40 waiting for the investor · 7 not asked yet");
    expect(confirmationSummary({ total: 0, confirmed: 0, asked: 0 })).toBe("This fund has no investors to ask yet.");
    expect(detailLine("Phone", " ")).toEqual({ label: "Phone", value: "Not on file", missing: true });
    expect(addressLine({ address_line1: "1 Example St", city: "Austin", region: "TX", postal_code: "78701", country: "US" })).toBe("1 Example St, Austin, TX 78701, US");
  });
});

describe("payment hold while a confirmation is open", () => {
  const asked = { requestedAt: "2026-12-20T00:00:00Z", lastEmailedAt: "2026-12-20T00:00:00Z", emailOutcome: "sent", confirmedAt: null };
  it("holds only investors who were asked and have not confirmed", async () => {
    const { confirmationHoldsPayment } = await import("./investor-info-confirmation");
    expect(confirmationHoldsPayment(null)).toBe(false);
    expect(confirmationHoldsPayment(asked)).toBe(true);
    expect(confirmationHoldsPayment({ ...asked, emailOutcome: "no_email", lastEmailedAt: null })).toBe(true);
    expect(confirmationHoldsPayment({ ...asked, confirmedAt: "2026-12-21T00:00:00Z" })).toBe(false);
  });
  it("releases the hold only with a Harmonious override and a real reason", async () => {
    const { confirmationHoldsPayment, overrideReasonProblem } = await import("./investor-info-confirmation");
    expect(confirmationHoldsPayment({ ...asked, holdOverriddenAt: "2026-12-22T00:00:00Z" })).toBe(false);
    expect(overrideReasonProblem("ok")).toMatch(/at least 10 characters/);
    expect(overrideReasonProblem("Confirmed by phone with the investor")).toBeNull();
  });
});

describe("summary copies for the fund team", () => {
  const team = [
    { email: "Kyle@1836.test", full_name: "Kyle Example", removed_at: null },
    { email: "lyndsey@1836.test", full_name: "Lyndsey Example", removed_at: null },
    { email: "gone@1836.test", full_name: "Former Member", removed_at: "2026-01-01T00:00:00Z" },
    { email: null, full_name: "No Email", removed_at: null },
  ];
  it("offers only current fund team members with an email", () => {
    expect(copyChoices(team).map((c) => c.email)).toEqual(["kyle@1836.test", "lyndsey@1836.test"]);
  });
  it("refuses a copy to anyone not on the fund team, including removed members", () => {
    const choices = copyChoices(team);
    expect(resolveCopyRecipients(["KYLE@1836.test", "lyndsey@1836.test"], choices).recipients).toHaveLength(2);
    expect(resolveCopyRecipients(["kyle@1836.test", "outsider@example.test"], choices)).toMatchObject({ recipients: [], problem: expect.stringMatching(/fund's team/) });
    expect(resolveCopyRecipients(["gone@1836.test"], choices).problem).not.toBeNull();
    expect(resolveCopyRecipients(null, choices)).toEqual({ recipients: [], problem: null });
  });
  it("summarizes who was asked and what is missing without any link", () => {
    const lines = copySummaryLines([
      { name: "Blake", outcome: "no_email", items: ["Account setup"] },
      { name: "Avery", outcome: "sent", items: ["Bank account", "Tax form"] },
    ]);
    expect(lines).toEqual(["Avery: Emailed. Still needs: Bank account, Tax form", "Blake: Not emailed, no email on file. Still needs: Account setup"]);
    expect(lines.join(" ")).not.toMatch(/http|onboard/);
  });
});
