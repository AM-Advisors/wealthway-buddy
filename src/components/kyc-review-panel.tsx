import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { CheckCircle2, XCircle, Clock, MinusCircle, Image as ImageIcon } from "lucide-react";
import { prettyStatus } from "@/lib/status";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { verificationImagesFn } from "@/lib/account-kyc.functions";
import { managerVerificationImagesFn } from "@/lib/manager-verification.functions";
import type { ManagerVerificationScope } from "@/lib/manager-verification-model";
import { reviewCheckGroups, reviewReasonGroups, reviewStatus, type ReviewCheckKey, type ReviewDetails, type ReviewStatus } from "@/lib/kyc-review-model";

const ICON = { pass: CheckCircle2, fail: XCircle, review: Clock, none: MinusCircle };
const COLOR = { pass: "text-primary", fail: "text-destructive", review: "text-accent-foreground", none: "text-muted-foreground" };
const LABEL = { pass: "Passed", fail: "Failed", review: "Needs review", none: "Not done" };
const yn = (v: boolean | null | undefined) => (v == null ? " · " : v ? "Yes" : "No");

function Status({ s }: { s: ReviewStatus | undefined }) {
  const t = s ?? "none"; const I = ICON[t];
  return <span className={`flex items-center gap-1 text-sm ${COLOR[t]}`}><I className="h-4 w-4" />{LABEL[t]}</span>;
}
function Card({ title, s, children }: { title: string; s?: ReviewStatus; children?: React.ReactNode }) {
  return (
    <div className="rounded-lg border p-4">
      <div className="mb-3 flex items-center justify-between gap-2"><h3 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">{title}</h3><Status s={s} /></div>
      {children}
    </div>
  );
}
function Row({ k, v }: { k: string; v: unknown }) {
  return <div className="min-w-0"><dt className="text-xs text-muted-foreground">{k}</dt><dd className="break-words text-sm">{v == null || v === "" ? "Not recorded" : String(v)}</dd></div>;
}
const Grid = ({ children }: { children: React.ReactNode }) => <dl className="grid grid-cols-2 gap-3">{children}</dl>;

/** Never infer a specific triggering warning from its wording or a match count. */
export function KycReviewReasons({ rd }: { rd: ReviewDetails }) {
  const reasons = reviewReasonGroups(rd);
  return <section className="rounded-lg border p-4" aria-label="Why this is in review">
    <h3 className="mb-2 text-base font-semibold">Why this is in review</h3>
    {reasons.length ? <>
      <p className="mb-3 text-sm text-muted-foreground">These checks were marked Needs review or Failed by the provider. Notes describe findings, not necessarily the specific trigger.</p>
      <ul className="space-y-3">{reasons.map((reason) => <li key={reason.key}>
        <div className="flex flex-wrap items-center gap-2"><span className="font-medium">{reason.title}</span><Status s={reason.status} /></div>
        {!!reason.warnings.length && <ul className="mt-1 list-disc pl-5 text-sm">{reason.warnings.filter((warning) => !/^(info|informational|information)$/i.test(warning.providerType ?? "")).map((warning, i) => <li key={i}>{warning.text}</li>)}</ul>}
        {reason.warnings.length === 0 && <p className="text-sm text-muted-foreground">No detailed reason was recorded for this check.</p>}
      </li>)}</ul>
    </> : <p className="text-sm text-muted-foreground">No individual check is recorded as Needs review or Failed. The provider's overall result or the current Harmonious decision may still require review; check the decision note and original evidence.</p>}
    <p className="mt-3 text-sm text-muted-foreground">Warnings on passed checks and possible watchlist matches alone do not create a review hold.</p>
  </section>;
}

function CheckWarnings({ rd, checkKey }: { rd: ReviewDetails; checkKey: ReviewCheckKey }) {
  const group = reviewCheckGroups(rd).find((check) => check.key === checkKey);
  if (!group?.warnings.length) return null;
  return <div className="mt-3 border-t pt-3">
    <p className="text-xs font-medium">{group.title} notes{group.status === "pass" ? " · Passed check, not a review hold" : ""}</p>
    <ul className="mt-1 space-y-2 text-sm">{group.warnings.map((warning, i) => <li key={i} className="break-words">
      <span>{warning.text}</span>
      <span className="block text-xs text-muted-foreground">{warning.providerType ? `Provider warning type: ${warning.providerType}` : "Warning type not recorded"}. {group.status === "pass" ? "Informational for this review." : "This note alone does not identify the specific review trigger."}</span>
    </li>)}</ul>
  </div>;
}

/** Full verification session review (display only). Photos load on demand and are never stored. */
export function KycReviewPanel({ rd, checkId, scope }: { rd: ReviewDetails; checkId: string | null; scope?: ManagerVerificationScope | null }) {
  const imgs = useServerFn(verificationImagesFn);
  const managerImgs = useServerFn(managerVerificationImagesFn);
  const [images, setImages] = useState<Array<{ label: string; url: string }> | null>(null);
  const m = useMutation({
    mutationFn: () => {
      if (!checkId) throw new Error("No account check selected.");
      return scope ? managerImgs({ data: { checkId, ...scope } }) : imgs({ data: { checkId } });
    },
    onSuccess: (r) => { setImages(r); if (!r.length) toast.message("No photos are available for this session."); },
    onError: (e: Error) => toast.error(e.message),
  });
  const id = rd.idDocument;
  return (
    <div className="space-y-4">
      <Card title={`Verification session${rd.sessionNumber ? ` #${rd.sessionNumber}` : ""}`} s={reviewStatus(rd.status)}>
        <Grid>
          <Row k="Provider result" v={rd.status} />
          <Row k="Started" v={rd.createdAt ? new Date(rd.createdAt).toLocaleString() : null} />
          <Row k="Steps" v={rd.features.map((f) => f.replace(/_/g, " ").toLowerCase()).join(", ")} />
          <Row k="Details refreshed" v={new Date(rd.capturedAt).toLocaleString()} />
        </Grid>
        {checkId && <div className="mt-3 print:hidden"><Button size="sm" variant="outline" disabled={m.isPending} onClick={() => m.mutate()}><ImageIcon className="mr-1 h-4 w-4" />{images ? "Refresh photos" : "Show ID and selfie photos"}</Button></div>}
        {images && !!images.length && (
          <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3">{images.map((i) => (
            <figure key={i.label} className="space-y-1"><img src={i.url} alt={i.label} referrerPolicy="no-referrer" className="h-52 w-full rounded-md border object-contain" /><figcaption className="text-xs text-muted-foreground">{i.label}</figcaption></figure>
          ))}</div>
        )}
      </Card>
      <div className="grid gap-4 lg:grid-cols-2">
        {id && <Card title="ID document" s={id.status}>
          <Grid>
            <Row k="Type" v={[id.type, id.subtype].filter(Boolean).join(" · ")} />
            <Row k="Number" v={id.numberLast4 ? `••••${id.numberLast4}` : null} />
            <Row k="Name on ID" v={id.fullName} />
            <Row k="Date of birth" v={id.dateOfBirth ? `${id.dateOfBirth}${id.age ? ` (age ${id.age})` : ""}` : null} />
            <Row k="Issued" v={id.issued} />
            <Row k="Expires" v={id.expires} />
            <Row k="Country / state" v={[id.country, id.region].filter(Boolean).join(" · ")} />
            <Row k="Barcodes read" v={id.barcodes.join(", ")} />
            <div className="col-span-2"><Row k={`Address on ID${id.addressVerified ? " (verified)" : ""}`} v={id.address} /></div>
          </Grid>
          <CheckWarnings rd={rd} checkKey="idDocument" />
        </Card>}
        {(rd.liveness || rd.faceMatch) && <Card title="Liveness & face match" s={[rd.liveness?.status, rd.faceMatch?.status].includes("fail") ? "fail" : [rd.liveness?.status, rd.faceMatch?.status].every((x) => x === "pass") ? "pass" : "review"}>
          <Grid>
            <Row k="Liveness" v={rd.liveness ? `${rd.liveness.raw ? prettyStatus(rd.liveness.raw) : "Not recorded"}${rd.liveness.score != null ? ` · ${rd.liveness.score}%` : ""}` : "Not done"} />
            <Row k="Method" v={rd.liveness?.method?.toLowerCase()} />
            <Row k="Face match" v={rd.faceMatch ? `${rd.faceMatch.raw ? prettyStatus(rd.faceMatch.raw) : "Not recorded"}${rd.faceMatch.score != null ? ` · ${rd.faceMatch.score}%` : ""}` : "Not done"} />
            <Row k="Estimated age" v={rd.liveness?.ageEstimate != null ? Math.round(rd.liveness.ageEstimate) : null} />
          </Grid>
          <CheckWarnings rd={rd} checkKey="liveness" /><CheckWarnings rd={rd} checkKey="faceMatch" />
        </Card>}
        {rd.aml && <Card title="Watchlist / AML" s={rd.aml.status}>
          <p className="mb-2 text-sm">{rd.aml.totalHits} possible match{rd.aml.totalHits === 1 ? "" : "es"} · provider result {rd.aml.raw ? prettyStatus(rd.aml.raw) : "Not recorded"}</p>
          {!!rd.aml.hits.length && <ul className="max-h-72 space-y-2 overflow-auto print:max-h-none">{rd.aml.hits.map((h, i) => (
            <li key={i} className="rounded-md border px-3 py-2 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2"><span className="font-medium text-sm">{h.caption ?? "Unnamed"}</span><span className="flex gap-1">{h.pep && <Badge variant="destructive">PEP</Badge>}{h.matchScore != null && <Badge variant="outline">Name match {h.matchScore}%</Badge>}{h.riskScore != null && <Badge variant="secondary">Risk {h.riskScore}</Badge>}</span></div>
              <p className="text-muted-foreground">{[h.datasets.join(", "), h.lists.join(", "), h.countries.join(", "), h.birthDates.length ? `Born ${h.birthDates.join(", ")}` : "No birth date on record"].filter(Boolean).join(" · ")}</p>
              {h.summary && <p>{h.summary}</p>}
            </li>))}</ul>}
          <CheckWarnings rd={rd} checkKey="aml" />
        </Card>}
        {rd.email && <Card title="Email check" s={rd.email.status}>
          <Grid><Row k="Email" v={rd.email.email} /><Row k="Disposable" v={yn(rd.email.disposable)} /><Row k="Found in data breaches" v={yn(rd.email.breached)} /><Row k="Breaches" v={rd.email.breaches.join("; ")} /></Grid>
          <CheckWarnings rd={rd} checkKey="email" />
        </Card>}
        {rd.phone && <Card title="Phone check" s={rd.phone.status}><Grid><Row k="Number" v={rd.phone.numberLast4 ? `••••${rd.phone.numberLast4}` : null} /><Row k="Carrier" v={rd.phone.carrier} /><Row k="Type" v={rd.phone.type} /></Grid><CheckWarnings rd={rd} checkKey="phone" /></Card>}
        {rd.address && <Card title="Proof of address" s={rd.address.status}><Grid><div className="col-span-2"><Row k="Address" v={rd.address.address} /></div></Grid><CheckWarnings rd={rd} checkKey="address" /></Card>}
        {rd.device && <Card title="Device & IP" s={rd.device.status}>
          <Grid>
            <Row k="IP address" v={rd.device.ip} /><Row k="Location" v={[rd.device.city, rd.device.state, rd.device.country].filter(Boolean).join(", ")} />
            <Row k="Network" v={rd.device.isp} /><Row k="VPN / Tor / data center" v={`${yn(rd.device.vpnOrTor)} / ${yn(rd.device.dataCenter)}`} />
            <Row k="Device" v={[rd.device.device, rd.device.os, rd.device.browser].filter(Boolean).join(" · ")} />
            <Row k="Distance from ID address" v={rd.device.distanceFromIdKm != null ? `${Math.round(rd.device.distanceFromIdKm)} km` : null} />
          </Grid>
          <CheckWarnings rd={rd} checkKey="device" />
        </Card>}
        {rd.expected && <Card title="Details we sent to compare"><Grid>{Object.entries(rd.expected).map(([k, v]) => <Row key={k} k={k.replace(/_/g, " ")} v={v} />)}</Grid></Card>}
        {!!rd.questionnaire.length && <Card title="Questionnaire"><Grid>{rd.questionnaire.map((q, i) => <div key={i} className="col-span-2"><Row k={q.question} v={q.answer} /></div>)}</Grid></Card>}
        {!!rd.reviews.length && <Card title="Provider review history"><ul className="space-y-1 text-sm">{rd.reviews.map((r, i) => <li key={i}>{r.at ? new Date(r.at).toLocaleString() : ""} · {r.newStatus} {r.comment ? ` · ${r.comment}` : ""}</li>)}</ul></Card>}
      </div>
    </div>
  );
}
