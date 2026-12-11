// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";

const { statusResult, sentinels } = vi.hoisted(() => ({
  statusResult: {
    setupId: "setup-1",
    launchState: "not_ready",
    blockers: [
      { key: "ein_recorded", label: "Entity active with EIN" },
      { key: "bank_account_active", label: "Bank account active" },
    ],
    openTasks: [] as { key: string; label: string; section?: string }[],
  },
  sentinels: {
    status: { __fn: "launchStatusFn" },
    decide: { __fn: "decideLaunchFn" },
    launch: { __fn: "launchFundFn" },
  },
}));

vi.mock("@/lib/fund-setup.functions", () => ({
  launchStatusFn: sentinels.status,
  decideLaunchFn: sentinels.decide,
  launchFundFn: sentinels.launch,
}));

vi.mock("@tanstack/react-start", () => ({
  useServerFn: (fn: unknown) => {
    if (fn === sentinels.status) return async () => statusResult;
    return async () => ({ ok: true });
  },
}));

vi.mock("sonner", () => ({ toast: { success: () => {}, error: () => {} } }));

const { ManagerLaunchCard } = await import("@/components/manager-launch-card");

(globalThis as Record<string, unknown>)["IS_REACT_ACT_ENVIRONMENT"] = true;

const FUND_ID = "11111111-1111-4111-8111-111111111111";
const TOGGLE = 'button[aria-controls="launch-card-body"]';
let root: Root | null = null;

function renderCard() {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  root = createRoot(container);
  act(() => {
    root!.render(createElement(QueryClientProvider, { client: qc }, createElement(ManagerLaunchCard, { fundId: FUND_ID })));
  });
  return container;
}

/** The card only exists once the launch status has arrived; flush until it does. */
async function settle(container: HTMLElement) {
  for (let i = 0; i < 25; i++) {
    await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
    if (container.querySelector(TOGGLE)) return;
  }
}

function toggleOf(container: HTMLElement) {
  const toggle = container.querySelector(TOGGLE);
  if (!toggle) throw new Error("Launch card toggle is missing");
  return toggle as HTMLButtonElement;
}

async function click(el: HTMLElement) {
  await act(async () => { el.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true })); });
}

afterEach(() => {
  act(() => { root?.unmount(); });
  root = null;
  document.body.innerHTML = "";
});

describe("Launch card stays closed until opened", () => {
  it("starts closed with only a one-line summary, no launch list", async () => {
    const container = renderCard();
    await settle(container);
    const toggle = toggleOf(container);
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(container.textContent).toContain("2 items to finish before launching");
    expect(container.textContent).not.toContain("Finish these before launching:");
    expect(container.textContent).not.toContain("Entity active with EIN");
  });

  it("shows the launch list only after someone opens it, and closes again on a second click", async () => {
    const container = renderCard();
    await settle(container);
    const toggle = toggleOf(container);

    await click(toggle);
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    expect(container.textContent).toContain("Finish these before launching:");
    expect(container.textContent).toContain("Entity active with EIN");
    expect(container.textContent).toContain("Bank account active");

    await click(toggle);
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(container.textContent).not.toContain("Finish these before launching:");
  });
});
