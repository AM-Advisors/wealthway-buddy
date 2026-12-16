import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { managerTourSteps } from "@/lib/manager-tour";
import { DEMO_FUND, DEMO_PAGES, demoStops, firstStopOn } from "./demo-fund";
import { DEMO_URL, demoEmail, firstName } from "./demo-link";

describe("public demo fund", () => {
  it("covers every screen of the signed-in guided tour, in the same words", () => {
    const tour = managerTourSteps({ hasFund: true }).filter((s) => s.page !== null && s.id !== "welcome");
    const stops = demoStops();
    for (const step of tour) {
      const stop = stops.find((s) => s.id === step.id);
      expect(stop, step.id).toBeDefined();
      expect(stop?.title).toBe(step.title);
      expect(stop?.body).toBe(step.body);
    }
    const tourPages = new Set(tour.map((s) => s.page));
    expect(new Set(DEMO_PAGES.map((p) => p.page))).toEqual(tourPages);
  });
  it("opens each menu item on a stop of that page", () => {
    const stops = demoStops();
    for (const { page } of DEMO_PAGES) expect(stops[firstStopOn(stops, page)]?.page).toBe(page);
  });
  it("money received adds up to the wires shown", () => {
    expect(DEMO_FUND.money.reduce((s, m) => s + m.amountCents, 0)).toBe(DEMO_FUND.receivedCents);
    expect(DEMO_FUND.investors.reduce((s, i) => s + i.amountCents, 0)).toBe(DEMO_FUND.committedCents);
  });
  it("never reaches the server or names an outside platform", () => {
    for (const f of ["src/lib/demo/demo-fund.ts", "src/components/demo/demo-fund.tsx", "src/routes/demo.fund.tsx", "src/routes/demo.index.tsx"]) {
      const src = readFileSync(f, "utf8");
      expect(src, f).not.toMatch(/useServerFn|createServerFn|\.functions"|supabase/);
      expect(src, f).not.toMatch(/Didit|Plaid|Mercury|\bBox\b/);
    }
  });
});

describe("demo email", () => {
  it("links to the public demo page and greets by first name", () => {
    const e = demoEmail("Ada Lovelace");
    expect(DEMO_URL).toBe("https://www.harmonious.co/demo");
    expect(e.body).toContain("Hi Ada,");
    expect(e.body).toContain(DEMO_URL);
    expect(e.html).toContain(`href="${DEMO_URL}"`);
    expect(demoEmail(null).body).toContain("Hi there,");
    expect(firstName("  ")).toBeNull();
  });
  it("escapes the name and makes no response-time promise", () => {
    const e = demoEmail("<b>x</b> y");
    expect(e.html).not.toContain("<b>x</b>");
    expect(e.body).not.toMatch(/business day|within \d+|hours/i);
  });
});
