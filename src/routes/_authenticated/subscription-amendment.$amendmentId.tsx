import { createFileRoute } from "@tanstack/react-router";
import { PartyAmendmentPage } from "@/components/subscription-party-amendment";
export const Route = createFileRoute("/_authenticated/subscription-amendment/$amendmentId")({
  head: () => ({ meta: [{ title: "Subscription party amendment | Harmonious" }, { name: "description", content: "Review and sign your exact subscription party amendment." }, { property: "og:title", content: "Subscription party amendment | Harmonious" }, { property: "og:description", content: "Private amendment review and signatures." }, { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" }, { name: "robots", content: "noindex" }] }),
  component: Page,
});
function Page() { const { amendmentId } = Route.useParams(); return <PartyAmendmentPage id={amendmentId} />; }