import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { BankTransactionsSection, Ledger } from "@/components/fund-tabs/banking-tab";
import { BooksStatements } from "@/components/fund-tabs/books-statements";
import { GeneralLedger } from "@/components/fund-tabs/general-ledger";
import { fmtDate, usdc } from "@/components/fund-tabs/shared";
import { fundBooksFn } from "@/lib/fund-tabs.functions";
import { listStatementsFn } from "@/lib/fund-books.functions";
import { BANK_VERSION_STATUS_LABELS } from "@/lib/fund-setup-phase3";
import { assetShelfFn, openAssetDocumentFn } from "@/lib/asset-documents.functions";
import { assetDocumentLabel } from "@/lib/asset-documents";
import { listSharedFundDocumentsFn, openSharedFundDocumentFn, openSharedFundStatementFn, sharedFundBankingFn } from "@/lib/shared-fund-records.functions";

const PATH_LABELS: Record<string, string> = {
  harmonious: "Harmonious is setting up the account",
  client_provided: "Account provided by the fund",
  not_required: "Not required",
};

function reserveTab() {
  const tab = window.open("", "_blank");
  if (tab) tab.opener = null;
  return tab;
}

function openInReservedTab(tab: Window | null, url: string) {
  if (tab) tab.location.href = url;
  else window.location.assign(url);
}

export function SharedFundBankingAndBooks({ fundId }: { fundId: string }) {
  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-xl">Banking &amp; books</h2>
        <p className="mt-1 text-sm text-muted-foreground">Read-only records shared by the fund manager. You cannot upload, edit, approve or move money.</p>
      </div>
      <SharedBankAccount fundId={fundId} />
      <SharedStatements fundId={fundId} />
      <BankTransactionsSection fundId={fundId} staff={false} readOnly />
      <SharedLedger fundId={fundId} />
      <GeneralLedger fundId={fundId} staff={false} links={false} />
      <BooksStatements fundId={fundId} readOnly />
    </div>
  );
}

function SharedBankAccount({ fundId }: { fundId: string }) {
  const load = useServerFn(sharedFundBankingFn);
  const query = useQuery({ queryKey: ["shared-fund-banking", fundId], queryFn: () => load({ data: { fundId } }), retry: false });
  const current = query.data?.versions[0] ?? null;
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Bank account</CardTitle>
        <CardDescription>Only masked account and routing numbers are shown. Changes remain with the fund manager and Harmonious.</CardDescription>
      </CardHeader>
      <CardContent className="text-sm">
        {query.isPending ? <p className="text-muted-foreground">Loading bank details…</p> : query.error ? <p className="text-destructive">{query.error.message}</p> : (
          <dl className="grid grid-cols-[minmax(0,auto)_minmax(0,1fr)] gap-x-4 gap-y-2">
            <dt className="text-muted-foreground">Banking setup</dt>
            <dd>{query.data?.path ? PATH_LABELS[query.data.path] ?? query.data.path : "Not chosen yet"}</dd>
            <dt className="text-muted-foreground">Bank name</dt>
            <dd className="break-words">{current?.bankName || "Not recorded"}</dd>
            <dt className="text-muted-foreground">Account name</dt>
            <dd className="break-words">{current?.accountName || "Not recorded"}</dd>
            <dt className="text-muted-foreground">Account number</dt>
            <dd>{current?.accountMasked || "Not recorded"}</dd>
            <dt className="text-muted-foreground">Routing number</dt>
            <dd>{current?.routingMasked || "Not recorded"}</dd>
            <dt className="text-muted-foreground">Verification</dt>
            <dd>{current ? <Badge variant={current.status === "verified" ? "secondary" : current.status === "rejected" ? "destructive" : "outline"}>{BANK_VERSION_STATUS_LABELS[current.status] ?? current.status}</Badge> : "No details yet"}</dd>
            <dt className="text-muted-foreground">Funding instructions</dt>
            <dd>{query.data?.releaseAvailable ? "Released to approved investors" : "Not released to investors"}</dd>
          </dl>
        )}
      </CardContent>
    </Card>
  );
}

function SharedStatements({ fundId }: { fundId: string }) {
  const load = useServerFn(listStatementsFn);
  const openFile = useServerFn(openSharedFundStatementFn);
  const query = useQuery({ queryKey: ["shared-fund-statements", fundId], queryFn: () => load({ data: { fundId } }), retry: false });
  const open = useMutation({
    mutationFn: (input: { uploadId: string; tab: Window | null }) => openFile({ data: { fundId, uploadId: input.uploadId } }),
    onSuccess: (result, input) => openInReservedTab(input.tab, result.url),
    onError: (error: Error, input) => { input.tab?.close(); toast.error(error.message); },
  });
  const statements = query.data ?? [];
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Bank statements</CardTitle>
        <CardDescription>Statements already recorded on the fund. Opening a statement does not change its review or bookkeeping status.</CardDescription>
      </CardHeader>
      <CardContent>
        {query.isPending ? <p className="text-sm text-muted-foreground">Loading statements…</p> : query.error ? <p className="text-sm text-destructive">{query.error.message}</p> : statements.length === 0 ? <p className="text-sm text-muted-foreground">No bank statements have been recorded.</p> : (
          <div className="divide-y rounded-md border">
            {statements.map((statement) => (
              <div key={statement.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 p-3 text-sm">
                <div className="min-w-0">
                  <p className="break-words font-medium">{statement.file_name}</p>
                  <p className="text-xs text-muted-foreground">{fmtDate(statement.period_start)} to {fmtDate(statement.period_end)} · {statement.status === "applied" ? "Applied to books" : "Review not complete"}</p>
                  {statement.closing_balance_cents != null && <p className="mt-1 text-xs">Closing balance: {usdc(Number(statement.closing_balance_cents))}</p>}
                </div>
                <Button size="sm" variant="outline" disabled={open.isPending} onClick={() => open.mutate({ uploadId: statement.id, tab: reserveTab() })}>Open</Button>
              </div>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

function SharedLedger({ fundId }: { fundId: string }) {
  const load = useServerFn(fundBooksFn);
  const query = useQuery({ queryKey: ["fund-books", fundId], queryFn: () => load({ data: { fundId } }) });
  if (query.isPending) return <p className="text-sm text-muted-foreground">Loading bookkeeping…</p>;
  if (query.error || !query.data) return <p className="text-sm text-destructive">{query.error?.message ?? "Bookkeeping could not be loaded."}</p>;
  return <Ledger fundId={fundId} d={query.data} readOnly />;
}

const DOCUMENT_STATUS: Record<string, string> = {
  draft: "Draft",
  out_for_signature: "Out for signature",
  signed: "Signed",
  current: "Current",
  earlier_version: "Earlier version",
  archived: "Archived",
  not_uploaded: "No file uploaded",
};

export function SharedFundDocuments({ fundId }: { fundId: string }) {
  const load = useServerFn(listSharedFundDocumentsFn);
  const openFile = useServerFn(openSharedFundDocumentFn);
  const [preview, setPreview] = useState<{ title: string; body: string } | null>(null);
  const query = useQuery({ queryKey: ["shared-fund-documents", fundId], queryFn: () => load({ data: { fundId } }), retry: false });
  const open = useMutation({
    mutationFn: (input: { fundId: string; source: "fund_file" | "offering_version" | "offering_document"; id: string; title: string; tab: Window | null }) => openFile({ data: { fundId: input.fundId, source: input.source, id: input.id } }),
    onSuccess: (result, input) => {
      if (result.kind === "text") {
        input.tab?.close();
        setPreview({ title: input.title, body: result.body ?? "" });
      } else if (result.url) openInReservedTab(input.tab, result.url);
    },
    onError: (error: Error, input) => { input.tab?.close(); toast.error(error.message); },
  });
  const documents = query.data?.documents ?? [];
  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-xl">Fund documents</h2>
        <p className="mt-1 text-sm text-muted-foreground">Read-only fund-level files and versions. Uploads, edits, approvals and signing actions stay with the fund manager and Harmonious.</p>
      </div>
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Document record</CardTitle>
          <CardDescription>Identity records, investor tax documents and personalized investor versions are not included. Sealed records stay hidden.</CardDescription>
        </CardHeader>
        <CardContent>
          {query.isPending ? <p className="text-sm text-muted-foreground">Loading documents…</p> : query.error ? <p className="text-sm text-destructive">{query.error.message}</p> : documents.length === 0 ? <p className="text-sm text-muted-foreground">No fund documents are available.</p> : (
            <div className="divide-y rounded-md border">
              {documents.map((doc) => (
                <div key={doc.key} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 p-3 text-sm">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="break-words font-medium">{doc.title}</p>
                      <Badge variant={doc.status === "signed" || doc.status === "current" ? "secondary" : "outline"}>{DOCUMENT_STATUS[doc.status] ?? String(doc.status).replace(/_/g, " ")}</Badge>
                    </div>
                    <p className="mt-1 break-words text-xs text-muted-foreground">{doc.detail}{doc.date ? ` · ${fmtDate(doc.date)}` : ""}</p>
                  </div>
                  <Button size="sm" variant="outline" disabled={doc.unavailable || open.isPending} onClick={() => open.mutate({ fundId, source: doc.source, id: doc.id, title: doc.title, tab: reserveTab() })}>Open</Button>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
      {preview && <Dialog open onOpenChange={(value) => !value && setPreview(null)}>
        <DialogContent className="max-w-3xl">
          <DialogHeader><DialogTitle>{preview.title}</DialogTitle><DialogDescription>Read-only fund document.</DialogDescription></DialogHeader>
          <div className="max-h-[65vh] overflow-y-auto whitespace-pre-wrap rounded-md border bg-background p-6 font-serif text-sm leading-relaxed">{preview.body}</div>
        </DialogContent>
      </Dialog>}
    </div>
  );
}

/** Read-only: the documents kept on each of the fund's assets. Needs the documents permission; the server checks it. */
export function SharedFundAssetDocuments({ fundId }: { fundId: string }) {
  const load = useServerFn(assetShelfFn);
  const openFile = useServerFn(openAssetDocumentFn);
  const query = useQuery({ queryKey: ["shared-fund-asset-documents", fundId], queryFn: () => load({ data: { fundId } }), retry: false });
  const open = useMutation({
    mutationFn: (input: { documentId: string; tab: Window | null }) => openFile({ data: { fundId, documentId: input.documentId } }),
    onSuccess: (result, input) => openInReservedTab(input.tab, result.url),
    onError: (error: Error, input) => { input.tab?.close(); toast.error(error.message); },
  });
  const assets = (query.data ?? []).filter((a) => a.documents.length > 0);
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Asset documents</CardTitle>
        <CardDescription>Read-only files kept on each of the fund's investments, such as purchase agreements, valuation reports and financial statements.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {query.isPending ? <p className="text-sm text-muted-foreground">Loading asset documents…</p> : query.error ? <p role="alert" className="text-sm text-destructive">{query.error.message}</p> : assets.length === 0 ? <p className="text-sm text-muted-foreground">No asset documents are on file yet.</p> : assets.map((asset) => (
          <div key={asset.id}>
            <h3 className="text-sm font-medium">{asset.assetName}{asset.issuerName && asset.issuerName !== asset.assetName ? ` · ${asset.issuerName}` : ""}</h3>
            <div className="mt-2 divide-y rounded-md border">
              {asset.documents.map((doc) => (
                <div key={doc.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 p-3 text-sm">
                  <div className="min-w-0">
                    <p className="break-words font-medium">{doc.title}</p>
                    <p className="mt-1 break-words text-xs text-muted-foreground">{assetDocumentLabel(doc.kind)}{doc.periodLabel ? ` · ${doc.periodLabel}` : ""}{doc.documentDate ? ` · ${fmtDate(doc.documentDate)}` : ""}</p>
                  </div>
                  <Button size="sm" variant="outline" disabled={open.isPending} onClick={() => open.mutate({ documentId: doc.id, tab: reserveTab() })}>Open</Button>
                </div>
              ))}
            </div>
          </div>
        ))}
      </CardContent>
    </Card>
  );
}
