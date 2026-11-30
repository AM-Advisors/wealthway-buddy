import { afterEach, describe, expect, it, vi } from "vitest";
import { fetchWixPdf } from "./wix-investor-import.server";

const pdf = (body = "%PDF-1.4 signed copy") => new TextEncoder().encode(body);
const UGD = "https://static.wixstatic.com/ugd/b49717_42b37d554a7747f682443d77003dd945.pdf";

type Stub = { status: number; location?: string; body?: Uint8Array };
const calls: { url: string; redirect: unknown }[] = [];

function serve(routes: Record<string, Stub>) {
  calls.length = 0;
  vi.stubGlobal("fetch", async (url: string, init?: { redirect?: string }) => {
    calls.push({ url: String(url), redirect: init?.redirect });
    const r = routes[String(url)];
    if (!r) throw new Error(`unexpected fetch to ${url}`);
    const body = r.body ?? pdf();
    return {
      status: r.status,
      ok: r.status >= 200 && r.status < 300,
      headers: { get: (k: string) => (k.toLowerCase() === "location" ? r.location ?? null : null) },
      arrayBuffer: async () => body.slice().buffer,
    };
  });
}

afterEach(() => vi.unstubAllGlobals());

describe("fetchWixPdf, fictional Wix host only", () => {
  it("reads a signed PDF served directly, asking the runtime not to follow redirects itself", async () => {
    serve({ [UGD]: { status: 200 } });
    const bytes = await fetchWixPdf(UGD);
    expect(String.fromCharCode(...bytes)).toBe("%PDF-1.4 signed copy");
    expect(calls).toEqual([{ url: UGD, redirect: "manual" }]);
  });

  it("follows a redirect onto another Wix document address instead of failing the copy", async () => {
    const next = "https://static.wixstatic.com/ugd/b49717_6344f873a3ca4e97b37150e3a8198a71.pdf";
    serve({ [UGD]: { status: 302, location: next }, [next]: { status: 200, body: pdf("%PDF redirected") } });
    const bytes = await fetchWixPdf(UGD);
    expect(String.fromCharCode(...bytes)).toBe("%PDF redirected");
    expect(calls.map((c) => c.url)).toEqual([UGD, next]);
    expect(calls.every((c) => c.redirect === "manual")).toBe(true);
  });

  it("refuses a redirect off Wix's own document host without fetching the new address", async () => {
    serve({ [UGD]: { status: 302, location: "https://internal.example/secret.pdf" } });
    await expect(fetchWixPdf(UGD)).rejects.toThrow(/outside Wix's own document service/);
    expect(calls.map((c) => c.url)).toEqual([UGD]);
  });

  it("refuses a plain-http delivery address", async () => {
    serve({ [UGD]: { status: 302, location: "http://static.wixstatic.com/ugd/x.pdf" } });
    await expect(fetchWixPdf(UGD)).rejects.toThrow(/outside Wix's own document service/);
    expect(calls.map((c) => c.url)).toEqual([UGD]);
  });

  it("stops instead of looping when Wix keeps redirecting", async () => {
    serve({ [UGD]: { status: 302, location: UGD } });
    await expect(fetchWixPdf(UGD)).rejects.toThrow(/redirected too many times/);
    expect(calls).toHaveLength(4);
  });

  it("reports a Wix error status", async () => {
    serve({ [UGD]: { status: 403 } });
    await expect(fetchWixPdf(UGD)).rejects.toThrow(/Wix returned 403/);
  });

  it("rejects a body that isn't a PDF", async () => {
    serve({ [UGD]: { status: 200, body: pdf("<html>nope</html>") } });
    await expect(fetchWixPdf(UGD)).rejects.toThrow(/isn't a PDF/);
  });
});
