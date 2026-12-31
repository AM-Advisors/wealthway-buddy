import { useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Download } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { distributionBankFileFn } from "@/lib/distributions-inkind.functions";
import { deliverFile } from "@/lib/deliver-file";

function omissionNote(result: { skipped: number; unapproved?: number }): string {
  const unapproved = Number(result.unapproved ?? 0);
  const notConfirmed = Math.max(0, result.skipped - unapproved);
  const parts = [
    unapproved ? `${unapproved} without final approval` : null,
    notConfirmed ? `${notConfirmed} without confirmed bank details` : null,
  ].filter((part): part is string => Boolean(part));
  return parts.length ? `, leaving out ${parts.join(" and ")}` : "";
}

/**
 * Full payout instructions for an approved distribution. The server re-checks
 * Harmonious or exact-fund manager authority and records every download.
 */
export function DistributionBankFileButton({ batchId, variant = "default", lineIds, paymentDate, format = "csv", layout = "bank_file", label }: { batchId: string; variant?: "default" | "outline"; lineIds?: string[]; paymentDate?: string; format?: "csv" | "xlsx"; layout?: "bank_file" | "information"; label?: string }) {
  const bankFile = useServerFn(distributionBankFileFn);
  const [busy, setBusy] = useState(false);

  async function download() {
    setBusy(true);
    try {
      const r = await bankFile({ data: { batchId, lineIds: paymentDate ? null : (lineIds && lineIds.length ? lineIds : null), paymentDate: paymentDate ?? null } });
      const filename = format === "xlsx" || layout === "information" ? r.filename.replace(/\.csv$/i, ".xlsx") : r.filename;
      if (layout === "information") {
        // One row per investor with the fields a bank asks for on an outgoing wire.
        const XLSX = await import("xlsx");
        const sheet = XLSX.utils.aoa_to_sheet(r.infoRows);
        sheet["!cols"] = [28, 40, 26, 26, 18, 20, 14, 14, 30, 30, 50].map((wch) => ({ wch }));
        const workbook = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(workbook, sheet, "Bank account information");
        const bytes = XLSX.write(workbook, { bookType: "xlsx", type: "array" });
        await deliverFile(new Blob([bytes], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }), filename.replace("bank-file", "bank-account-information"));
        toast.success(`Bank account information for ${r.count} investor${r.count === 1 ? "" : "s"}${omissionNote(r)}. No money was sent.`);
        return;
      }
      if (format === "xlsx") {
        const XLSX = await import("xlsx");
        const workbook = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet(r.bankRows), "Wire instructions");
        const bytes = XLSX.write(workbook, { bookType: "xlsx", type: "array" });
        await deliverFile(new Blob([bytes], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }), filename);
      } else {
        await deliverFile(new Blob([r.csv], { type: "text/csv" }), filename);
      }
      toast.success(`${format === "xlsx" ? "Excel file" : "Bank file"} for ${r.count} payment${r.count === 1 ? "" : "s"}${omissionNote(r)}. Upload it to the bank yourself, then record each bank reference.`);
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
