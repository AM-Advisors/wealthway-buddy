import { describe, it, expect, vi, afterEach } from "vitest";
import { slackSendingDisabled, notifyComplianceClear } from "./ops-slack-notify.server";

afterEach(() => vi.restoreAllMocks());

describe("Slack is never contacted during tests", () => {
  it("detects test runs", () => {
    expect(slackSendingDisabled({ VITEST: "true" })).toBe(true);
    expect(slackSendingDisabled({ NODE_ENV: "test" })).toBe(true);
    expect(slackSendingDisabled({ NODE_ENV: "production" })).toBe(false);
  });
  it("does not call the Slack gateway even with keys set", async () => {
    process.env["LOVABLE_API_KEY"] ||= "x"; process.env["SLACK_API_KEY"] ||= "x";
    const f = vi.spyOn(globalThis, "fetch");
    await notifyComplianceClear({ personId: "p", personName: "Test" }).catch(() => null);
    expect(f.mock.calls.some(([u]) => String(u).includes("connector-gateway"))).toBe(false);
  });
});
