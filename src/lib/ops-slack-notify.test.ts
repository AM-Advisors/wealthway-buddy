import { describe, expect, it } from "vitest";
import { buildMessage, dedupeKey, pickOwner } from "@/lib/ops-slack-notify.server";

describe("ops slack notify", () => {
  it("tags operations first, then account manager, else nobody", () => {
    expect(pickOwner([{ role: "account_manager", userId: "am" }, { role: "operations", userId: "op" }])).toEqual({ userId: "op", role: "operations" });
    expect(pickOwner([{ role: "account_manager", userId: "am" }, { role: "operations", userId: null }])?.userId).toBe("am");
    expect(pickOwner([{ role: "sales", userId: "s" }])).toBeNull();
  });
  it("suppresses repeats within five minutes", () => {
    const n = { kind: "k", ref: "r", title: "t" };
    expect(dedupeKey(n, 1_000)).toBe(dedupeKey(n, 200_000));
    expect(dedupeKey(n, 1_000)).not.toBe(dedupeKey(n, 400_000));
  });
  it("message carries only allow-listed fields", () => {
    const m = buildMessage({ title: "Doc", place: "ROAS Hedge LP", submitter: "Ross", mention: null, url: "https://x", when: "now" });
    expect(JSON.stringify(m)).toContain("No Operations owner assigned");
    expect(Object.keys(m)).toEqual(["text", "blocks"]);
    expect(JSON.stringify(m)).toContain("Action required");
    expect(JSON.stringify(m)).not.toContain("New submission");
    expect(JSON.stringify(m)).not.toContain("Action required - ");
  });
});

import { pickOwners as _po } from "./ops-slack-notify.server";
describe("pickOwners", () => {
  it("returns operations then account manager", () => {
    expect(_po([{ role: "account_manager", userId: "b" }, { role: "operations", userId: "a" }])).toEqual([{ userId: "a", role: "operations" }, { userId: "b", role: "account_manager" }]);
  });
});

import { actorLine, investorEventTitle } from "./ops-slack-notify.server";
describe("investor Slack wording", () => {
  it("names the investing party instead of the word Investor", () => {
    expect(investorEventTitle("signature_completed", "Christofer Par")).toBe("Christofer Par signed subscription documents");
    expect(investorEventTitle("signature_completed", "Christofer Par", true)).toBe("Christofer Par's subscription documents are fully signed");
    expect(investorEventTitle("signature_completed", "  ")).toBe("Investor signed subscription documents");
    expect(investorEventTitle("not_an_alert", "X")).toBeNull();
  });
  it("never says someone", () => {
    expect(actorLine({ completed: true, submitter: null, when: "Nov 23, 5:51 PM" })).toBe("Nov 23, 5:51 PM");
    expect(actorLine({ completed: true, submitter: "Thomas", automatic: true, when: "now" })).toBe("now");
    expect(actorLine({ completed: true, submitter: "Christofer Par", when: "now" })).toBe("Completed by Christofer Par · now");
    expect(JSON.stringify(buildMessage({ title: "t", place: "p", submitter: null, mention: null, url: "https://x", when: "now", completed: true }))).not.toContain("someone");
  });
});

import { alertTaskRows, resolveVerificationAlertContext } from "./ops-slack-notify.server";
describe("alert to-do tasks", () => {
  it("gives each tagged person one open task linking to the item", () => {
    const rows = alertTaskRows({ key: "k1", owners: ["u1", "u1", "u2"], title: "Approval needed: Capital call", place: "Flagger", url: "https://x/ops", offeringId: "f", clientId: null, createdBy: null });
    expect(rows.map((r) => r.assignee_user_id)).toEqual(["u1", "u2"]);
    expect(rows[0]!.status).toBe("open");
    expect(rows[0]!.description).toContain("https://x/ops");
    expect(rows[0]!.source_ref).not.toBe(rows[1]!.source_ref);
  });
});

describe("resolveVerificationAlertContext", () => {
  const mockDb = (tables: Record<string, any[]>) => ({
    from: (table: string) => {
      let rows = [...(tables[table] ?? [])];
      const q: any = {
        select: () => q,
        eq: (k: string, v: any) => { rows = rows.filter((r) => r[k] === v); return q; },
        is: (k: string, v: any) => { rows = rows.filter((r) => (r[k] ?? null) === v); return q; },
        order: () => q,
        limit: (n: number) => { rows = rows.slice(0, n); return q; },
        maybeSingle: async () => ({ data: rows[0] ?? null, error: null }),
      };
      return q;
    },
  });

  it("resolves person name from persons when profiles.legal_name is blank and finds their active fund", async () => {
    const db = mockDb({
      profiles: [{ user_id: "u1", legal_name: "   " }],
      persons: [{ id: "p1", user_id: "u1", legal_first_name: "Jordan", legal_middle_name: null, legal_last_name: "Rivera" }],
      investor_onboardings: [{ id: "ob1", offering_id: "fund-1", person_id: "p1", investment_profile_id: "ip1", investor_user_id: "u1", removed_at: null }],
    });
    const res = await resolveVerificationAlertContext(db, { check: "KYC", status: "review", ref: "c1", subjectUserId: "u1", account: true });
    expect(res).toEqual({
      subjectName: "Jordan Rivera",
      offeringId: "fund-1",
      clientId: null,
      path: "/ops/fund/fund-1/investor/ob1",
    });
  });

  it("resolves entity legal name, fund, and direct link for business KYB checks", async () => {
    const db = mockDb({
      entity_verifications: [{ profile_id: "ip-llc", legal_name: "Oakridge Holdings LLC" }],
      investor_onboardings: [{ id: "ob2", offering_id: "fund-2", person_id: "p2", investment_profile_id: "ip-llc", investor_user_id: "u2", removed_at: null }],
    });
    const res = await resolveVerificationAlertContext(db, { check: "KYB", status: "review", ref: "ev1", subjectProfileId: "ip-llc" });
    expect(res).toEqual({
      subjectName: "Oakridge Holdings LLC",
      offeringId: "fund-2",
      clientId: null,
      path: "/ops/fund/fund-2/investor/ob2",
    });
  });

  it("falls back to client membership when an account has no fund onboarding", async () => {
    const db = mockDb({
      profiles: [{ user_id: "u3", legal_name: "Morgan Lee" }],
      client_users: [{ user_id: "u3", client_id: "client-9", revoked_at: null }],
    });
    const res = await resolveVerificationAlertContext(db, { check: "KYC", status: "review", ref: "c3", subjectUserId: "u3", account: true, path: "/ops/investors/u3?tab=identity" });
    expect(res).toEqual({
      subjectName: "Morgan Lee",
      offeringId: null,
      clientId: "client-9",
      path: "/ops/investors/u3?tab=identity",
    });
  });

  it("falls back to the ID check name before email when no legal name is saved", async () => {
    const db = mockDb({
      profiles: [{ user_id: "u4", legal_name: "", email: "casey@example.com" }],
      account_identity_checks: [{ user_id: "u4", review_details: { idDocument: { fullName: "Casey Example" } } }],
    });
    const res = await resolveVerificationAlertContext(db, { check: "KYC", status: "declined", ref: "c4", subjectUserId: "u4", account: true });
    expect(res.subjectName).toBe("Casey Example");
  });

  it("falls back to account email when neither legal name nor ID check name is available", async () => {
    const db = mockDb({
      profiles: [{ user_id: "u5", legal_name: null, email: "newuser@example.com" }],
    });
    const res = await resolveVerificationAlertContext(db, { check: "KYC", status: "failed", ref: "c5", subjectUserId: "u5", account: true });
    expect(res.subjectName).toBe("newuser@example.com");
  });
});
