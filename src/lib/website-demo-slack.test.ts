import { describe, it, expect, vi } from "vitest";
import { deliverDemoAlert, demoSlackMessage, type DemoDeliveryStatus, type DemoDeliveryStore } from "./website-demo-slack";
import { readFileSync } from "node:fs";
function fixture() {
  const rows = new Map<string, DemoDeliveryStatus>();
  const store: DemoDeliveryStore = {
    async claim(id, retry) { if (retry ? rows.get(id) !== "failed" : rows.has(id)) return false; rows.set(id, "sending"); return true; },
    async finish(id, status) { rows.set(id, status); },
  };
  return { rows, store };
}
describe("website demo Slack delivery", () => {
  it("alerts once per saved request including simultaneous sends", async () => {
    const { rows, store } = fixture(); const send = vi.fn(async () => ({ ok: true, ts: "1.2" }));
    await Promise.all([deliverDemoAlert({ id: "a", intent: "spv" }, store, send), deliverDemoAlert({ id: "a", intent: "spv" }, store, send)]);
    await deliverDemoAlert({ id: "a", intent: "spv" }, store, send, true);
    expect(send).toHaveBeenCalledTimes(1); expect(rows.get("a")).toBe("sent");
  });
  it("retries only definite failures and keeps the saved request", async () => {
    const { rows, store } = fixture(); const lead = { id: "retained", intent: "other" };
    await deliverDemoAlert(lead, store, async () => ({ ok: false })); expect(rows.get(lead.id)).toBe("failed");
    await deliverDemoAlert(lead, store, async () => ({ ok: true, ts: "2.3" }), true); expect(rows.get(lead.id)).toBe("sent"); expect(lead.id).toBe("retained");
  });
  it("does not resend an ambiguous network result", async () => {
    const { rows, store } = fixture(); const send = vi.fn(async () => { throw new Error("timeout"); });
    await deliverDemoAlert({ id: "a", intent: "spv" }, store, send);
    await deliverDemoAlert({ id: "a", intent: "spv" }, store, send, true);
    expect(rows.get("a")).toBe("uncertain"); expect(send).toHaveBeenCalledTimes(1);
  });
  it("posts only allowlisted service information, never submitted contact or message", () => {
    const secret = "<@everyone> private@example.test secret";
    expect(demoSlackMessage(secret).text).not.toContain(secret);
    expect(demoSlackMessage("spv").text).toContain("Requested service: SPV");
    expect(demoSlackMessage("spv").unfurl_links).toBe(false);
  });
  it("never claims delivery when Slack omitted its message reference", async () => {
    const { rows, store } = fixture(); await deliverDemoAlert({ id: "a", intent: "other" }, store, async () => ({ ok: true })); expect(rows.get("a")).toBe("uncertain");
  });
  it("save failure exits before notification; retry rechecks Sales leadership", () => {
    const source = readFileSync("src/lib/marketing/leads.functions.ts", "utf8");
    expect(source.indexOf('throw new Error("We couldn')).toBeLessThan(source.indexOf("notifyWebsiteDemo(saved)"));
    const retry = readFileSync("src/lib/commercial-workflow.server.ts", "utf8").split("export async function retryWebsiteDemoSlack")[1]!;
    expect(retry.indexOf('actor.scope !== "all" && actor.scope !== "team"')).toBeLessThan(retry.indexOf("notifyWebsiteDemo(r.data, true)"));
    expect(readFileSync("src/lib/website-demo-slack.server.ts", "utf8")).toContain('process.env["VITEST"]');
  });
});
