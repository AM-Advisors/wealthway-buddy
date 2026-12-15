/**
 * Remembers the fund onboarding link a person opened in this browser, so signing
 * in afterwards (for example after switching accounts) returns to that link
 * instead of the "not on the fund's list" hold screen.
 *
 * Display convenience only: it stores the link the person already opened and
 * grants nothing. The link page and startFromLink still decide on the server.
 */
const KEY = "harmonious:fund-link";
export const REMEMBER_FUND_LINK_MINUTES = 60;
const TOKEN = /^[A-Za-z0-9_-]{16,128}$/;

type Store = Pick<Storage, "getItem" | "setItem" | "removeItem">;

function browserStore(): Store | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

export function rememberFundLink(token: string, now: number = Date.now(), store: Store | null = browserStore()): void {
  if (!store || !TOKEN.test(token)) return;
  try {
    store.setItem(KEY, JSON.stringify({ token, at: now }));
  } catch {
    /* private browsing or full storage: the link still works when opened again */
  }
}

export function forgetFundLink(store: Store | null = browserStore()): void {
  try {
    store?.removeItem(KEY);
  } catch {
    /* nothing to forget */
  }
}

/** The remembered link token, or null when none, malformed or older than the limit. */
export function recallFundLink(now: number = Date.now(), store: Store | null = browserStore()): string | null {
  if (!store) return null;
  try {
    const raw = store.getItem(KEY);
    if (!raw) return null;
    const saved = JSON.parse(raw) as { token?: unknown; at?: unknown };
    const token = typeof saved.token === "string" ? saved.token : "";
    const at = typeof saved.at === "number" ? saved.at : NaN;
    const age = now - at;
    if (!TOKEN.test(token) || !(age >= 0) || age > REMEMBER_FUND_LINK_MINUTES * 60_000) {
      forgetFundLink(store);
      return null;
    }
    return token;
  } catch {
    forgetFundLink(store);
    return null;
  }
}
