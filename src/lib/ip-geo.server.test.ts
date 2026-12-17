import { afterEach, describe, expect, it, vi } from "vitest";
import { placesForIps } from "./ip-geo.server";

describe("IP location lookup concurrency", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("looks up at most four uncached addresses at once", async () => {
    let active = 0;
    let maxActive = 0;
    const fetcher = vi.fn(async () => {
      active += 1;
      maxActive = Math.max(maxActive, active);
      await new Promise((resolve) => setTimeout(resolve, 5));
      active -= 1;
      return Response.json({
        success: true,
        city: "Test City",
        country: "Test Country",
        connection: { isp: "Test Network" },
      });
    });
    vi.stubGlobal("fetch", fetcher);
    let saved: Record<string, unknown>[] = [];
    const db = {
      from: () => ({
        select: () => ({ in: async () => ({ data: [] }) }),
        upsert: async (rows: Record<string, unknown>[]) => {
          saved = rows;
          return { error: null };
        },
      }),
    };

    const ips = Array.from({ length: 8 }, (_, index) => `8.8.8.${index + 1}`);
    const places = await placesForIps(db, ips, 8);

    expect(fetcher).toHaveBeenCalledTimes(8);
    expect(maxActive).toBeLessThanOrEqual(4);
    expect(saved).toHaveLength(8);
    expect(places.size).toBe(8);
  });
});
