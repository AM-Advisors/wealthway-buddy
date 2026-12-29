import { afterEach, describe, expect, it, vi } from "vitest";
import { decisionUrls, fetchDiditSessionDecision } from "./didit.server";

const ID = "40000000-0000-4000-8000-000000000001";
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

describe("reading a finished check", () => {
  it("tries the address for people first, then the one company checks answer on", () => {
    expect(decisionUrls(ID)).toEqual([`https://verification.didit.me/v2/session/${ID}/decision/`, `https://verification.didit.me/v3/session/${ID}/decision/`]);
  });
  it("reads a company check after the first address says not found", async () => {
    vi.stubEnv("DIDIT_API_KEY", "test-key");
    const calls: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (url: string) => { calls.push(url); return url.includes("/v3/") ? new Response(JSON.stringify({ session_kind: "business" }), { status: 200 }) : new Response("{}", { status: 404 }); }));
    expect(await fetchDiditSessionDecision(ID)).toEqual({ session_kind: "business" });
    expect(calls).toHaveLength(2);
  });
  it("does not try the second address after a failure that is not 'not found'", async () => {
    vi.stubEnv("DIDIT_API_KEY", "test-key");
    const fetchMock = vi.fn(async () => new Response("{}", { status: 500 }));
    vi.stubGlobal("fetch", fetchMock);
    expect(await fetchDiditSessionDecision(ID)).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
