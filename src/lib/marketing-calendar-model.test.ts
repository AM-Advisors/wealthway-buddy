import { describe, expect, it } from "vitest";
import { entryOnPlatform, entryShown, mergeCalendar, parseCalendarShow, type PublishRow } from "./marketing-calendar-model";

const row = (kind: "post" | "email", id: string, at: string, extra: Partial<PublishRow> = {}): PublishRow =>
  ({ kind, id, title: id, status: "scheduled", channels: kind === "email" ? ["email"] : ["linkedin"], at, campaignId: null, source: null, canApprove: false, ...extra });

describe("one marketing calendar", () => {
  it("shows a planned item and its linked post once", () => {
    const entries = mergeCalendar([{ id: "a", publish_at: "2026-12-16T15:00:00Z", post_id: "p1" }], [row("post", "p1", "2026-12-16T15:00:00Z"), row("email", "e1", "2026-12-17T15:00:00Z")]);
    expect(entries.map((e) => e.key)).toEqual(["plan:a", "email:e1"]);
    expect(entries[0]!.publish.map((r) => r.id)).toEqual(["p1"]);
  });

  it("never attaches one post to two planned items", () => {
    const entries = mergeCalendar([{ id: "a", publish_at: "2026-12-16T15:00:00Z", post_id: "p1" }, { id: "b", publish_at: "2026-12-16T16:00:00Z", post_id: "p1" }], [row("post", "p1", "2026-12-16T15:00:00Z")]);
    expect(entries.map((e) => e.publish.length)).toEqual([1, 0]);
  });

  it("places an undated planned item on its linked email's date", () => {
    const [e] = mergeCalendar([{ id: "a", publish_at: null, email_id: "e1" }], [row("email", "e1", "2026-12-18T15:00:00Z")]);
    expect(e!.at).toBe("2026-12-18T15:00:00Z");
  });

  it("filters by what to show and by platform", () => {
    const [planOnly, linked, loose] = mergeCalendar(
      [{ id: "a", publish_at: "2026-12-01T00:00:00Z", platforms: ["website"] }, { id: "b", publish_at: "2026-12-02T00:00:00Z", post_id: "p1", campaign_id: "c1" }],
      [row("post", "p1", "2026-12-02T00:00:00Z"), row("email", "e1", "2026-12-03T00:00:00Z")],
    );
    expect([planOnly, linked, loose].map((e) => entryShown(e!, "plan"))).toEqual([true, true, false]);
    expect([planOnly, linked, loose].map((e) => entryShown(e!, "posts"))).toEqual([false, true, false]);
    expect([planOnly, linked, loose].map((e) => entryShown(e!, "emails"))).toEqual([false, false, true]);
    expect([planOnly, linked, loose].map((e) => entryShown(e!, "campaigns"))).toEqual([false, true, false]);
    expect(entryOnPlatform(planOnly!, "website")).toBe(true);
    expect(entryOnPlatform(loose!, "linkedin")).toBe(false);
  });

  it("falls back to All for an unknown filter in the address", () => {
    expect(parseCalendarShow("nonsense")).toBe("all");
    expect(parseCalendarShow("emails")).toBe("emails");
  });
});
