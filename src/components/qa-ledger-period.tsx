import { useState } from "react";

import { PeriodBar, type Period } from "@/components/fund-tabs/financial-tables";
import { isAllTime, periodLabel, priorPeriod } from "@/lib/fund-statements-model";

/** Fictional check: the real period control from the general ledger, including the All time choice. No server calls. */
export function QaLedgerPeriodCheck() {
  const [period, setPeriod] = useState<Period>({ start: "2026-01-01", end: "2026-12-17" });
  const prior = priorPeriod(period.start, period.end);
  return (
    <section aria-label="Ledger period check" className="space-y-3">
      <p className="text-sm text-muted-foreground">
        Fictional check: the real period control from the general ledger, with the All time choice.
      </p>
      <PeriodBar value={period} onChange={setPeriod} idPrefix="qa-gl" showAllTime />
      <p role="status">
        Chosen: {periodLabel(period.start, period.end)}
        {" · earlier period: "}
        {prior ? `${prior.start} to ${prior.end}` : "none"}
        {" · from box: "}
        {isAllTime(period.start) ? "All time" : "a date you can change"}
      </p>
    </section>
  );
}
