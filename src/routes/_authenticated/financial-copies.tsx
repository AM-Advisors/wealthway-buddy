import { createFileRoute } from "@tanstack/react-router";

import { SharedFinancialsPage } from "@/components/shared-financials";

export const Route = createFileRoute("/_authenticated/financial-copies")({
  validateSearch: (search: Record<string, unknown>): { copy?: string } =>
    typeof search["copy"] === "string" && /^[0-9a-f-]{36}$/i.test(search["copy"])
      ? { copy: search["copy"] }
      : {},
  head: () => ({
    meta: [
      { title: "Fund financials | Harmonious" },
      {
        name: "description",
        content: "Financial statements and ledgers a fund has shared with you.",
      },
      { name: "robots", content: "noindex" },
      { property: "og:title", content: "Fund financials | Harmonious" },
      {
        property: "og:description",
        content: "Financial statements and ledgers a fund has shared with you.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Page,
});

function Page() {
  const { copy } = Route.useSearch();
  return <SharedFinancialsPage key={copy ?? "list"} openId={copy} />;
}
