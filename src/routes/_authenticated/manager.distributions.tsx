import { createFileRoute } from "@tanstack/react-router";

import { ManagerDistributions } from "@/components/manager-distributions";

export const Route = createFileRoute("/_authenticated/manager/distributions")({
  head: () => ({
    meta: [
      { title: "Fund distributions | Harmonious" },
      {
        name: "description",
        content:
          "The full investor breakdown, approvals and payment progress for distributions in the funds you manage.",
      },
      { property: "og:title", content: "Fund distributions | Harmonious" },
      {
        property: "og:description",
        content: "Manager approval of fund distributions, with Harmonious giving the final approval.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: ManagerDistributionsPage,
});

function ManagerDistributionsPage() {
  return (
    <main className="mx-auto w-full max-w-none px-4 py-8">
      <h1 className="text-2xl font-semibold">Fund distributions</h1>
      <p className="mt-1 text-sm text-muted-foreground">
        Every investor in each distribution, with amounts, missing information and payment progress.
        This is the same breakdown shown on the fund's own page.
      </p>
      <div className="mt-6">
        <ManagerDistributions />
      </div>
    </main>
  );
}
