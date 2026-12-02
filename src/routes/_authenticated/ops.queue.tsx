import { createFileRoute, redirect } from "@tanstack/react-router";

/** The old separate collector is retired; this address opens the canonical live Operations queue. */
export const Route = createFileRoute("/_authenticated/ops/queue")({
  beforeLoad: () => {
    throw redirect({ to: "/ops", replace: true });
  },
  head: () => ({
    meta: [
      { title: "Work queue | Harmonious Operations" },
      { name: "description", content: "Live Operations work with clear ownership, sourced from each canonical workflow record." },
      { property: "og:title", content: "Work queue | Harmonious Operations" },
      { property: "og:description", content: "The canonical live Operations work queue." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
});
