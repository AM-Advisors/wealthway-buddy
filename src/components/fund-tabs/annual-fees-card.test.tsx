// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@tanstack/react-start", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@tanstack/react-start")>();
  return { ...actual, useServerFn: () => vi.fn() };
});
vi.mock("@tanstack/react-query", () => ({
  useMutation: () => ({ mutate: vi.fn(), isPending: false }),
}));
vi.mock("@/lib/fund-regulatory.functions", () => ({
  openAnnualFeePaymentFn: {},
  removeFranchiseFeeFn: {},
  saveAnnualFeesFn: {},
  uploadAnnualFeePaymentFn: {},
}));

import { AnnualFeesCard } from "./annual-fees-card";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root;
let host: HTMLDivElement;

beforeEach(() => {
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
});

const fees = [
  {
    id: "1",
    state: "DE",
    state_entity_id: "DE-123456",
    description: "2025 franchise tax",
    amount_cents: 30000,
    due_date: "2026-06-01",
    filed_on: null,
    paid_on: null,
    confirmation_number: null,
    link_url: null,
    fee_year: 2025,
    fee_type: "franchise_tax",
    has_payment_pdf: false,
  },
  {
    id: "2",
    state: "CA",
    state_entity_id: null,
    description: "Agent renewal",
    amount_cents: 15000,
    due_date: "2026-01-01",
    filed_on: null,
    paid_on: "2025-12-15",
    confirmation_number: null,
    link_url: null,
    fee_year: 2025,
    fee_type: "registered_agent",
    has_payment_pdf: true,
  },
  {
    id: "3",
    state: "WY",
    state_entity_id: null,
    description: "Earlier entry",
    amount_cents: 6000,
    due_date: null,
    filed_on: null,
    paid_on: null,
    confirmation_number: null,
    link_url: null,
    fee_year: null,
    fee_type: "other",
    has_payment_pdf: false,
  },
];

function button(label: string): HTMLButtonElement {
  const found = Array.from(document.querySelectorAll("button")).find((item) =>
    item.textContent?.includes(label),
  );
  if (!found) throw new Error(`Missing button: ${label}`);
  return found;
}

describe("annual fee multi-year editor", () => {
  it("shows separate years and categories, completion dates and an unchanged legacy year", async () => {
    await act(async () =>
      root.render(<AnnualFeesCard fundId="fund" fees={fees} onChanged={vi.fn()} />),
    );
    expect(document.body.textContent).toContain("Franchise tax");
    expect(document.body.textContent).toContain("Registered agent");
    expect(document.body.textContent).toContain("Payment date: Dec 15, 2025");
    expect(document.body.textContent).toContain("Year not recorded");
    expect(document.body.textContent).toContain("DE-123456");
    expect(button("Open PDF")).toBeTruthy();
    expect(document.querySelectorAll("input[type='file']")).toHaveLength(2);
  });

  it("opens one entry and adds another independent year row", async () => {
    await act(async () =>
      root.render(<AnnualFeesCard fundId="fund" fees={[]} onChanged={vi.fn()} />),
    );
    await act(async () => {
      button("Add fees").click();
    });
    expect(document.querySelectorAll("section[aria-label^='Annual fee']")).toHaveLength(1);
    await act(async () => {
      button("Add another year").click();
    });
    expect(document.querySelectorAll("section[aria-label^='Annual fee']")).toHaveLength(2);
    expect(document.querySelectorAll("input[type='number']")).toHaveLength(2);
    expect(button("Save 2 fees")).toBeTruthy();
  });
});
