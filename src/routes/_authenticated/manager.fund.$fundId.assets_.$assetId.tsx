import { createFileRoute } from "@tanstack/react-router";
import { AssetDetail } from "@/components/asset-detail";

export const Route = createFileRoute("/_authenticated/manager/fund/$fundId/assets_/$assetId")({
  head: () => ({
    meta: [
      { title: "Asset record | Harmonious" },
      { name: "description", content: "One investment's details, documents, values and history." },
      { property: "og:title", content: "Asset record | Harmonious" },
      {
        property: "og:description",
        content: "One investment's details, documents, values and history.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: Page,
});
function Page() {
  const { fundId, assetId } = Route.useParams();
  return <AssetDetail fundId={fundId} assetId={assetId} />;
}
