import { createFileRoute } from "@tanstack/react-router";

import { SecuritiesView } from "@/components/captable/securities-view";

export const Route = createFileRoute("/_authenticated/client/cap-table/securities")({
  component: SecuritiesPage,
});

/** One ownership record: the ct_* ledger. The older holdings panel (cap_holdings) was retired. */
function SecuritiesPage() {
  return <SecuritiesView />;
}
