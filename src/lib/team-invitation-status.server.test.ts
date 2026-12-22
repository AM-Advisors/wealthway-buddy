import { describe, expect, it } from "vitest";
import { memberInvitationSummary } from "./team-invitation-status.server";
function database(rows: Record<string, any[]>) {
  const reads: { table: string; filters: any[] }[] = [];
  return { reads, from(table: string) {
    const filters: any[] = []; reads.push({ table, filters });
    const q: any = { select: () => q, is: (...a: any[]) => { filters.push(a); return q; }, eq: (...a: any[]) => { filters.push(a); return q; }, ilike: (...a: any[]) => { filters.push(a); return q; }, in: (...a: any[]) => { filters.push(a); return q; }, order: () => q, limit: () => q,
      then: (resolve: any) => Promise.resolve({ data: rows[table] ?? [], error: null }).then(resolve) };
    return q;
  } };
}
const member = { id: "member", email: "a@example.test", user_id: null, invited_at: "2026-12-21" };
const send = (id: string, time: string, recipient = member.email, action = "email_sent") => ({ id, subject_id: "member", subject_kind: "fund_team_members", created_at: time, action, reason: JSON.stringify({ messageId: id, recipientEmail: recipient }) });
describe("team delivery reader", () => {
  it("reads only this fund's invitations and latest message's events", async () => {
    const d = database({ user_access_events: [send("new", "2026-12-22"), send("old", "2026-12-21")], email_tracking_events: [{ event: "request", occurred_at: "2026-12-22" }] });
    expect((await memberInvitationSummary(d, "fund", member)).emailStatus.label).toBe("Sent");
    expect(d.reads.find(r => r.table === "fund_invitations")?.filters).toContainEqual(["offering_id", "fund"]);
    expect(d.reads.find(r => r.table === "email_tracking_events")?.filters).toContainEqual(["message_id", "new"]);
  });
  it("does not expose an old recipient's receipt after an email correction", async () => {
    const d = database({ user_access_events: [send("other", "2026-12-22", "other@example.test")] });
    expect((await memberInvitationSummary(d, "fund", member)).emailStatus.label).toBe("Invited, delivery unknown");
    expect(d.reads.some(r => r.table === "email_tracking_events")).toBe(false);
  });
  it("keeps a failed latest resend separate from earlier success", async () => {
    const d = database({ user_access_events: [send("failure", "2026-12-22", member.email, "email_failed"), send("old", "2026-12-21")] });
    expect((await memberInvitationSummary(d, "fund", member)).emailStatus.label).toBe("Not sent");
  });
  it("shows accepted only from the exact fund invitation's recorded acceptance", async () => {
    const d = database({ fund_invitations: [{ id: "inv", status: "accepted", accepted_at: "2026-12-22" }] });
    expect((await memberInvitationSummary(d, "fund", member)).accountLabel).toBe("Invite accepted");
  });
});

import { beforeEach, vi } from "vitest";
import { checkTeamInvitationDelivery } from "./team-invitation-status.server";
const auth = vi.hoisted(() => ({ assertFund: vi.fn(), db: vi.fn() }));
vi.mock("./fund-tabs.server", () => auth);
describe("older team invitation lookup", () => {
  beforeEach(() => { vi.clearAllMocks(); vi.unstubAllGlobals(); vi.unstubAllEnvs(); });
  it("refuses before any lookup when the caller cannot manage the fund", async () => {
    auth.assertFund.mockRejectedValueOnce(new Error("Forbidden"));
    const fetch = vi.fn(); vi.stubGlobal("fetch", fetch);
    await expect(checkTeamInvitationDelivery("caller", "fund", "member")).rejects.toThrow("Forbidden");
    expect(auth.db).not.toHaveBeenCalled(); expect(fetch).not.toHaveBeenCalled();
  });
  it("rejects a member missing from the exact authorized fund", async () => {
    auth.assertFund.mockResolvedValueOnce({ staff: true });
    const d = database({}); auth.db.mockResolvedValueOnce(d);
    const fetch = vi.fn(); vi.stubGlobal("fetch", fetch);
    await expect(checkTeamInvitationDelivery("caller", "fund", "member")).rejects.toThrow("no email");
    expect(d.reads[0]?.filters).toContainEqual(["offering_id", "fund"]); expect(fetch).not.toHaveBeenCalled();
  });
  it("returns no reports for unrelated subjects without sending any email", async () => {
    auth.assertFund.mockResolvedValueOnce({ staff: true });
    const writes: any[] = [];
    const d: any = database({ fund_team_members: [member], offerings: [{ name: "North Fund" }] });
    const from = d.from;
    d.from = (table: string) => { const q = from(table); q.insert = (row: any) => { writes.push({ table, row }); return Promise.resolve({ error: null }); }; return q; };
    auth.db.mockResolvedValueOnce(d);
    vi.stubEnv("LOVABLE_API_KEY", "fictional"); vi.stubEnv("BREVO_API_KEY", "fictional");
    const fetch = vi.fn().mockResolvedValue(new Response(JSON.stringify({ events: [{ email: member.email, subject: "Documents for North Fund", messageId: "other", event: "opened", date: "2026-12-22T16:00:00Z" }] }), { status: 200 }));
    vi.stubGlobal("fetch", fetch);
    expect(await checkTeamInvitationDelivery("caller", "fund", "member")).toEqual({ messages: 0 });
    expect(fetch.mock.calls[0]?.[0]).toContain("/smtp/statistics/events?");
    expect(writes.map(w => w.table)).toEqual(["offering_audit_events"]);
  });
});

it("imports only the matching invitation and stores an unknown send time honestly", async () => {
  vi.clearAllMocks(); vi.unstubAllGlobals(); vi.unstubAllEnvs();
  auth.assertFund.mockResolvedValueOnce({ staff: true });
  const writes: any[] = [];
  const d: any = database({ fund_team_members: [member], offerings: [{ name: "North Fund" }] });
  const from = d.from;
  d.from = (table: string) => { const q = from(table);
    q.insert = (row: any) => { writes.push({ table, row }); return Promise.resolve({ error: null }); };
    q.upsert = (row: any) => { writes.push({ table, row }); return Promise.resolve({ error: null }); }; return q;
  };
  auth.db.mockResolvedValueOnce(d);
  vi.stubEnv("LOVABLE_API_KEY", "fictional"); vi.stubEnv("BREVO_API_KEY", "fictional");
  const fetch = vi.fn().mockResolvedValue(new Response(JSON.stringify({ events: [
    { email: member.email, subject: "You're invited to North Fund on Harmonious", messageId: "ours", event: "delivered", date: "2026-12-22T16:01:00Z" },
    { email: "another@example.test", subject: "You're invited to North Fund on Harmonious", messageId: "other", event: "opened", date: "2026-12-22T16:00:00Z" },
  ] }), { status: 200 }));
  vi.stubGlobal("fetch", fetch);
  expect(await checkTeamInvitationDelivery("caller", "fund", "member")).toEqual({ messages: 1 });
  expect(writes.filter(w => w.table === "email_tracking_events").map(w => w.row.message_id)).toEqual(["ours"]);
  const receipt = writes.find(w => w.table === "user_access_events");
  expect(JSON.parse(receipt.row.reason)).toMatchObject({ messageId: "ours", recipientEmail: member.email, sentAtKnown: false });
  expect(fetch).toHaveBeenCalledTimes(1);
  vi.unstubAllGlobals(); vi.unstubAllEnvs();
});
