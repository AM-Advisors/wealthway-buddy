import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { LoadError } from "@/components/load-error";
import { AssetDocumentReader } from "@/components/asset-document-reader";
import { assetUploadName, type AssetUploadNameMode } from "@/lib/asset-upload-name";
import { AssetAgreementDialog, AssetBankActivity } from "@/components/asset-intake";
import { fileToBase64, fmtDate, toCents, usd } from "@/components/fund-tabs/shared";
import {
  ASSET_DOCUMENT_GROUPS,
  ASSET_DOCUMENT_LABELS,
  MAX_ASSET_DOCUMENT_BYTES,
  assetDocumentChecklist,
  assetDocumentLabel,
  type AssetDocumentKind,
} from "@/lib/asset-documents";
import {
  addAssetDocumentLinkFn,
  assetDetailFn,
  openAssetDocumentFn,
  openAssetDocumentLinkFn,
  openValueDocumentFn,
  updateFundAssetFn,
  uploadAssetDocumentFn,
  withdrawAssetDocumentFn,
  withdrawAssetDocumentLinkFn,
} from "@/lib/asset-documents.functions";
import { recordAssetMarkFn } from "@/lib/fund-books.functions";
import { invalidateFund } from "@/lib/fund-query-keys";
import {
  ASSET_CLASS_LABELS,
  METHOD_LABELS,
  PORTFOLIO_ASSET_CLASSES,
  type PortfolioAssetClass,
} from "@/lib/valuation-model";

const VALUE_METHODS = [
  "recent_financing",
  "transaction_price",
  "secondary_transaction",
  "market_comparable",
  "public_market",
  "cost",
  "appraisal",
  "manager_mark",
  "third_party",
  "other",
] as const;
const VALUE_STATUS: Record<string, string> = {
  draft: "Draft",
  review: "Waiting for Harmonious",
  returned: "Returned for changes",
  rejected: "Not accepted",
  approved: "Approved",
  effective: "Current value",
  superseded: "Earlier value",
};
const today = () => new Date().toISOString().slice(0, 10);
const select = "h-10 w-full rounded-md border bg-background px-2 text-base";

function reserveTab() {
  const tab = window.open("", "_blank");
  if (tab) tab.opener = null;
  return tab;
}
function sendTab(tab: Window | null, url: string) {
  if (tab) tab.location.href = url;
  else window.location.assign(url);
}

type Detail = Awaited<ReturnType<typeof assetDetailFn>>;

/** One asset: its details, documents, values and history. The server decides what this person may see and change. */
export function AssetDetail({ fundId, assetId }: { fundId: string; assetId: string }) {
  const qc = useQueryClient();
  const load = useServerFn(assetDetailFn);
  const query = useQuery({
    queryKey: ["asset-detail", fundId, assetId],
    queryFn: () => load({ data: { fundId, assetId } }),
    retry: false,
  });
  const refresh = () => {
    void invalidateFund(qc, fundId);
  };
  const [dialog, setDialog] = useState<null | "edit" | "document" | "link" | "value" | "agreement">(null);
  const [replacing, setReplacing] = useState<Detail["documents"][number] | null>(null);
  const [withdrawing, setWithdrawing] = useState<Detail["documents"][number] | null>(null);
  const [reading, setReading] = useState<Detail["documents"][number] | null>(null);
  const [showEarlier, setShowEarlier] = useState(false);

  const openDoc = useServerFn(openAssetDocumentFn);
  const openLink = useServerFn(openAssetDocumentLinkFn);
  const openValueDoc = useServerFn(openValueDocumentFn);
  const open = useMutation({
    mutationFn: (input: {
      documentId?: string;
      sourceType?: "file" | "link";
      evidenceId?: string;
      tab: Window | null;
    }) => {
      if (input.evidenceId)
        return openValueDoc({ data: { fundId, evidenceId: input.evidenceId } });
      if (input.documentId)
        return input.sourceType === "link"
          ? openLink({ data: { fundId, documentId: input.documentId } })
          : openDoc({ data: { fundId, documentId: input.documentId } });
      throw new Error("Choose a document to open.");
    },
    onSuccess: (result, input) => sendTab(input.tab, result.url),
    onError: (error: Error, input) => {
      input.tab?.close();
      toast.error(error.message);
    },
  });

  if (query.isPending)
    return <p className="text-base text-muted-foreground">Loading this asset…</p>;
  if (query.error)
    return (
      <LoadError
        error={query.error}
        what="This asset"
        onRetry={() => void query.refetch()}
        audience="account"
      />
    );
  const data = query.data;
  const { asset, access } = data;
  const current = data.documents.filter((d) => d.status === "active");
  const earlier = data.documents.filter((d) => d.status !== "active");
  const checklist = assetDocumentChecklist(
    data.documents.map((d) => ({
      kind: d.kind,
      supersededAt: d.status === "replaced" ? "x" : null,
      withdrawnAt: d.status === "withdrawn" ? "x" : null,
    })),
  );
  const facts: [string, string][] = [
    ["Type", ASSET_CLASS_LABELS[asset.assetClass as PortfolioAssetClass] ?? asset.assetClass],
    ["Instrument", asset.instrument ?? "Not recorded"],
    ["Purchased", asset.acquisitionDate ? fmtDate(asset.acquisitionDate) : "Not recorded"],
    ["Cost", asset.costBasisCents == null ? "Not recorded" : usd(asset.costBasisCents)],
    ["Quantity", asset.quantity == null ? "Not recorded" : String(asset.quantity)],
    ["Ownership", asset.ownershipPct == null ? "Not recorded" : `${asset.ownershipPct}%`],
    ["Latest approved value", data.latest ? usd(data.latest.valueCents) : "Not valued yet"],
    ["Value date", data.latest ? fmtDate(data.latest.date) : "Not valued yet"],
  ];

  return (
    <section className="space-y-6">
      <div>
        <Link
          to="/manager/fund/$fundId/assets"
          params={{ fundId }}
          className="text-sm text-primary underline-offset-4 hover:underline"
        >
          Back to investments
        </Link>
        <div className="mt-2 flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 className="break-words text-2xl">{asset.assetName}</h2>
            <p className="mt-1 text-base text-muted-foreground">{asset.issuerName}</p>
          </div>
          <Badge variant="secondary" className="capitalize">
            {asset.status.replace(/_/g, " ")}
          </Badge>
        </div>
      </div>

      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <CardTitle className="text-lg">Summary</CardTitle>
              <CardDescription>
                The latest value is the most recent one that has been approved.
              </CardDescription>
            </div>
            {access.write && !access.editBlocked ? (
              <Button variant="outline" onClick={() => setDialog("edit")}>
                Edit details
              </Button>
            ) : null}
          </div>
        </CardHeader>
        <CardContent className="space-y-3">
          <dl className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {facts.map(([label, value]) => (
              <div key={label}>
                <dt className="text-sm text-muted-foreground">{label}</dt>
                <dd className="text-base font-medium">{value}</dd>
              </div>
            ))}
          </dl>
          {asset.note ? <p className="whitespace-pre-wrap text-base">{asset.note}</p> : null}
          {access.write && access.editBlocked ? (
            <p className="text-sm text-muted-foreground">{access.editBlocked}</p>
          ) : null}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <CardTitle className="text-lg">Documents</CardTitle>
              <CardDescription>
                Kept privately for the fund team and Harmonious. Investors do not see these files or shared links.
              </CardDescription>
            </div>
            {access.write ? (
              <div className="flex flex-wrap gap-2">
                <Button onClick={() => setDialog("agreement")}>Add the agreement</Button>
                <Button
                  variant="outline"
                  onClick={() => {
                    setReplacing(null);
                    setDialog("document");
                  }}
                >
                  Add document
                </Button>
                <Button
                  variant="outline"
                  onClick={() => {
                    setReplacing(null);
                    setDialog("link");
                  }}
                >
                  Add shared link
                </Button>
              </div>
            ) : null}
          </div>
        </CardHeader>
        <CardContent className="space-y-5">
          <div>
            <h3 className="text-sm font-medium">What is on file</h3>
            <ul className="mt-2 flex flex-wrap gap-2">
              {checklist.map((item) => (
                <li key={item.kind}>
                  <Badge variant={item.onFile ? "secondary" : "outline"}>
                    {item.label}: {item.onFile ? "on file" : "not on file"}
                  </Badge>
                </li>
              ))}
            </ul>
            <p className="mt-2 text-sm text-muted-foreground">
              This list is a guide. A missing document does not stop any work.
            </p>
          </div>
          {current.length === 0 ? (
            <p className="text-base text-muted-foreground">
              No documents or shared links are on file for this asset yet.
            </p>
          ) : (
            ASSET_DOCUMENT_GROUPS.map((group) => {
              const docs = current.filter((d) =>
                (group.kinds as readonly string[]).includes(d.kind),
              );
              if (docs.length === 0) return null;
              return (
                <div key={group.label}>
                  <h3 className="text-base font-medium">{group.label}</h3>
                  <div className="mt-2 divide-y rounded-md border">
                    {docs.map((doc) => (
                      <div
                        key={doc.id}
                        className="grid grid-cols-[minmax(0,1fr)] gap-3 p-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center"
                      >
                        <div className="min-w-0">
                          <p className="break-words text-base font-medium">{doc.title}</p>
                          <p className="mt-1 break-words text-sm text-muted-foreground">
                            {assetDocumentLabel(doc.kind)}
                            {doc.sourceType === "link" ? " · Shared link" : ""}
                            {doc.periodLabel ? ` · ${doc.periodLabel}` : ""}
                            {doc.documentDate ? ` · dated ${fmtDate(doc.documentDate)}` : ""} ·
                            added {fmtDate(doc.addedAt)} by {doc.addedBy}
                            {doc.version > 1 ? ` · version ${doc.version}` : ""}
                            {doc.supportsValues > 0
                              ? ` · supports ${doc.supportsValues} ${doc.supportsValues === 1 ? "value" : "values"}`
                              : ""}
                          </p>
                        </div>
                        <div className="flex flex-wrap justify-start gap-2 sm:justify-end">
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={open.isPending}
                            onClick={() => open.mutate({ documentId: doc.id, sourceType: doc.sourceType, tab: reserveTab() })}
                          >
                            Open
                          </Button>
                          {doc.sourceType === "file" ? (
                            <Button size="sm" variant="outline" onClick={() => setReading(doc)}>
                              Read with AI
                            </Button>
                          ) : null}
                          {access.write ? (
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => {
                                setReplacing(doc);
                                setDialog(doc.sourceType === "link" ? "link" : "document");
                              }}
                            >
                              Replace
                            </Button>
                          ) : null}
                          {access.write && doc.supportsValues === 0 ? (
                            <Button size="sm" variant="ghost" onClick={() => setWithdrawing(doc)}>
                              Withdraw
                            </Button>
                          ) : null}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              );
            })
          )}
          {earlier.length > 0 ? (
            <div>
              <Button
                variant="ghost"
                size="sm"
                aria-expanded={showEarlier}
                onClick={() => setShowEarlier(!showEarlier)}
              >
                {showEarlier ? "Hide" : "Show"} earlier and withdrawn versions ({earlier.length})
              </Button>
              {showEarlier ? (
                <div className="mt-2 divide-y rounded-md border">
                  {earlier.map((doc) => (
                    <div
                      key={doc.id}
                      className="grid grid-cols-[minmax(0,1fr)] gap-3 p-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center"
                    >
                      <div className="min-w-0">
                        <div className="break-words text-base">
                          {doc.title}{" "}
                          <Badge variant="outline">
                            {doc.status === "withdrawn" ? "Withdrawn" : "Replaced"}
                          </Badge>
                        </div>
                        <p className="mt-1 break-words text-sm text-muted-foreground">
                          {assetDocumentLabel(doc.kind)} · version {doc.version} · added{" "}
                          {fmtDate(doc.addedAt)}
                          {doc.withdrawnReason ? ` · ${doc.withdrawnReason}` : ""}
                        </p>
                      </div>
                      <div className="flex flex-wrap justify-start gap-2 sm:justify-end">
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={open.isPending}
                          onClick={() => open.mutate({ documentId: doc.id, sourceType: doc.sourceType, tab: reserveTab() })}
                        >
                          Open
                        </Button>
                        {doc.sourceType === "file" ? (
                          <Button size="sm" variant="outline" onClick={() => setReading(doc)}>
                            Read with AI
                          </Button>
                        ) : null}
                      </div>
                    </div>
                  ))}
                </div>
              ) : null}
            </div>
          ) : null}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <CardTitle className="text-lg">Values</CardTitle>
              <CardDescription>
                {access.staff
                  ? "A value you enter becomes the current value at once."
                  : "A value entered by the fund waits for Harmonious before it becomes the current value."}
              </CardDescription>
            </div>
            {access.write && asset.status !== "realized" ? (
              <Button onClick={() => setDialog("value")}>Add a value</Button>
            ) : null}
          </div>
        </CardHeader>
        <CardContent>
          {data.values.length === 0 ? (
            <p className="text-base text-muted-foreground">
              No value has been entered for this asset yet.
            </p>
          ) : (
            <div className="divide-y rounded-md border">
              {data.values.map((value) => (
                <div key={value.id} className="space-y-2 p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-base font-medium">
                      {usd(value.valueCents)}{" "}
                      <span className="font-normal text-muted-foreground">
                        as of {fmtDate(value.date)}
                      </span>
                    </p>
                    <Badge variant={value.status === "effective" ? "secondary" : "outline"}>
                      {VALUE_STATUS[value.status] ?? value.status}
                    </Badge>
                  </div>
                  <p className="text-sm text-muted-foreground">
                    {METHOD_LABELS[value.method as keyof typeof METHOD_LABELS] ?? value.method} ·
                    entered by {value.enteredBy}
                    {value.note ? ` · ${value.note}` : ""}
                  </p>
                  {value.documents.length === 0 ? (
                    <p className="text-sm text-muted-foreground">No supporting documents linked.</p>
                  ) : (
                    <ul className="flex flex-wrap gap-2">
                      {value.documents.map((doc) => (
                        <li key={doc.id}>
                          {doc.hasFile ? (
                            <Button
                              size="sm"
                              variant="outline"
                              disabled={open.isPending}
                              onClick={() => open.mutate({ evidenceId: doc.id, tab: reserveTab() })}
                            >
                              Open {doc.title}
                            </Button>
                          ) : (
                            <Badge variant="outline">{doc.title} (no file)</Badge>
                          )}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-lg">Bank activity</CardTitle>
          <CardDescription>Bank lines matched to this asset in Bank activity and Statement review. Shown for reference; nothing here changes the books.</CardDescription>
        </CardHeader>
        <CardContent>
          <AssetBankActivity fundId={fundId} assetId={assetId} costCents={asset.costBasisCents} />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-lg">History</CardTitle>
          <CardDescription>
            What was added, replaced, withdrawn or opened, most recent first.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {data.history.length === 0 ? (
            <p className="text-base text-muted-foreground">Nothing has been recorded yet.</p>
          ) : (
            <ul className="divide-y rounded-md border">
              {data.history.map((item) => (
                <li key={item.id} className="p-3 text-sm">
                  <span className="font-medium">{item.what}</span>
                  {item.detail ? `: ${item.detail}` : ""}
                  <span className="text-muted-foreground">
                    {" "}
                    · {item.who} · {new Date(item.at).toLocaleString()}
                  </span>
                  {item.reason ? (
                    <p className="text-muted-foreground">Reason: {item.reason}</p>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      {dialog === "document" ? (
        <DocumentDialog
          fundId={fundId}
          assetId={assetId}
          replacing={replacing}
          onClose={() => {
            setDialog(null);
            setReplacing(null);
          }}
          onSaved={refresh}
        />
      ) : null}
      {dialog === "link" ? (
        <LinkDialog
          fundId={fundId}
          assetId={assetId}
          replacing={replacing}
          onClose={() => {
            setDialog(null);
            setReplacing(null);
          }}
          onSaved={refresh}
        />
      ) : null}
      {dialog === "value" ? (
        <ValueDialog
          fundId={fundId}
          assetId={assetId}
          staff={access.staff}
          documents={current.filter((doc) => doc.sourceType === "file")}
          onClose={() => setDialog(null)}
          onSaved={refresh}
        />
      ) : null}
      {dialog === "edit" ? (
        <EditDialog
          fundId={fundId}
          asset={asset}
          onClose={() => setDialog(null)}
          onSaved={refresh}
        />
      ) : null}
      {withdrawing ? (
        <WithdrawDialog
          fundId={fundId}
          doc={withdrawing}
          onClose={() => setWithdrawing(null)}
          onSaved={refresh}
        />
      ) : null}
      {reading ? (
        <AssetDocumentReader fundId={fundId} document={reading} onClose={() => setReading(null)} />
      ) : null}
      {access.write ? (
        <AssetAgreementDialog
          fundId={fundId}
          asset={{ ...asset, note: asset.note }}
          editBlocked={access.editBlocked}
          open={dialog === "agreement"}
          onOpenChange={(next) => setDialog(next ? "agreement" : null)}
        />
      ) : null}
    </section>
  );
}

function DocumentDialog({
  fundId,
  assetId,
  replacing,
  onClose,
  onSaved,
}: {
  fundId: string;
  assetId: string;
  replacing: Detail["documents"][number] | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const upload = useServerFn(uploadAssetDocumentFn);
  const [kind, setKind] = useState<AssetDocumentKind>(
    (replacing?.kind as AssetDocumentKind | undefined) ?? "purchase_agreement",
  );
  const [names, setNames] = useState<Record<number, { mode: AssetUploadNameMode; edited: string }>>({});
  const [documentDate, setDocumentDate] = useState(replacing?.documentDate ?? "");
  const [period, setPeriod] = useState(replacing?.periodLabel ?? "");
  const [files, setFiles] = useState<File[]>([]);
  const tooBig = files.find((f) => f.size > MAX_ASSET_DOCUMENT_BYTES);
  const nameFor = (file: File, index: number) => assetUploadName(file.name, kind, names[index]?.mode ?? "original", names[index]?.edited ?? "");
  const needsTitle = files.some((file, index) => !nameFor(file, index) || nameFor(file, index).length > 200);
  const save = useMutation({
    mutationFn: async () => {
      for (const [index, file] of files.entries()) {
        const own = nameFor(file, index);
        await upload({
          data: {
            fundId,
            assetId,
            kind,
            title: own,
            documentDate: documentDate || null,
            periodLabel: period.trim() || null,
            fileName: file.name,
            base64: await fileToBase64(file),
            replacesId: replacing?.id ?? null,
          },
        });
      }
    },
    onSuccess: () => {
      toast.success(
        replacing
          ? "New version saved. The earlier version is kept in history."
          : files.length > 1
            ? `${files.length} documents added.`
            : "Document added.",
      );
      onSaved();
      onClose();
    },
    onError: (error: Error) => {
      toast.error(error.message);
      onSaved();
    },
  });
  return (
    <Dialog open onOpenChange={(value) => !value && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{replacing ? `Replace ${replacing.title}` : "Add document"}</DialogTitle>
          <DialogDescription>
            {replacing
              ? "The earlier version stays in this asset's history."
              : "Choose the type, then the file. You can choose several files of the same type."}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          {!replacing ? (
            <div className="space-y-1">
              <Label htmlFor="doc-kind">Type of document</Label>
              <select
                id="doc-kind"
                className={select}
                value={kind}
                onChange={(e) => setKind(e.target.value as AssetDocumentKind)}
              >
                {ASSET_DOCUMENT_GROUPS.map((group) => (
                  <optgroup key={group.label} label={group.label}>
                    {group.kinds.map((k) => (
                      <option key={k} value={k}>
                        {ASSET_DOCUMENT_LABELS[k]}
                      </option>
                    ))}
                  </optgroup>
                ))}
              </select>
            </div>
          ) : null}
          <div className="space-y-1">
            <Label htmlFor="doc-file">{replacing ? "New file" : "File or files"}</Label>
            <Input
              id="doc-file"
              type="file"
              multiple={!replacing}
              accept=".pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.png,.jpg,.jpeg,.csv,.txt"
              onChange={(e) => {
                setFiles(Array.from(e.target.files ?? []));
                setNames({});
              }}
            />
            <p className="text-sm text-muted-foreground">
              PDF, Word, Excel, PowerPoint, image, CSV or text. Up to 20 MB each.
            </p>
          </div>
          {files.map((file, index) => {
            const choice = names[index] ?? { mode: "original" as const, edited: file.name };
            return (
              <div key={`${index}-${file.name}`} className="min-w-0 space-y-2 rounded-lg border p-3">
                <p className="break-all text-sm text-muted-foreground">Original file: {file.name}</p>
                <Label htmlFor={`doc-name-mode-${index}`}>Naming choice for {file.name}</Label>
                <select id={`doc-name-mode-${index}`} className={select} value={choice.mode}
                  onChange={(e) => setNames((previous) => ({ ...previous, [index]: { ...choice, mode: e.target.value as AssetUploadNameMode } }))}>
                  <option value="original">Keep original name</option>
                  <option value="edited">Edit document name</option>
                  <option value="type">Use document type</option>
                </select>
                {choice.mode === "edited" ? (
                  <div className="space-y-1">
                    <Label htmlFor={`doc-name-${index}`}>Document name for {file.name}</Label>
                    <Input id={`doc-name-${index}`} value={choice.edited} maxLength={200}
                      onChange={(e) => setNames((previous) => ({ ...previous, [index]: { ...choice, edited: e.target.value } }))} />
                  </div>
                ) : null}
                <p className="break-all text-sm">Saved name: {nameFor(file, index) || "Enter a document name"}</p>
              </div>
            );
          })}
          {files.length ? <p className="text-sm text-muted-foreground">Choose a name for each document. The original filename is always kept with the file.</p> : null}
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <Label htmlFor="doc-date">Document date (optional)</Label>
              <Input
                id="doc-date"
                type="date"
                value={documentDate}
                onChange={(e) => setDocumentDate(e.target.value)}
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="doc-period">Period (optional)</Label>
              <Input
                id="doc-period"
                value={period}
                maxLength={60}
                onChange={(e) => setPeriod(e.target.value)}
                placeholder="For example Q3 2026 or 2025"
              />
            </div>
          </div>
          {tooBig ? (
            <p role="alert" className="text-sm text-destructive">
              {tooBig.name} is larger than 20 MB.
            </p>
          ) : null}
          {needsTitle ? (
            <p className="text-sm text-muted-foreground">
              Enter a document name of 1 to 200 characters for each file.
            </p>
          ) : null}
          <div className="flex flex-wrap gap-2">
            <Button
              disabled={files.length === 0 || !!tooBig || needsTitle || save.isPending}
              onClick={() => save.mutate()}
            >
              {save.isPending
                ? "Saving…"
                : replacing
                  ? "Save new version"
                  : files.length > 1
                    ? `Add ${files.length} documents`
                    : "Add document"}
            </Button>
            <Button variant="ghost" onClick={onClose}>
              Cancel
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function LinkDialog({
  fundId,
  assetId,
  replacing,
  onClose,
  onSaved,
}: {
  fundId: string;
  assetId: string;
  replacing: Detail["documents"][number] | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const add = useServerFn(addAssetDocumentLinkFn);
  const [kind, setKind] = useState<AssetDocumentKind>(
    (replacing?.kind as AssetDocumentKind | undefined) ?? "purchase_agreement",
  );
  const [title, setTitle] = useState(replacing?.title ?? "");
  const [url, setUrl] = useState("");
  const [documentDate, setDocumentDate] = useState(replacing?.documentDate ?? "");
  const [period, setPeriod] = useState(replacing?.periodLabel ?? "");
  const needsTitle = kind === "other" && !title.trim();
  const save = useMutation({
    mutationFn: () =>
      add({
        data: {
          fundId,
          assetId,
          kind,
          title: title.trim() || null,
          documentDate: documentDate || null,
          periodLabel: period.trim() || null,
          url: url.trim(),
          replacesId: replacing?.id ?? null,
        },
      }),
    onSuccess: () => {
      toast.success(
        replacing
          ? "New shared link saved. The earlier version is kept in history."
          : "Shared link added.",
      );
      onSaved();
      onClose();
    },
    onError: (error: Error) => toast.error(error.message),
  });
  return (
    <Dialog open onOpenChange={(value) => !value && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{replacing ? `Replace ${replacing.title}` : "Add shared link"}</DialogTitle>
          <DialogDescription>
            Save a secure link to a document kept elsewhere. The hosting site still controls who can open it.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          {!replacing ? (
            <div className="space-y-1">
              <Label htmlFor="link-kind">Type of document</Label>
              <select
                id="link-kind"
                className={select}
                value={kind}
                onChange={(event) => setKind(event.target.value as AssetDocumentKind)}
              >
                {ASSET_DOCUMENT_GROUPS.map((group) => (
                  <optgroup key={group.label} label={group.label}>
                    {group.kinds.map((item) => (
                      <option key={item} value={item}>
                        {ASSET_DOCUMENT_LABELS[item]}
                      </option>
                    ))}
                  </optgroup>
                ))}
              </select>
            </div>
          ) : null}
          <div className="space-y-1">
            <Label htmlFor="link-url">Secure web link</Label>
            <Input
              id="link-url"
              type="url"
              value={url}
              maxLength={2000}
              placeholder="https://"
              spellCheck={false}
              onChange={(event) => setUrl(event.target.value)}
            />
            <p className="text-sm text-muted-foreground">The link must start with https://.</p>
          </div>
          <div className="space-y-1">
            <Label htmlFor="link-title">{kind === "other" ? "Description" : "Title (optional)"}</Label>
            <Input
              id="link-title"
              value={title}
              maxLength={200}
              onChange={(event) => setTitle(event.target.value)}
              placeholder={kind === "other" ? "What is this document?" : "Uses the document type if left blank"}
            />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <Label htmlFor="link-date">Document date (optional)</Label>
              <Input
                id="link-date"
                type="date"
                value={documentDate}
                onChange={(event) => setDocumentDate(event.target.value)}
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="link-period">Period (optional)</Label>
              <Input
                id="link-period"
                value={period}
                maxLength={60}
                onChange={(event) => setPeriod(event.target.value)}
                placeholder="For example Q3 2026 or 2025"
              />
            </div>
          </div>
          {needsTitle ? (
            <p className="text-sm text-muted-foreground">Describe the document so others know what it is.</p>
          ) : null}
          <div className="flex flex-wrap gap-2">
            <Button disabled={!url.trim() || needsTitle || save.isPending} onClick={() => save.mutate()}>
              {save.isPending ? "Saving…" : replacing ? "Save new link" : "Add shared link"}
            </Button>
            <Button variant="ghost" onClick={onClose}>Cancel</Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function ValueDialog({
  fundId,
  assetId,
  staff,
  documents,
  onClose,
  onSaved,
}: {
  fundId: string;
  assetId: string;
  staff: boolean;
  documents: Detail["documents"];
  onClose: () => void;
  onSaved: () => void;
}) {
  const record = useServerFn(recordAssetMarkFn);
  const [value, setValue] = useState("");
  const [date, setDate] = useState(today());
  const [method, setMethod] = useState<(typeof VALUE_METHODS)[number]>(
    staff ? "third_party" : "manager_mark",
  );
  const [noteText, setNoteText] = useState("");
  const [chosen, setChosen] = useState<string[]>([]);
  const cents = toCents(value);
  const save = useMutation({
    mutationFn: () =>
      record({
        data: {
          fundId,
          assetId,
          valueCents: cents ?? 0,
          date,
          method,
          note: noteText.trim() || null,
          ...(chosen.length ? { documentIds: chosen } : {}),
        },
      }),
    onSuccess: (result) => {
      toast.success(
        result.status === "effective"
          ? "Value recorded."
          : "Value sent to Harmonious for approval.",
      );
      onSaved();
      onClose();
    },
    onError: (error: Error) => toast.error(error.message),
  });
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Add a value</DialogTitle>
          <DialogDescription>
            {staff
              ? "This becomes the asset's current value when you save."
              : "Harmonious reviews this before it becomes the asset's current value."}{" "}
            Nothing is posted to the books from here.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <Label htmlFor="val-amount">Value ($)</Label>
              <Input
                id="val-amount"
                inputMode="decimal"
                value={value}
                onChange={(e) => setValue(e.target.value)}
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="val-date">As of</Label>
              <Input
                id="val-date"
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
              />
            </div>
          </div>
          <div className="space-y-1">
            <Label htmlFor="val-method">How the value was set</Label>
            <select
              id="val-method"
              className={select}
              value={method}
              onChange={(e) => setMethod(e.target.value as (typeof VALUE_METHODS)[number])}
            >
              {VALUE_METHODS.map((m) => (
                <option key={m} value={m}>
                  {METHOD_LABELS[m]}
                </option>
              ))}
            </select>
          </div>
          <div className="space-y-1">
            <Label htmlFor="val-note">Source or note (optional)</Label>
            <Textarea
              id="val-note"
              value={noteText}
              maxLength={2000}
              onChange={(e) => setNoteText(e.target.value)}
            />
          </div>
          <fieldset className="space-y-2">
            <legend className="text-sm font-medium">Supporting documents</legend>
            {documents.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                No documents are on this asset yet. Add the valuation report under Documents first,
                then choose it here.
              </p>
            ) : (
              documents.map((doc) => (
                <label
                  key={doc.id}
                  className="flex items-start gap-3 rounded-md border p-3 text-base"
                >
                  <input
                    type="checkbox"
                    className="mt-1 size-4"
                    checked={chosen.includes(doc.id)}
                    onChange={(e) =>
                      setChosen(
                        e.target.checked
                          ? [...chosen, doc.id]
                          : chosen.filter((id) => id !== doc.id),
                      )
                    }
                  />
                  <span className="min-w-0">
                    <span className="break-words font-medium">{doc.title}</span>
                    <span className="block text-sm text-muted-foreground">
                      {assetDocumentLabel(doc.kind)}
                      {doc.periodLabel ? ` · ${doc.periodLabel}` : ""}
                    </span>
                  </span>
                </label>
              ))
            )}
          </fieldset>
          <div className="flex flex-wrap gap-2">
            <Button
              disabled={cents == null || !date || save.isPending}
              onClick={() => save.mutate()}
            >
              {save.isPending ? "Saving…" : "Save value"}
            </Button>
            <Button variant="ghost" onClick={onClose}>
              Cancel
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function EditDialog({
  fundId,
  asset,
  onClose,
  onSaved,
}: {
  fundId: string;
  asset: Detail["asset"];
  onClose: () => void;
  onSaved: () => void;
}) {
  const update = useServerFn(updateFundAssetFn);
  const [f, setF] = useState({
    assetName: asset.assetName,
    issuerName: asset.issuerName,
    assetClass: asset.assetClass as PortfolioAssetClass,
    instrument: asset.instrument ?? "",
    acquisitionDate: asset.acquisitionDate ?? "",
    quantity: asset.quantity == null ? "" : String(asset.quantity),
    ownership: asset.ownershipPct == null ? "" : String(asset.ownershipPct),
    cost: asset.costBasisCents == null ? "" : (asset.costBasisCents / 100).toFixed(2),
    note: asset.note ?? "",
  });
  const num = (v: string) => (v.trim() === "" || Number.isNaN(Number(v)) ? null : Number(v));
  const save = useMutation({
    mutationFn: () =>
      update({
        data: {
          fundId,
          assetId: asset.id,
          assetName: f.assetName.trim(),
          issuerName: f.issuerName.trim() || f.assetName.trim(),
          assetClass: f.assetClass,
          instrument: f.instrument.trim() || null,
          acquisitionDate: f.acquisitionDate || null,
          quantity: num(f.quantity),
          ownershipPct: num(f.ownership),
          costBasisCents: toCents(f.cost) ?? 0,
          note: f.note.trim() || null,
        },
      }),
    onSuccess: () => {
      toast.success("Asset details saved.");
      onSaved();
      onClose();
    },
    onError: (error: Error) => toast.error(error.message),
  });
  const field = (
    key:
      | "assetName"
      | "issuerName"
      | "instrument"
      | "acquisitionDate"
      | "quantity"
      | "ownership"
      | "cost",
    label: string,
    type = "text",
  ) => (
    <div className="space-y-1">
      <Label htmlFor={`edit-${key}`}>{label}</Label>
      <Input
        id={`edit-${key}`}
        type={type}
        value={f[key]}
        onChange={(e) => setF({ ...f, [key]: e.target.value })}
      />
    </div>
  );
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Edit asset details</DialogTitle>
          <DialogDescription>
            The earlier details are kept in this asset's history. This does not change any value or
            post to the books.
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-3 sm:grid-cols-2">
          {field("assetName", "Asset name")}
          {field("issuerName", "Company or issuer")}
          <div className="space-y-1">
            <Label htmlFor="edit-class">Type</Label>
            <select
              id="edit-class"
              className={select}
              value={f.assetClass}
              onChange={(e) => setF({ ...f, assetClass: e.target.value as PortfolioAssetClass })}
            >
              {PORTFOLIO_ASSET_CLASSES.map((c) => (
                <option key={c} value={c}>
                  {ASSET_CLASS_LABELS[c]}
                </option>
              ))}
            </select>
          </div>
          {field("instrument", "Instrument (optional)")}
          {field("acquisitionDate", "Purchase date", "date")}
          {field("cost", "Cost ($)")}
          {field("quantity", "Quantity (optional)")}
          {field("ownership", "Ownership % (optional)")}
        </div>
        <div className="space-y-1">
          <Label htmlFor="edit-note">Notes (optional)</Label>
          <Textarea
            id="edit-note"
            value={f.note}
            maxLength={2000}
            onChange={(e) => setF({ ...f, note: e.target.value })}
          />
        </div>
        <div className="flex flex-wrap gap-2">
          <Button disabled={!f.assetName.trim() || save.isPending} onClick={() => save.mutate()}>
            {save.isPending ? "Saving…" : "Save details"}
          </Button>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function WithdrawDialog({
  fundId,
  doc,
  onClose,
  onSaved,
}: {
  fundId: string;
  doc: Detail["documents"][number];
  onClose: () => void;
  onSaved: () => void;
}) {
  const withdraw = useServerFn(withdrawAssetDocumentFn);
  const withdrawLink = useServerFn(withdrawAssetDocumentLinkFn);
  const [reason, setReason] = useState("");
  const save = useMutation({
    mutationFn: () =>
      doc.sourceType === "link"
        ? withdrawLink({ data: { fundId, documentId: doc.id, reason: reason.trim() } })
        : withdraw({ data: { fundId, documentId: doc.id, reason: reason.trim() } }),
    onSuccess: () => {
      toast.success("Document withdrawn. It stays in the asset's history.");
      onSaved();
      onClose();
    },
    onError: (error: Error) => toast.error(error.message),
  });
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Withdraw {doc.title}?</DialogTitle>
          <DialogDescription>
            Use this for a document filed by mistake. It leaves the current list but stays in the
            asset's history, and it cannot be put back.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-1">
          <Label htmlFor="withdraw-reason">Why is it being withdrawn?</Label>
          <Textarea
            id="withdraw-reason"
            value={reason}
            maxLength={500}
            onChange={(e) => setReason(e.target.value)}
          />
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            variant="destructive"
            disabled={reason.trim().length < 5 || save.isPending}
            onClick={() => save.mutate()}
          >
            {save.isPending ? "Withdrawing…" : "Withdraw document"}
          </Button>
          <Button variant="ghost" onClick={onClose}>
            Keep it
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
