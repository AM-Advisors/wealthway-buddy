// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const nav = vi.hoisted(() => ({ path: "/manager", navigate: vi.fn(), funds: [{ id: "f1" }] as { id: string }[] }));
vi.mock("@tanstack/react-router", () => ({
  useNavigate: () => nav.navigate,
  useRouterState: () => nav.path,
}));
vi.mock("@tanstack/react-query", () => ({ useQuery: () => ({ data: { funds: nav.funds }, isPending: false }) }));
vi.mock("@tanstack/react-start", () => ({ useServerFn: () => () => undefined }));
vi.mock("@/lib/manager.functions", () => ({ getManagerPanelSummary: {} }));

import { ManagerTour, startManagerTour } from "./manager-tour";
import { managerTourSteps } from "@/lib/manager-tour";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root;
let host: HTMLDivElement;
const text = () => document.body.textContent ?? "";
const button = (name: string) => Array.from(document.querySelectorAll("button")).find((b) => b.textContent === name)!;
const click = (name: string) => act(async () => { button(name).click(); });

beforeEach(async () => {
  nav.path = "/manager"; nav.funds = [{ id: "f1" }]; nav.navigate.mockReset();
  host = document.createElement("div"); document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => { root.render(<ManagerTour />); });
});
afterEach(async () => { await act(async () => { root.unmount(); }); host.remove(); });

describe("ManagerTour", () => {
  it("stays hidden until started, then walks the steps and can be closed", async () => {
    expect(document.querySelector('[data-testid="manager-tour"]')).toBeNull();
    await act(async () => { startManagerTour(); });
    const total = managerTourSteps({ hasFund: true }).length;
    expect(text()).toContain(`Step 1 of ${total}`);
    expect(button("Back").disabled).toBe(true);
    await click("Next");
    expect(text()).toContain(`Step 2 of ${total}`);
    await click("Back");
    expect(text()).toContain(`Step 1 of ${total}`);
    await act(async () => { window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" })); });
    expect(document.querySelector('[data-testid="manager-tour"]')).toBeNull();
  });

  it("opens the manager's own fund pages and nothing else", async () => {
    await act(async () => { startManagerTour(); });
    const steps = managerTourSteps({ hasFund: true });
    for (let i = 0; i < steps.length - 1; i += 1) await click("Next");
    const visited = nav.navigate.mock.calls.map((c) => (c[0] as { to: string }).to);
    expect(visited.length).toBeGreaterThan(0);
    expect(visited.every((to) => to.startsWith("/manager/fund/f1"))).toBe(true);
    await click("Finish");
    expect(document.querySelector('[data-testid="manager-tour"]')).toBeNull();
  });

  it("skips fund pages for a manager with no fund", async () => {
    nav.funds = [];
    await act(async () => { startManagerTour(); });
    const steps = managerTourSteps({ hasFund: false });
    for (let i = 0; i < steps.length - 1; i += 1) await click("Next");
    expect(nav.navigate).not.toHaveBeenCalled();
  });
});
