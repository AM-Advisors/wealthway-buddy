import { describe, expect, it } from "vitest";
import { recallFundLink, rememberFundLink, forgetFundLink, REMEMBER_FUND_LINK_MINUTES } from "./remembered-fund-link";

function memoryStore() {
  const m = new Map<string, string>();
  return {
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => void m.set(k, v),
    removeItem: (k: string) => void m.delete(k),
    size: () => m.size,
  };
}
const token = "j-cqOwb9IbmR1F8bGC-I9i9o8svRqA6Nh3XUyUqYWec";
const minute = 60_000;

describe("remembered fund link", () => {
  it("returns the fund link opened in this browser after signing in with another account", () => {
    const store = memoryStore();
    rememberFundLink(token, 1_000, store);
    expect(recallFundLink(1_000 + 10 * minute, store)).toBe(token);
  });

  it("stops returning the link after an hour", () => {
    const store = memoryStore();
    rememberFundLink(token, 0, store);
    expect(recallFundLink(REMEMBER_FUND_LINK_MINUTES * minute, store)).toBe(token);
    expect(recallFundLink(REMEMBER_FUND_LINK_MINUTES * minute + 1, store)).toBeNull();
    expect(store.size()).toBe(0);
  });

  it("never remembers or returns anything that is not a link token", () => {
    const store = memoryStore();
    rememberFundLink("../ops", 0, store);
    expect(store.size()).toBe(0);
    store.setItem("harmonious:fund-link", JSON.stringify({ token: "https://example.com/x", at: 0 }));
    expect(recallFundLink(1, store)).toBeNull();
    store.setItem("harmonious:fund-link", "not json");
    expect(recallFundLink(1, store)).toBeNull();
  });

  it("returns nothing once forgotten or when no link was opened", () => {
    const store = memoryStore();
    expect(recallFundLink(0, store)).toBeNull();
    rememberFundLink(token, 0, store);
    forgetFundLink(store);
    expect(recallFundLink(1, store)).toBeNull();
  });
});
