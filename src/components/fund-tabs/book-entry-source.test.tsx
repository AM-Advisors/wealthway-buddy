// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Outlet, RouterProvider, createMemoryHistory, createRootRoute, createRoute, createRouter } from "@tanstack/react-router";

import { BookEntrySource, InBooksLink, takeLedgerSearch } from "./book-entry-source";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root;
let host: HTMLDivElement;
beforeEach(() => { host = document.createElement("div"); document.body.appendChild(host); root = createRoot(host); });
afterEach(async () => { await act(async () => root.unmount()); host.remove(); });

const link = { bankTransactionId: "tx-1", statementId: "st-1", statementName: "January.pdf", relatedTo: "Fictional Bank", relatedKind: "vendor" as const };
const Screen = () => <><BookEntrySource fundId="f1" bankTransactionId="tx-1" link={link} /><InBooksLink fundId="f1" category="Bank fee" description="WIRE FEE" /></>;

async function renderAt(path: string) {
  const rootRoute = createRootRoute({ component: () => <Outlet /> });
  const pages = ["/ops/fund/$fundId", "/client/funds/$fundId", "/shared-funds"].map((p) => createRoute({ getParentRoute: () => rootRoute, path: p, component: Screen }));
  const router = createRouter({ routeTree: rootRoute.addChildren(pages), history: createMemoryHistory({ initialEntries: [path] }) });
  await act(async () => { await router.load(); root.render(<RouterProvider router={router as never} />); });
  return [...host.querySelectorAll("a")].map((a) => decodeURIComponent(a.getAttribute("href") ?? ""));
}

describe("books entries link to their bank line and statement", () => {
  it("links an Operations ledger entry to the exact bank line, its statement and back to the ledger", async () => {
    const hrefs = await renderAt("/ops/fund/f1");
    expect(hrefs).toEqual(["/ops/fund/f1?tab=transactions&bankLine=tx-1", "/ops/fund/f1?tab=statements&statementOpen=st-1", "/ops/fund/f1?tab=accounting#general-ledger"]);
    expect(host.textContent).toContain("Statement: January.pdf");
    expect(host.textContent).toContain("Vendor: Fictional Bank");
    expect(host.textContent).toContain("In the books under Bank fee.");
  });
  it("keeps a fund manager on the client side", async () => {
    expect(await renderAt("/client/funds/f1")).toEqual(["/client/funds/f1?tab=transactions&bankLine=tx-1", "/client/funds/f1?tab=statements&statementOpen=st-1", "/client/funds/f1?tab=accounting#general-ledger"]);
  });
  it("shows the same facts as plain text to a read-only viewer with no fund workspace", async () => {
    expect(await renderAt("/shared-funds")).toEqual([]);
    expect(host.textContent).toContain("Bank activity");
    expect(host.textContent).toContain("Statement: January.pdf");
    expect(host.textContent).not.toContain("Open in General ledger");
  });
  it("says an entry with no bank line was entered in Bookkeeping, without a router", async () => {
    await act(async () => root.render(<BookEntrySource fundId="f1" bankTransactionId={null} />));
    expect(host.textContent).toBe("Entered in Bookkeeping");
    expect(host.querySelectorAll("a").length).toBe(0);
  });
  it("opens the ledger already searched for the entry that was clicked", async () => {
    await renderAt("/ops/fund/f1");
    const open = [...host.querySelectorAll("a")].find((a) => a.textContent === "Open in General ledger");
    await act(async () => { open?.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, button: 0 })); });
    expect(takeLedgerSearch()).toBe("WIRE FEE");
    expect(takeLedgerSearch()).toBe("");
  });
});
