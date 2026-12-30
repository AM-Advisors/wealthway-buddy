import { useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Download } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { distributionBankFileFn } from "@/lib/distributions-inkind.functions";
import { deliverFile } from "@/lib/deliver-file";

/**
 * Full payout instructions for an approved distribution. The server re-checks
 * Harmonious or exact-fund manager authority and records every download.
 */
export function DistributionBankFileButton({ batchId, variant = "default", lineIds, paymentDate, label }: { batchId: string; variant?: "default" | "outline"; lineIds?: string[]; paymentDate?: string; label?: string }) {
  const bankFile = useServerFn(distributionBankFileFn);
  const [busy, setBusy] = useState(false);

  async function download() {
    setBusy(true);
    try {
      const r = await bankFile({ data: { batchId, lineIds: paymentDate ? null : (lineIds && lineIds.length ? lineIds : null), paymentDate: paymentDate ?? null } });
      await deliverFile(new Blob([r.csv], { type: "text/csv" }), r.filename);
      toast.success(`Bank file for ${r.count} payment${r.count === 1 ? "" : "s"}${r.skipped ? `, leaving out ${r.skipped} whose bank details are not confirmed yet` : ""}. Upload it to the bank yourself, then record each bank reference.`);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Button type="button" size="sm" variant={variant} disabled={busy} onClick={() => void download()}>
      <Download className="h-4 w-4" aria-hidden="true" />
      {busy ? "Preparing…" : (label ?? "Download bank file")}
    </Button>
  );
}
