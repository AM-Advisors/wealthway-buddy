import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { uploadStatementFn } from "@/lib/fund-books.functions";
import { invalidateFund } from "@/lib/fund-query-keys";
import { ManualStatementForm } from "./manual-books-entry";
import { fileToBase64 } from "./shared";
import { StatementList } from "./statement-list";

/** Upload a bank statement, check the lines the reader found, then apply them to the books. Never moves money. */
export function StatementUpload({ fundId, investors, canEnter = false }: { fundId: string; investors: { id: string; name: string }[]; canEnter?: boolean }) {
  const qc = useQueryClient();
  const upload = useServerFn(uploadStatementFn);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<string | null>(null);
  const refresh = () => { void invalidateFund(qc, fundId); };

  /** Several statements at once: read one after another so each gets its own upload to check. */
  const onFiles = async (list: FileList | null) => {
    const files = Array.from(list ?? []);
    if (!files.length) return;
    setBusy(true);
    let ok = 0, lines = 0;
    try {
      for (const [index, file] of files.entries()) {
        setProgress(`Reading ${index + 1} of ${files.length}: ${file.name}`);
        try {
          const result = await upload({ data: { fundId, fileName: file.name, contentType: file.type, base64: await fileToBase64(file) } });
          ok++;
          lines += Number(result.lines ?? 0);
        } catch (error) {
          toast.error(`${file.name}: ${(error as Error).message}`);
        }
      }
      if (ok) toast.success(`Read ${ok} statement${ok === 1 ? "" : "s"} with ${lines} transaction(s). Check them below.`);
      refresh();
    } finally {
      setBusy(false);
      setProgress(null);
    }
  };

  return <Card>
    <CardHeader>
      <CardTitle className="text-base">Bank statements</CardTitle>
      <CardDescription>Upload one or more statements (PDF or CSV). The platform reads each transaction and suggests what it is; you check every line, then apply it to the books. Lines already in the books are skipped. Nothing moves money.</CardDescription>
    </CardHeader>
    <CardContent className="space-y-5">
      <div className="space-y-2">
        <Input type="file" multiple aria-label="Bank statement files" accept=".pdf,.csv,.txt,application/pdf,text/csv" disabled={busy} onChange={(event) => { void onFiles(event.target.files); event.target.value = ""; }} />
        <p className="text-xs text-muted-foreground">{progress ?? "You can pick several statements at once."}</p>
        {canEnter && <ManualStatementForm fundId={fundId} />}
        {busy && <p className="text-sm text-muted-foreground">Reading the statement… this can take up to a minute.</p>}
      </div>
      <StatementList fundId={fundId} investors={investors} canEnter={canEnter} />
    </CardContent>
  </Card>;
}
