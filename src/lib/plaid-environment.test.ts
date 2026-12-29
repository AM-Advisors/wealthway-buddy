import { afterEach, describe, expect, it, vi } from "vitest";

/**
 * The bank connection must never open against sample data for a client or investor,
 * and an unconfigured deployment must not silently pick a test environment.
 */
describe("bank connection environment", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("never defaults to a test environment when none is configured", async () => {
    vi.stubEnv("PLAID_ENV", "");
    const { plaidEnvironment, plaidInTestMode } = await import("@/lib/plaid.server");
    expect(plaidEnvironment()).toBe("unset");
    expect(plaidInTestMode()).toBe(true);
  });

  it("treats sandbox as test mode and production as live", async () => {
    vi.stubEnv("PLAID_ENV", "sandbox");
    const { plaidEnvironment, plaidInTestMode } = await import("@/lib/plaid.server");
    expect(plaidEnvironment()).toBe("sandbox");
    expect(plaidInTestMode()).toBe(true);

    vi.stubEnv("PLAID_ENV", "production");
    expect(plaidEnvironment()).toBe("production");
    expect(plaidInTestMode()).toBe(false);
  });

  it("does not report a connection as configured while the environment is missing", async () => {
    vi.stubEnv("PLAID_CLIENT_ID", "synthetic-client");
    vi.stubEnv("PLAID_SECRET", "synthetic-secret");
    vi.stubEnv("PLAID_ENV", "");
    const { plaidConfigured } = await import("@/lib/plaid.server");
    expect(plaidConfigured()).toBe(false);
  });

  it("reports a connection as configured only with credentials and an explicit environment", async () => {
    vi.stubEnv("PLAID_CLIENT_ID", "synthetic-client");
    vi.stubEnv("PLAID_SECRET", "synthetic-secret");
    vi.stubEnv("PLAID_ENV", "sandbox");
    const { plaidConfigured } = await import("@/lib/plaid.server");
    expect(plaidConfigured()).toBe(true);
  });
});
