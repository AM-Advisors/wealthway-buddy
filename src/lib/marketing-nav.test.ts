import { describe, expect, it } from "vitest";
import { MK_EDITORIAL_MENU, MK_MENU, MK_SECTIONS, mkMenuIsActive, mkSectionFor } from "./marketing-nav";

describe("marketing menu", () => {
  it("has six items with one calendar and one studio", () => {
    expect(MK_MENU.map((m) => m.title)).toEqual(["Home", "Studio", "Posts & email", "Calendar", "Library", "Accounts"]);
    expect(MK_SECTIONS.find((s) => s.label === "Calendar")!.tabs).toHaveLength(1);
  });

  it("lists every page in exactly one place", () => {
    const all = MK_SECTIONS.flatMap((s) => [...s.tabs.map(([to]) => to), ...Object.values(s.sub ?? {}).flatMap((v) => v.slice(1).map(([to]) => to))]);
    expect(new Set(all).size).toBe(all.length);
  });

  it("sends the old calendars and studios to their single home", () => {
    expect(mkSectionFor("/marketing/campaigns/abc")?.section.label).toBe("Calendar");
    expect(mkSectionFor("/marketing/collateral")).toMatchObject({ tab: "/marketing/design-studio", sub: "/marketing/collateral" });
    expect(mkSectionFor("/marketing/seo-clusters")).toMatchObject({ tab: "/marketing/studio/research" });
    expect(mkSectionFor("/marketing/studio/research/monitoring")?.sub).toBe("/marketing/studio/research/monitoring");
    expect(mkSectionFor("/marketing/content-studio")?.section.label).toBe("Studio");
  });

  it("highlights one menu item per page", () => {
    for (const path of ["/marketing", "/marketing/approvals", "/marketing/studio/content/x", "/marketing/posts/new", "/marketing/calendar", "/marketing/collateral", "/marketing/linkedin"]) {
      expect(MK_MENU.filter((m) => mkMenuIsActive(m.url, path)), path).toHaveLength(1);
    }
    expect(mkMenuIsActive("/marketing", "/marketing/posts")).toBe(false);
    expect(mkMenuIsActive("/marketing", "/marketing/performance")).toBe(true);
  });

  it("keeps editorial-only people to Studio and Calendar", () => {
    expect(MK_EDITORIAL_MENU.map((m) => m.url)).toEqual(["/marketing/studio", "/marketing/calendar"]);
  });
});
