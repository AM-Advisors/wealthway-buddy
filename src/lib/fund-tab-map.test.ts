import { describe, expect, it } from "vitest";
import { FUND_TOP_TABS, normalizeFundTab, topTabFor } from "./fund-tab-map";

describe("fund tab map", () => {
  it("has separate Assets with Requests inside Activity", () => expect(FUND_TOP_TABS.map((t) => t.value)).toEqual(["overview", "setup", "investors", "documents", "approvals", "money", "closes", "regulatory", "assets", "activity"]));
  it.each([["details", "setup"], ["team", "setup"], ["todos", "overview"], ["requests", "requests"], ["calendar", "calendar"], ["regulatory", "regulatory"], ["services", "services"], ["audit", "audit"], ["capital", "distributions"], ["payments", "accounting"]])("old tab %s opens %s", (old, next) => expect(normalizeFundTab(old)).toBe(next));
  it("old Requests and Activity links open the combined tab", () => { expect(topTabFor("requests").value).toBe("activity"); expect(normalizeFundTab("activity")).toBe("open"); });
  it("calendar lives under Activity", () => expect(topTabFor("calendar").value).toBe("activity"));
  it("Close and Compliance are their own tabs", () => { expect(topTabFor("closes").value).toBe("closes"); expect(topTabFor("regulatory").value).toBe("regulatory"); });
  it.each(["banking", "transactions"])("old %s capital-call links open the combined section", (tab) => {
    expect(normalizeFundTab(tab, "capital-calls")).toBe("distributions");
    expect(normalizeFundTab(tab, "#capital-calls")).toBe("distributions");
    expect(normalizeFundTab(tab, "bank-details")).toBe(tab);
  });
  it("unknown tabs fall back to Overview", () => expect(normalizeFundTab("nope")).toBe("overview"));
  it("Assets opens its own tab without an Accounting sub-view or duplicate", () => {
    expect(topTabFor("assets").value).toBe("assets");
    expect(topTabFor("assets").group).toEqual(["assets"]);
    expect(normalizeFundTab("assets")).toBe("assets");
    expect(FUND_TOP_TABS.find((t) => t.value === "money")?.group).not.toContain("assets");
    expect(FUND_TOP_TABS.flatMap((t) => t.group).filter((tab) => tab === "assets")).toHaveLength(1);
  });
  it("Banking and Accounting are one Money tab with no duplicate views", () => {
    for (const t of ["banking", "statements", "transactions", "accounting", "distributions", "services", "forecasts"]) expect(topTabFor(t).value).toBe("money");
    expect(FUND_TOP_TABS.some((t) => t.value === "banking" || t.value === "accounting")).toBe(false);
    const all = FUND_TOP_TABS.flatMap((t) => t.group);
    expect(new Set(all).size).toBe(all.length);
    expect(normalizeFundTab("money")).toBe("accounting");
    expect(normalizeFundTab("bank_statements")).toBe("statements");
    expect(normalizeFundTab("bank_transactions")).toBe("transactions");
    expect(normalizeFundTab("payments")).toBe("accounting");
  });
});
