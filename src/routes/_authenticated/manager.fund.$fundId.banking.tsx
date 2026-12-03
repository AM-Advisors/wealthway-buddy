import { createFileRoute, redirect } from "@tanstack/react-router";

// Banking now lives inside the fund's Money section; old links keep working.
export const Route = createFileRoute("/_authenticated/manager/fund/$fundId/banking")({
  beforeLoad: ({ params }) => {
    throw redirect({ to: "/manager/fund/$fundId/transactions", params, search: { view: "bank" }, replace: true });
  },
});
