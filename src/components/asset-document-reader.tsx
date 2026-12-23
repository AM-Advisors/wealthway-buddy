import { useServerFn } from "@tanstack/react-start";
import { useQuery } from "@tanstack/react-query";
import { FileCheck2, Loader2, Sparkles } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { readAssetDocumentFn } from "@/lib/asset-documents.functions";
import type { AssetDocumentReading } from "@/lib/asset-document-reader";

function Source({ children }: { children: string | null }) {
  return children ? <Badge variant="outline" className="w-fit shrink-0 font-normal">{children}</Badge> : null;
}

function DetailList({ title, rows }: { title: string; rows: AssetDocumentReading["keyDetails"] }) {
  if (!rows.length) return null;
  return (
    <section aria-label={title} className="space-y-2">
      <h3 className="text-base font-medium">{title}</h3>
      <dl className="divide-y rounded-md border">
        {rows.map((row, index) => (
          <div key={`${row.label}-${index}`} className="grid gap-2 p-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-start">
            <div className="min-w-0">
              <dt className="text-sm text-muted-foreground">{row.label}</dt>
              <dd className="mt-1 whitespace-pre-wrap break-words text-base">{row.value}</dd>
            </div>
            <Source>{row.source}</Source>
          </div>
        ))}
      </dl>
    </section>
  );
}

/** An on-demand, read-only AI view. The original remains the authority. */
export function AssetDocumentReader({ fundId, document, onClose }: {
  fundId: string;
  document: { id: string; title: string };
  onClose: () => void;
}) {
  const read = useServerFn(readAssetDocumentFn);
  const query = useQuery({
    queryKey: ["asset-document-ai-reading", fundId, document.id],
    queryFn: () => read({ data: { fundId, documentId: document.id } }),
    retry: false,
    staleTime: Infinity,
    gcTime: 30 * 60_000,
    refetchOnMount: false,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
  const reading = query.data;
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 pr-6"><Sparkles className="size-5 shrink-0 text-accent" /> AI reading: {document.title}</DialogTitle>
          <DialogDescription className="text-base">
            A reading aid only. Check the original before relying on it. No asset details or values are changed.
          </DialogDescription>
        </DialogHeader>
        {query.isPending ? (
          <div className="flex items-center gap-3 rounded-md border p-4 text-base" role="status">
            <Loader2 className="size-5 shrink-0 animate-spin text-muted-foreground" />
            <span>Reading this document with AI. This can take a minute.</span>
          </div>
        ) : query.error ? (
          <div className="space-y-3" role="alert">
            <p className="break-words text-base text-destructive">{query.error.message}</p>
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" onClick={() => void query.refetch()}>Try again</Button>
              <Button variant="ghost" onClick={onClose}>Close</Button>
            </div>
          </div>
        ) : reading ? (
          <div className="space-y-5">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="secondary">{reading.documentType}</Badge>
              <Badge variant="outline">AI reading, not approved</Badge>
            </div>
            {reading.truncated ? <p role="note" className="rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950">This file has more text than the reader can take at once. This reading covers the first part only.</p> : null}
            <section aria-label="Document summary" className="space-y-2">
              <h3 className="text-base font-medium">Summary</h3>
              <p className="whitespace-pre-wrap break-words text-base leading-7">{reading.summary}</p>
            </section>
            <DetailList title="Key details" rows={reading.keyDetails} />
            <DetailList title="Amounts" rows={reading.amounts} />
            <DetailList title="Important dates" rows={reading.importantDates} />
            {reading.reviewPoints.length ? (
              <section aria-label="Points to check" className="space-y-2">
                <h3 className="text-base font-medium">Points to check in the original</h3>
                <ul className="divide-y rounded-md border">
                  {reading.reviewPoints.map((point, index) => (
                    <li key={index} className="grid gap-2 p-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-start">
                      <span className="whitespace-pre-wrap break-words text-base">{point.text}</span>
                      <Source>{point.source}</Source>
                    </li>
                  ))}
                </ul>
              </section>
            ) : null}
            <div className="flex items-start gap-2 rounded-md bg-muted/50 p-3 text-sm text-muted-foreground">
              <FileCheck2 className="mt-0.5 size-4 shrink-0" />
              <p>Use Open beside this document to see the signed or original file. This reading does not replace it.</p>
            </div>
          </div>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
