import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Copy, Download } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { getFilingForm } from "@/lib/close-filings.functions";
import type { FilingForm } from "@/lib/filing-forms";

async function downloadPdf(form: FilingForm, fileName: string, worksheet = false) {
  const { renderFilingPdf, renderFilingWorksheetPdf } = await import("@/lib/filing-pdf");
  const bytes = await (worksheet ? renderFilingWorksheetPdf(form) : renderFilingPdf(form));
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([bytes as BlobPart], { type: "application/pdf" }));
  a.download = fileName;
  a.click();
  URL.revokeObjectURL(a.href);
}

async function downloadOfficial(form: FilingForm, fileName: string) {
  const { renderOfficialFormDPdf } = await import("@/lib/filing-pdf");
  const bytes = await renderOfficialFormDPdf(form.formD);
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([bytes as BlobPart], { type: "application/pdf" }));
  a.download = fileName;
  a.click();
  URL.revokeObjectURL(a.href);
}

export function FilingFormDialog({ filingId, fileName, open, onOpenChange }: { filingId: string; fileName: string; open: boolean; onOpenChange: (o: boolean) => void }) {
  const load = useServerFn(getFilingForm);
  const q = useQuery({ queryKey: ["filing-form", filingId], queryFn: () => load({ data: { id: filingId } }), enabled: open });
  const form = q.data as FilingForm | undefined;
  const missing = form?.sections.reduce((n, s) => n + s.fields.filter((x) => x.needsEntry).length, 0) ?? 0;
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!form?.formD) return;
    let url: string | null = null, live = true;
    import("@/lib/filing-pdf").then((m) => m.renderFilingPdf(form)).then((bytes) => {
      if (!live) return;
      url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: "application/pdf" }));
      setPreviewUrl(url);
    }).catch(() => toast.error("Couldn't create the Form D preview."));
    return () => { live = false; if (url) URL.revokeObjectURL(url); setPreviewUrl(null); };
  }, [form]);
  const copy = (v: string) => navigator.clipboard.writeText(v).then(() => toast.success("Copied"));

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[85vh] max-w-3xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{form?.title ?? "Filing form"}</DialogTitle>
          <DialogDescription>{form ? `${form.subtitle}. ${form.where}` : "Loading..."}</DialogDescription>
        </DialogHeader>
        {q.error && <p className="text-sm text-destructive">{(q.error as Error).message}</p>}
        {form && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              {missing ? <Badge variant="destructive">{missing} field{missing === 1 ? "" : "s"} need entry</Badge> : <Badge variant="secondary">All fields filled</Badge>}
              {form.kind === "form_d" ? <div className="flex flex-wrap gap-2">
                <Button size="sm" onClick={() => downloadPdf(form, fileName).catch(() => toast.error("Couldn't create the Form D."))}><Download className="mr-1 h-4 w-4" />Download filled Form D</Button>
                <Button size="sm" variant="outline" onClick={() => downloadOfficial(form, `official-${fileName}`).catch(() => toast.error("Couldn't fill the official Form D."))}><Download className="mr-1 h-4 w-4" />Official Form D (filled)</Button>
                <Button size="sm" variant="outline" onClick={() => downloadPdf(form, `worksheet-${fileName}`, true).catch(() => toast.error("Couldn't create the worksheet."))}><Download className="mr-1 h-4 w-4" />Preparation worksheet</Button>
              </div> : <Button size="sm" onClick={() => downloadPdf(form, fileName).catch(() => toast.error("Couldn't create the PDF."))}><Download className="mr-1 h-4 w-4" />Download PDF</Button>}
            </div>
            {form.kind === "form_d" && <p className="text-sm text-muted-foreground">This Form D is filled from the fund's details. Anything marked "Needs entry" isn't on file yet; add it to the fund and prepare again. Nothing is filed until you submit it on EDGAR.</p>}
            {form.kind === "form_d" && (previewUrl
              ? <iframe title="Filled Form D" src={previewUrl} className="h-[60vh] w-full rounded border" />
              : <p className="text-sm text-muted-foreground">Building the Form D...</p>)}
            {form.sections.map((s) => (
              <div key={s.title} className="rounded border">
                <p className="bg-muted px-3 py-1.5 text-sm font-medium">{s.title}</p>
                <dl className="divide-y">
                  {s.fields.map((fld, i) => (
                    <div key={i} className="grid grid-cols-[1fr_1fr_auto] items-center gap-2 px-3 py-1.5 text-xs">
                      <dt className="text-muted-foreground">{fld.label}</dt>
                      <dd className={fld.needsEntry ? "font-medium text-destructive" : "font-medium"}>{fld.needsEntry ? "Needs entry" : fld.value}</dd>
                      {fld.needsEntry || !fld.value ? <span /> : <Button size="icon" variant="ghost" className="h-6 w-6" aria-label={`Copy ${fld.label}`} onClick={() => copy(fld.value)}><Copy className="h-3 w-3" /></Button>}
                    </div>
                  ))}
                </dl>
              </div>
            ))}
            {form.notices.map((n) => <p key={n} className="text-xs text-muted-foreground">{n}</p>)}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
