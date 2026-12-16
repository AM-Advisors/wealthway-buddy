import { createFileRoute } from "@tanstack/react-router";

import { DemoFund } from "@/components/demo/demo-fund";
import { privateHead } from "@/lib/marketing/seo";

export const Route = createFileRoute("/demo/fund")({
  head: () => privateHead("Demo fund | Harmonious"),
  component: DemoFund,
});
