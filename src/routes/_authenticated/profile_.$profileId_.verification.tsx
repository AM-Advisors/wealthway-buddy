import { useEffect, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { CheckCircle2, Circle, FileText } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { fileToBase64 } from "@/components/fund-tabs/shared";
import {
  getEntityApplicationFn, removeEntityDocumentFn, saveEntityApplicationFn, submitEntityApplicationFn, uploadEntityDocumentFn,
} from "@/lib/entity-application.functions";
import { needsEin } from "@/lib/entity-application-model";

export const Route = createFileRoute("/_authenticated/profile_/$profileId_/verification")({
  head: () => ({
    meta: [
      { title: "Business verification | Harmonious" },
      { name: "description", content: "Submit your trust or business details, address, EIN and documents for verification." },
      { property: "og:title", content: "Business verification | Harmonious" },
      { property: "og:description", content: "Verify your trust or business with Harmonious." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: EntityVerificationPage,
});

const STATUS: Record<string, { label: string; tone: "secondary" | "default" | "destructive" | "outline"; text: string }> = {
  not_started: { label: "Not submitted", tone: "outline", text: "Fill in the details below, add your documents, then submit." },
  pending: { label: "In progress", tone: "outline", text: "Fill in the details below, add your documents, then submit." },
  review: { label: "Harmonious reviewing", tone: "secondary", text: "Your application is with Harmonious. We'll let you know if anything else is needed." },
  approved: { label: "Verified", tone: "default", text: "This business is verified. Message Harmonious if any detail changes." },
  declined: { label: "Needs attention", tone: "destructive", text: "Harmonious asked for changes. Update the details below and submit again." },
};
const ROLE: Record<string, string> = { trustee: "Trustee", beneficial_owner: "Owner", control_person: "Control person", authorized_signer: "Signer", manager: "Manager", member: "Member", owner: "Owner", grantor: "Grantor" };
const ID: Record<string, string> = { approved: "ID verified", review: "ID in review", pending: "ID check sent", not_started: "ID not checked", declined: "ID needs attention" };

type Form = Record<string, string>;

function Section({ n, title, desc, children }: { n: number; title: string; desc?: string; children: React.ReactNode }) {
  return (
    <section className="rounded-lg border border-border bg-card p-6">
      <h2 className="text-xl"><span className="mr-2 text-muted-foreground">{n}.</span>{title}</h2>
      {desc ? <p className="mt-1 text-base text-muted-foreground">{desc}</p> : null}
      <div className="mt-4 space-y-4">{children}</div>
    </section>
  );
}
function Field({ label, k, f, set, locked, type = "text", wide }: { label: string; k: string; f: Form; set: (k: string, v: string) => void; locked: boolean; type?: string; wide?: boolean }) {
  return (
    <div className={wide ? "sm:col-span-2" : undefined}>
      <Label htmlFor={`ev-${k}`} className="text-base">{label}</Label>
      <Input id={`ev-${k}`} className="mt-1 h-11 text-base" type={type} value={f[k] ?? ""} disabled={locked} onChange={(e) => set(k, e.target.value)} />
    </div>
  );
}

function EntityVerificationPage() {
  const { profileId } = Route.useParams();
  const qc = useQueryClient();
  const get = useServerFn(getEntityApplicationFn);
  const save = useServerFn(saveEntityApplicationFn);
  const submit = useServerFn(submitEntityApplicationFn);
  const upload = useServerFn(uploadEntityDocumentFn);
  const remove = useServerFn(removeEntityDocumentFn);
  const key = ["entity-application", profileId];
  const q = useQuery({ queryKey: key, queryFn: () => get({ data: { profileId } }) });
  const [f, setF] = useState<Form>({});
  const [busyFile, setBusyFile] = useState(false);
  const [confirming, setConfirming] = useState(false);

  useEffect(() => {
    const d = q.data; if (!d) return;
    setF({
      legal_name: d.profile.legalName, entity_type: d.formation.entityType, formation_jurisdiction: d.formation.jurisdiction,
      formation_date: d.formation.formationDate, trust_type: d.formation.trustType, trust_date: d.formation.trustDate,
      address_line1: d.profile.address1, address_line2: d.profile.address2, city: d.profile.city, region: d.profile.region,
      postal_code: d.profile.postal, country: d.profile.country, phone: d.profile.phone, ein: "",
    });
  }, [q.data]);
  const set = (k: string, v: string) => setF((p) => ({ ...p, [k]: v }));
  const refresh = () => qc.invalidateQueries({ queryKey: key });

  const saveM = useMutation({
    mutationFn: () => save({ data: { profileId, ...Object.fromEntries(Object.entries(f).filter(([, v]) => v.trim())) } }),
    onSuccess: () => { toast.success("Saved."); void refresh(); },
    onError: (e: Error) => toast.error(e.message),
  });
  const submitM = useMutation({
    mutationFn: async () => {
      await save({ data: { profileId, ...Object.fromEntries(Object.entries(f).filter(([, v]) => v.trim())) } });
      return submit({ data: { profileId } });
    },
    onSuccess: () => { toast.success("Submitted. Harmonious will review your application."); setConfirming(false); void refresh(); },
    onError: (e: Error) => { toast.error(e.message); void refresh(); },
  });

  if (q.isLoading) return <div className="p-8 text-base text-muted-foreground">Loading…</div>;
  if (q.error || !q.data) return <div className="p-8 text-base">This business or trust wasn't found, or you don't have access. <Link to="/profile" className="underline">Back to profiles</Link></div>;
  const d = q.data;
  const isTrust = d.profile.type === "trust";
  const locked = d.locked;
  const st = STATUS[d.status.kyb] ?? STATUS["not_started"]!;
  const left = d.checklist.filter((c) => !c.done);

  const onFile = async (file?: File) => {
    if (!file) return;
    setBusyFile(true);
    try { await upload({ data: { profileId, fileName: file.name, contentType: file.type, base64: await fileToBase64(file) } }); toast.success("Document added."); await refresh(); }
    catch (e) { toast.error((e as Error).message); } finally { setBusyFile(false); }
  };

  return (
    <div className="mx-auto max-w-3xl space-y-6 p-6 text-base">
      <div>
        <Link to="/profile/$profileId" params={{ profileId }} className="text-sm text-muted-foreground underline">Back to profile</Link>
        <h1 className="mt-2 text-3xl">{isTrust ? "Trust verification" : "Business verification"}</h1>
        <p className="mt-1 text-lg text-muted-foreground">{d.profile.label}</p>
      </div>

      <section className="rounded-lg border border-border bg-card p-6" aria-label="Status">
        <div className="flex flex-wrap items-center gap-3">
          <Badge variant={st.tone} className="text-sm">{st.label}</Badge>
          {d.status.submittedAt ? <span className="text-sm text-muted-foreground">Submitted {new Date(d.status.submittedAt).toLocaleDateString()}</span> : null}
          {d.status.verifiedAt ? <span className="text-sm text-muted-foreground">Verified {new Date(d.status.verifiedAt).toLocaleDateString()}</span> : null}
        </div>
        <p className="mt-3">{st.text}</p>
        {d.status.reviewNotes ? <p className="mt-2 rounded-md bg-muted p-3 text-sm">Note from Harmonious: {d.status.reviewNotes}</p> : null}
        <ul className="mt-4 grid gap-2 sm:grid-cols-2">
          {d.checklist.map((c) => (
            <li key={c.key} className="flex items-center gap-2">
              {c.done ? <CheckCircle2 className="h-5 w-5 shrink-0 text-primary" aria-hidden /> : <Circle className="h-5 w-5 shrink-0 text-muted-foreground" aria-hidden />}
              <span className={c.done ? "" : "font-medium"}>{c.label}</span>
            </li>
          ))}
        </ul>
      </section>

      <Section n={1} title={isTrust ? "About the trust" : "About the business"}>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={isTrust ? "Trust legal name" : "Legal name"} k="legal_name" f={f} set={set} locked={locked} wide />
          <Field label={isTrust ? "Type of trust (for example, revocable)" : "Entity type (for example, LLC)"} k={isTrust ? "trust_type" : "entity_type"} f={f} set={set} locked={locked} />
          <Field label="State or country of formation" k="formation_jurisdiction" f={f} set={set} locked={locked} />
          {isTrust
            ? <Field label="Date the trust was signed" k="trust_date" f={f} set={set} locked={locked} type="date" />
            : <Field label="Formation date" k="formation_date" f={f} set={set} locked={locked} type="date" />}
        </div>
      </Section>

      <Section n={2} title="Address" desc={isTrust ? "The trust's mailing address." : "The business's principal address."}>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Street address" k="address_line1" f={f} set={set} locked={locked} wide />
          <Field label="Apartment, suite (optional)" k="address_line2" f={f} set={set} locked={locked} wide />
          <Field label="City" k="city" f={f} set={set} locked={locked} />
          <Field label="State / region" k="region" f={f} set={set} locked={locked} />
          <Field label="Postal code" k="postal_code" f={f} set={set} locked={locked} />
          <Field label="Country" k="country" f={f} set={set} locked={locked} />
          <Field label="Phone (optional)" k="phone" f={f} set={set} locked={locked} />
        </div>
      </Section>

      <Section n={3} title="EIN">
        {!needsEin(d.profile.type, d.profile.taxIdType)
          ? <p>This trust uses its trustees' SSNs, so no EIN is needed here.</p>
          : d.profile.taxIdLast4
            ? <p>EIN on file ending <span className="font-medium">{d.profile.taxIdLast4}</span>. Message Harmonious to change it.</p>
            : <div className="max-w-xs"><Field label="EIN (9 digits)" k="ein" f={f} set={set} locked={locked} /></div>}
      </Section>

      <Section n={4} title="Documents" desc={isTrust ? "Upload the trust agreement or a certificate of trust." : "Upload the certificate of formation and the operating or partnership agreement."}>
        {d.documents.length ? (
          <ul className="space-y-2">
            {d.documents.map((doc) => (
              <li key={doc.path} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2">
                <span className="flex min-w-0 items-center gap-2"><FileText className="h-4 w-4 shrink-0" aria-hidden />
                  {doc.url ? <a href={doc.url} target="_blank" rel="noreferrer" className="truncate underline">{doc.name}</a> : <span className="truncate">{doc.name}</span>}</span>
                {doc.fromProfile ? <span className="text-sm text-muted-foreground">{doc.accepted ? "From your documents · accepted" : "From your documents"}</span> : !locked ? <Button size="sm" variant="ghost" onClick={async () => { try { await remove({ data: { profileId, path: doc.path } }); await refresh(); } catch (e) { toast.error((e as Error).message); } }}>Remove</Button> : null}
              </li>
            ))}
          </ul>
        ) : <p className="text-muted-foreground">No documents yet.</p>}
        {!locked ? (
          <div>
            <Label htmlFor="ev-file" className="text-base">Add a document</Label>
            <Input id="ev-file" className="mt-1" type="file" accept="application/pdf,image/png,image/jpeg" disabled={busyFile} onChange={(e) => void onFile(e.target.files?.[0])} />
            {busyFile ? <p className="mt-1 text-sm text-muted-foreground">Uploading…</p> : null}
          </div>
        ) : null}
      </Section>

      <Section n={5} title={isTrust ? "Trustees and people" : "Owners and people"} desc="Each person verifies their own identity from their own login.">
        {d.people.length ? (
          <ul className="space-y-2">
            {d.people.map((p) => (
              <li key={p.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 rounded-md border border-border p-3">
                <span className="min-w-0"><span className="font-medium">{p.name}</span>
                  <span className="block text-sm text-muted-foreground">{ROLE[p.role] ?? p.role}{p.signer ? " · Signer" : ""}{p.ownership ? ` · ${p.ownership}%` : ""}</span></span>
                <Badge variant={p.identity === "approved" ? "default" : "outline"}>{ID[p.identity] ?? p.identity}</Badge>
              </li>
            ))}
          </ul>
        ) : <p>No people listed yet. Add them on the <Link to="/profile/$profileId" params={{ profileId }} className="underline">profile page</Link>.</p>}
      </Section>

      {!locked ? (
        <div className="sticky bottom-0 space-y-3 rounded-lg border border-border bg-background p-4">
          {left.length ? <p className="text-sm text-muted-foreground">Still needed before submitting: {left.map((l) => l.label).join(", ")}.</p> : null}
          {confirming ? (
            <div className="space-y-3">
              <p>I confirm these details are true and complete. Once submitted, changes go through Harmonious.</p>
              <div className="flex flex-wrap gap-2">
                <Button size="lg" onClick={() => submitM.mutate()} disabled={submitM.isPending}>{submitM.isPending ? "Submitting…" : "Yes, submit for verification"}</Button>
                <Button size="lg" variant="outline" onClick={() => setConfirming(false)} disabled={submitM.isPending}>Go back</Button>
              </div>
            </div>
          ) : (
            <div className="flex flex-wrap gap-2">
              <Button size="lg" onClick={() => setConfirming(true)} disabled={left.length > 0 && left.some((l) => l.key !== "ein" && l.key !== "address" && l.key !== "legal_name" && l.key !== "jurisdiction" && l.key !== "date")}>Submit for verification</Button>
              <Button size="lg" variant="outline" onClick={() => saveM.mutate()} disabled={saveM.isPending}>{saveM.isPending ? "Saving…" : "Save and finish later"}</Button>
            </div>
          )}
        </div>
      ) : null}
    </div>
  );
}
