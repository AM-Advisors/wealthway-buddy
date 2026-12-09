import { createFileRoute, redirect } from "@tanstack/react-router";

/** Fund banking lives in one place: the fund's Money → Accounts & wires tab. Keep old links working. */
export const Route = createFileRoute("/_authenticated/admin/fund-banking/$fundId")({
  beforeLoad: ({ params }) => {
    throw redirect({ to: "/ops/fund/$fundId", params: { fundId: params.fundId }, search: { tab: "banking" } });
  },
  head: () => ({ meta: [
    { title: "Fund banking | Harmonious Admin" },
    { name: "description", content: "Bank details and wire instructions for one fund." },
    { property: "og:title", content: "Fund banking | Harmonious Admin" },
    { property: "og:description", content: "Bank details and wire instructions for one fund." },
    { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" },
  ] }),
});
