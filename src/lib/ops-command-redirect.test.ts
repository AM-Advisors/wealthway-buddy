import { describe, expect, it, vi } from "vitest";

vi.mock("@/components/ops-command-center", () => ({
  OpsCommandCenter: () => null,
  OPS_VIEWS: [["command", "Command Center"], ["requests", "Requests"]],
}));

import { Route } from "@/routes/_authenticated/ops.command-center";

describe("retired Command Center approval links", () => {
  it("redirects the old approval view to the existing inbox", () => {
    const beforeLoad = Route.options.beforeLoad as (ctx: any) => unknown;
    try {
      beforeLoad({ search: { view: "approvals" } });
      expect.fail("The retired view must redirect");
    } catch (error) {
      expect((error as any).options).toMatchObject({ to: "/ops/approvals", replace: true });
    }
  });

  it("leaves current Command Center views in place", () => {
    const beforeLoad = Route.options.beforeLoad as (ctx: any) => unknown;
    expect(beforeLoad({ search: { view: "requests" } })).toBeUndefined();
    expect(beforeLoad({ search: {} })).toBeUndefined();
  });
});
