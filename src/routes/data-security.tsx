import { createFileRoute } from "@tanstack/react-router";

import { SecurityCenterPage } from "@/components/security-center-page";
import { marketingHead } from "@/lib/marketing/seo";
import { getPublishedTrustItems } from "@/lib/trust-center-public.functions";

const TITLE = "Data Security & Privacy | Harmonious";
const DESCRIPTION =
  "Harmonious security and privacy: HTTPS/TLS encryption, protected access, financial review controls, record retention and security contacts.";

export const Route = createFileRoute("/data-security")({
  head: () => marketingHead({ path: "/data-security", title: TITLE, description: DESCRIPTION,
    breadcrumbs: [{ name: "Home", path: "/" }, { name: "Security", path: "/data-security" }],
  }),
  loader: () => getPublishedTrustItems(),
  errorComponent: () => <SecurityCenterPage items={[]} />,
  notFoundComponent: () => <SecurityCenterPage items={[]} />,
  component: Page,
});

function Page() {
  const { items } = Route.useLoaderData();
  return <SecurityCenterPage items={items} />;
}
