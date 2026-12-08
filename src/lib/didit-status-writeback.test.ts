import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { pushDiditSessionStatus } from "./didit.server";

const originalKey = process.env["DIDIT_API_KEY"];

beforeEach(() => {
  process.env["DIDIT_API_KEY"] = "test-key";
  vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true })));
});

afterEach(() => {
  if (originalKey === undefined) delete process.env["DIDIT_API_KEY"];
  else process.env["DIDIT_API_KEY"] = originalKey;
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("provider status write-back", () => {
  it("uses the supported v3 endpoint for an approval", async () => {
    await expect(pushDiditSessionStatus("session/1", "Approved", "Reviewed")).resolves.toBe(true);
    expect(fetch).toHaveBeenCalledWith(
      "https://verification.didit.me/v3/session/session%2F1/update-status/",
      expect.objectContaining({
        method: "PATCH",
        headers: { "content-type": "application/json", "x-api-key": "test-key" },
        body: JSON.stringify({ new_status: "Approved", comment: "Reviewed" }),
      }),
    );
  });

  it("mirrors a decline with a default audit comment", async () => {
    await pushDiditSessionStatus("session-1", "Declined", "  ");
    expect(vi.mocked(fetch).mock.calls[0]?.[1]?.body).toBe(
      JSON.stringify({ new_status: "Declined", comment: "Decided in Harmonious" }),
    );
  });

  it("does not call the provider without configured credentials", async () => {
    delete process.env["DIDIT_API_KEY"];
    await expect(pushDiditSessionStatus("session-1", "Approved")).resolves.toBe(false);
    expect(fetch).not.toHaveBeenCalled();
  });

  it("keeps a rejected provider response from reversing the local decision", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: false, status: 400 })));
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    await expect(pushDiditSessionStatus("session-1", "Approved")).resolves.toBe(false);
  });

  it("keeps a provider network failure best-effort", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("offline"); }));
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    await expect(pushDiditSessionStatus("session-1", "Approved")).resolves.toBe(false);
  });
});
