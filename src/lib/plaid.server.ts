/** Thin server-only wrapper around the Plaid REST API. */

/**
 * The configured connection environment. Nothing defaults to a test environment:
 * an unconfigured deployment must never open a connection against sample data.
 */
export function plaidEnvironment(): "production" | "sandbox" | "development" | "unset" {
  const env = (process.env["PLAID_ENV"] ?? "").toLowerCase();
  if (env === "production") return "production";
  if (env === "sandbox") return "sandbox";
  if (env === "development") return "development";
  return "unset";
}

/** True when a connection would open against sample data rather than a real bank. */
export function plaidInTestMode() {
  return plaidEnvironment() !== "production";
}

/** Neutral wording for a connection that must not open. Never names the service. */
export const PLAID_TEST_MODE_MESSAGE =
  "Bank connections aren't available yet. You can upload your bank documents instead.";

function creds() {
  const clientId = process.env["PLAID_CLIENT_ID"];
  const secret = process.env["PLAID_SECRET"];
  const env = plaidEnvironment();
  if (!clientId || !secret) {
    throw new Error("The bank feed is not set up yet.");
  }
  if (env === "unset") {
    throw new Error(PLAID_TEST_MODE_MESSAGE);
  }
  const base =
    env === "production" ? "https://production.plaid.com" : "https://sandbox.plaid.com";
  return { clientId, secret, base };
}

export function plaidConfigured() {
  return (
    Boolean(process.env["PLAID_CLIENT_ID"] && process.env["PLAID_SECRET"]) &&
    plaidEnvironment() !== "unset"
  );
}

async function call<T>(path: string, body: Record<string, unknown>): Promise<T> {
  const { clientId, secret, base } = creds();
  const response = await fetch(`${base}${path}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ client_id: clientId, secret, ...body }),
  });
  const text = await response.text();
  if (!response.ok) {
    let message = text.slice(0, 300);
    try {
      const parsed = JSON.parse(text) as { error_message?: string; error_code?: string };
      message = parsed.error_message ?? parsed.error_code ?? message;
    } catch {
      /* keep raw text */
    }
    console.error(`Plaid ${path} failed [${response.status}]: ${text.slice(0, 500)}`);
    throw new Error(`Your bank connection service rejected the request: ${message}`);
  }
  return JSON.parse(text) as T;
}

/** Where Plaid sends signed updates for connections created here. */
export const PLAID_WEBHOOK_URL =
  "https://app.harmonious.co/api/public/plaid-webhook";

export function createLinkToken(opts: { userId: string; fundName: string }) {
  return call<{ link_token: string; expiration: string }>("/link/token/create", {
    user: { client_user_id: opts.userId },
    client_name: "Harmonious",
    products: ["transactions"],
    optional_products: ["auth"],
    country_codes: ["US"],
    language: "en",
    webhook: PLAID_WEBHOOK_URL,
    // OAuth banks (e.g. Platypus OAuth) need a return address registered in the Plaid dashboard.
    ...(process.env["PLAID_REDIRECT_URI"] ? { redirect_uri: process.env["PLAID_REDIRECT_URI"] } : {}),
  });
}

export function exchangePublicToken(publicToken: string) {
  return call<{ access_token: string; item_id: string }>("/item/public_token/exchange", {
    public_token: publicToken,
  });
}

export type PlaidAccount = {
  account_id: string;
  name: string;
  mask: string | null;
  official_name: string | null;
  balances?: { current: number | null; available: number | null } | null;
};

export function getAccounts(accessToken: string) {
  return call<{ accounts: PlaidAccount[]; item: { institution_id: string | null } }>(
    "/accounts/get",
    { access_token: accessToken },
  );
}

export function getInstitution(institutionId: string) {
  return call<{ institution: { name: string } }>("/institutions/get_by_id", {
    institution_id: institutionId,
    country_codes: ["US"],
  });
}

export type PlaidTransaction = {
  transaction_id: string;
  date: string;
  amount: number;
  name: string;
  merchant_name?: string | null;
  original_description?: string | null;
  pending: boolean;
};

export function getTransactions(accessToken: string, startDate: string, endDate: string) {
  return call<{ transactions: PlaidTransaction[]; total_transactions: number }>(
    "/transactions/get",
    {
      access_token: accessToken,
      start_date: startDate,
      end_date: endDate,
      options: { count: 500, offset: 0 },
    },
  );
}

/** Account + routing numbers (read-only Auth product). */
export function getAuthNumbers(accessToken: string) {
  return call<{
    accounts: PlaidAccount[];
    numbers: { ach: { account_id: string; account: string; routing: string; wire_routing: string | null }[] };
  }>("/auth/get", { access_token: accessToken });
}

/** One-time bank check (Auth + Identity). No webhook, no transactions; the connection is removed right after. */
export function createVerifyLinkToken(opts: { userId: string }) {
  return call<{ link_token: string; expiration: string }>("/link/token/create", {
    user: { client_user_id: opts.userId },
    client_name: "Harmonious",
    products: ["auth", "identity"],
    country_codes: ["US"],
    language: "en",
    ...(process.env["PLAID_REDIRECT_URI"] ? { redirect_uri: process.env["PLAID_REDIRECT_URI"] } : {}),
  });
}

export function getIdentity(accessToken: string) {
  return call<{ accounts: (PlaidAccount & { owners: { names: string[] }[] })[]; item: { institution_id: string | null } }>(
    "/identity/get",
    { access_token: accessToken },
  );
}

export function removeItem(accessToken: string) {
  return call<{ removed?: boolean }>("/item/remove", { access_token: accessToken });
}
