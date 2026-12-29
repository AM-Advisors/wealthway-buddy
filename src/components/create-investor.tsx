import { FormationPlaceInput } from "@/components/formation-place-input";
import { isEntityProfile } from "@/lib/profile-kind";
import { useInvestorRecordRoute } from "@/lib/use-investor-record-route";
import { useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { createInvestorFn, searchInvestorsFn } from "@/lib/investor-record.functions";
import { ENTITY_TYPES, ENTITY_TYPE_LABELS, PROFILE_TYPES, PROFILE_TYPE_LABELS, PAPERWORK_CONTACT_RELATIONSHIPS, PAPERWORK_CONTACT_LABELS, validateQuickAdd, canSaveWithoutEmail, isEmail, type SafeMatch } from "@/lib/investor-record-model";
import { prettyStatus } from "@/lib/status";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { InvestorDocumentDrop, type FileReading } from "@/components/investor-document-drop";
import { uploadOnboardingDocForFn } from "@/lib/investor-extras.functions";
import { recordPriorDocFn, startPriorUploadFn } from "@/lib/prior-signed-documents.functions";
import { supabase } from "@/integrations/supabase/client";
import { SAVE_TARGETS, guessSaveTarget, namesMatch, saveTarget, type SaveTargetKey } from "@/lib/investor-document-save-model";
import { FIELD_LABELS, fillBlankFormFields, mergeInvestors, relatedRowsToAdd, type ExtractedInvestor } from "@/lib/investor-doc-extract-model";

const SECTIONS = ["Contact", "Investment Profile", "Entity / Ownership", "Investment", "Eligibility", "Documents", "Review"] as const;
type Related = { firstName: string; lastName: string; email: string; role: string; ownershipPercent: string };

/** Search first, then Quick Add or Full Details. Every write re-authorizes on the server. */
/** teamMember: a fund team member with "Manage investors" adds and invites only; the fund manager opens and edits records. */
export function CreateInvestor({ fundId, isStaff, onDone, teamMember = false }: { fundId: string; isStaff: boolean; onDone?: () => void; teamMember?: boolean }) {
  const recordTo = useInvestorRecordRoute();
  const search = useServerFn(searchInvestorsFn);
  const create = useServerFn(createInvestorFn);
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [f, setF] = useState<Record<string, string>>({ profileType: "individual" });
  const set = (k: string) => (v: string) => setF((s) => ({ ...s, [k]: v }));
  const [matches, setMatches] = useState<SafeMatch[] | null>(null);
  const [chosen, setChosen] = useState<{ personId: string; profileId: string | null } | null>(null);
  const [confirmedNew, setConfirmedNew] = useState(false);
  const [full, setFull] = useState(false);
  const [section, setSection] = useState<(typeof SECTIONS)[number]>("Contact");
  const [related, setRelated] = useState<Related[]>([]);
  const [busy, setBusy] = useState(false);
  const [contactOn, setContactOn] = useState(false);
  const [helperOn, setHelperOn] = useState(false);
  const [mismatchPrompt, setMismatchPrompt] = useState<string | null>(null);
  const [mismatchConfirmed, setMismatchConfirmed] = useState(false);
  // Set when saving was stopped by a possible existing match, so the "different person" choice is always offered.
  const [matchBlocked, setMatchBlocked] = useState(false);
  const [profileTouched, setProfileTouched] = useState(false);
  const [found, setFound] = useState<ExtractedInvestor[]>([]);
  const [filledNote, setFilledNote] = useState<string | null>(null);
  const applyFound = (inv: ExtractedInvestor) => {
    const r = fillBlankFormFields(f, inv, { profileTouched, isStaff });
    setF(r.form);
    const owners = relatedRowsToAdd(related, inv);
    if (owners.length) setRelated((l) => [...l.filter((x) => x.firstName || x.lastName), ...owners]);
    if (owners.length || r.filled.some((k) => !["firstName", "lastName", "email", "profileType", "entityName", "amount"].includes(k))) setFull(true);
    const labels = [...r.filled.map((k) => FIELD_LABELS[k]), ...(owners.length ? [`${owners.length} owner${owners.length === 1 ? "" : "s"} or signer${owners.length === 1 ? "" : "s"}`] : [])];
    setFilledNote(labels.length ? `Filled from the documents: ${labels.join(", ")}. Check every box before saving.` : "Nothing new to fill: the boxes already have values. Check them against the documents.");
  };
  const uploadDoc = useServerFn(uploadOnboardingDocForFn);
  const startPrior = useServerFn(startPriorUploadFn);
  const recordPrior = useServerFn(recordPriorDocFn);
  const [readFiles, setReadFiles] = useState<Array<{ file: File; kind: SaveTargetKey | ""; signedOn: string; names: string[] }>>([]);
  const onRead = (results: FileReading[]) => {
    setReadFiles(results.filter((r) => r.file && r.reading).map((r) => {
      const g = guessSaveTarget(r.reading!.documentKind);
      const signedOn = r.reading!.investors.map((i) => i.investmentDate).find((d) => d && d <= new Date().toISOString().slice(0, 10)) ?? "";
      return { file: r.file!, kind: g ?? "", signedOn, names: r.reading!.investors.map((i: any) => i.entityName || [i.firstName, i.lastName].filter(Boolean).join(" ")).filter(Boolean) };
    }));
    const all = mergeInvestors(results.flatMap((r) => r.reading?.investors ?? []));
    setFound(all);
    if (all.length === 1) applyFound(all[0]!);
    else if (!all.length) setFilledNote(results.some((r) => r.reading) ? "No investor details were found in those documents." : null);
    else setFilledNote(null);
  };

  const cents = (v?: string) => (v ? Math.round(Number(v.replace(/[$,\s]/g, "")) * 100) || null : null);
  const runSearch = async () => {
    if (!f['email'] && !f['lastName'] && !f['entityName']) return void toast.error("Enter an email, name, or entity name to search.");
    try {
      const r = await search({ data: { offeringId: fundId, email: f['email'] || null, name: `${f['firstName'] ?? ""} ${f['lastName'] ?? ""}`.trim() || null, entityName: f['entityName'] || null } });
      setMatches(r.matches); setChosen(null); setConfirmedNew(false);
    } catch (e) { toast.error((e as Error).message); }
  };

  const save = async (continueToRecord: boolean) => {
    const amountCents = cents(f['amount']);
    const anyEmail = (f['email'] ?? "").trim() || (contactOn ? (f['contactEmail'] ?? "").trim() : "");
    const withoutEmail = !chosen && !anyEmail && canSaveWithoutEmail(isStaff, f['profileType']);
    if (!chosen) {
      const errs = validateQuickAdd({ firstName: f['firstName'], lastName: f['lastName'], email: anyEmail, profileType: f['profileType'], amountCents })
        .filter((e) => !(withoutEmail && e === "Enter a valid email address."));
      if (errs.length) return void toast.error(errs[0]);
    }
    if (helperOn && (!(f['helperName'] ?? "").trim() || !isEmail(f['helperEmail'] ?? ""))) return void toast.error("Enter the helper's name and a valid email.");
    if (mismatchPrompt && !mismatchConfirmed) return void toast.error("Confirm who is investing before saving.");
    setBusy(true);
    try {
      const details: Record<string, string> = {};
      for (const k of ["entityType", "jurisdiction", "trustType", "custodianName", "custodianAccountRef"]) if (f[k]) details[k] = f[k]!;
      const r = await create({ data: {
        offeringId: fundId, personId: chosen?.personId ?? null, profileId: chosen?.profileId ?? null, confirmedNew,
        person: {
          firstName: f['firstName'], middleName: f['middleName'] || null, lastName: f['lastName'], preferredName: f['preferredName'] || null,
          email: f['email'], phone: f['phone'] || null, dateOfBirth: isStaff ? f['dob'] || null : null, citizenship: f['citizenship'] || null,
          addressLine1: f['address1'] || null, addressLine2: f['address2'] || null, city: f['city'] || null, region: f['region'] || null, postalCode: f['postal'] || null, country: f['country'] || null,
          mailingAddress: f['mailing'] ? { line1: f['mailing']! } : null,
        },
        profile: { type: f['profileType'] ?? "individual", subType: f['entityType'] || f['iraType'] || null, legalName: f['entityName'] || null, details },
        taxId: (f['taxId'] ?? "").replace(/\D/g, "") || null,
        investment: {
          amountCents, commitmentCents: cents(f['commitment']), acceptedCents: isStaff ? cents(f['accepted']) : null,
          investmentDate: f['investmentDate'] || null, unitCount: f['units'] ? Number(f['units']) : null,
          sourceReferral: f['referral'] || null, managerNotes: f['managerNotes'] || null, internalNotes: isStaff ? f['internalNotes'] || null : null,
        },
        related: related.filter((r) => r.firstName && r.lastName).map((r) => ({ ...r, email: r.email || null, ownershipPercent: r.ownershipPercent ? Number(r.ownershipPercent) : null })),
        contact: contactOn ? { firstName: f['contactFirstName'], lastName: f['contactLastName'], email: f['contactEmail'], relationship: f['contactRelationship'] } : null,
        confirmedProfileMismatch: mismatchConfirmed,
        withoutEmail,
        helper: helperOn ? { fullName: f['helperName']!.trim(), email: f['helperEmail']!.trim() } : null,
      } });
      const helperNote = r.helperInvited === true ? ` We emailed ${f['helperName']?.trim()} a link to fill in the details.` : r.helperInvited === false ? " The helper could not be added. Add them from the investor's record." : "";
      if (r.emailSent === false) toast.warning(`Investor added, but the invitation was not sent. Open their record to check and resend the invitation.${helperNote}`);
      else if (withoutEmail) toast.success(`Investor added. Their invitation goes out as soon as their email is added.${helperNote}`);
      else toast.success(`${r.emailSent ? "Investor added and invitation sent." : "Investor added: Incomplete, additional information required."}${helperNote}`);
      const toSave = readFiles.filter((x) => x.kind);
      const missingDate = toSave.find((x) => saveTarget(x.kind as SaveTargetKey)?.store === "prior" && !x.signedOn);
      if (missingDate) { toast.error(`Enter the date ${missingDate.file.name} was signed.`); setBusy(false); return; }
      if (toSave.length) {
        let ok = 0;
        for (const x of toSave) {
          try {
            const t = saveTarget(x.kind as SaveTargetKey);
            if (t?.store === "prior") {
              const up = await startPrior({ data: { fundId, onboardingId: r.onboardingId, fileName: x.file.name } });
              await supabase.storage.from("signed-documents").uploadToSignedUrl(up.path, up.token, x.file, { contentType: x.file.type || "application/pdf" });
              await recordPrior({ data: { fundId, onboardingId: r.onboardingId, path: up.path, fileName: x.file.name, kind: (t.key === "fund_operating_agreement" ? "operating_agreement" : t.key) as any, title: t.label, signedOn: x.signedOn, note: "Saved from Create New Investor" } });
            } else {
              const b64 = await new Promise<string>((res, rej) => { const fr = new FileReader(); fr.onload = () => res(String(fr.result).split(",")[1] ?? ""); fr.onerror = () => rej(new Error("read")); fr.readAsDataURL(x.file); });
              await uploadDoc({ data: { onboardingId: r.onboardingId, kind: x.kind as any, fileName: x.file.name, contentType: x.file.type || "application/pdf", base64: b64 } });
            }
            ok++;
          } catch { /* reported below */ }
        }
        if (ok < toSave.length) toast.warning(`${ok} of ${toSave.length} files were saved to the investor's documents. Add the rest from their record.`);
        else toast.success(`${ok} file${ok === 1 ? "" : "s"} saved to the investor's documents for review.`);
      }
      qc.invalidateQueries({ queryKey: ["fund-investor-records", fundId] });
      qc.invalidateQueries({ queryKey: ["fund-readiness", fundId] });
      onDone?.();
      if (continueToRecord) navigate({ to: recordTo, params: { fundId, onboardingId: r.onboardingId } });
    } catch (e) {
      const msg = (e as Error).message;
      if (msg.includes("Confirm who is investing")) { setMismatchPrompt(msg); setMismatchConfirmed(false); }
      else if (msg.includes("confirm you are creating a separate person")) { setMatchBlocked(true); toast.error(msg); void runSearch(); }
      else toast.error(msg);
    } finally { setBusy(false); }
  };

  const field = (k: string, label: string, props: Record<string, unknown> = {}) => (
    <div className="space-y-1"><Label htmlFor={`ci-${k}`}>{label}</Label><Input id={`ci-${k}`} value={f[k] ?? ""} onChange={(e) => set(k)(e.target.value)} {...props} /></div>
  );
  const type = f['profileType'] ?? "individual";

  return (
    <Card>
      <CardHeader><CardTitle className="text-base">Create New Investor</CardTitle>
        <p className="text-sm text-muted-foreground">We search existing Harmonious records first so nobody is entered twice. Only name and email are needed to start. Investor type defaults to Individual; the amount can be added later.</p></CardHeader>
      <CardContent className="space-y-5">
        <InvestorDocumentDrop fundId={fundId} multiple onRead={onRead} title="Fill in from documents"
          hint="Upload a W-9, W-8, ID, subscription agreement, or trust or company papers. We read them and fill in the blank boxes below for you to check. Tax ID numbers are never read; add them by hand. You can save the files to the new investor's record below." />
        {readFiles.length > 0 && (
          <div className="space-y-2 rounded-md border p-3 text-sm">
            <p className="font-medium">Save these files to the new investor's record</p>
            <p className="text-xs text-muted-foreground">Pick what each file is. They're saved when you save the investor, as copies to review. For signed agreements, enter the date they were signed.</p>
            {readFiles.map((x, k) => {
              const who = `${f['entityName'] ?? ""} ${f['firstName'] ?? ""} ${f['lastName'] ?? ""}`.trim();
              const differs = !!who && x.names.length > 0 && !x.names.some((n) => namesMatch(n, f['entityName'] || "") || namesMatch(n, `${f['firstName'] ?? ""} ${f['lastName'] ?? ""}`));
              const isPrior = x.kind ? saveTarget(x.kind)?.store === "prior" : false;
              return (
                <div key={k} className="flex flex-wrap items-center gap-2">
                  <span className="max-w-[16rem] truncate">{x.file.name}</span>
                  {differs && <Badge variant="destructive">Different name: {x.names.join(", ")}</Badge>}
                  <select aria-label={`What is ${x.file.name}`} className="h-8 rounded-md border bg-background px-2" value={x.kind} onChange={(e) => setReadFiles((l) => l.map((y, j) => (j === k ? { ...y, kind: e.target.value as SaveTargetKey | "" } : y)))}>
                    <option value="">Don't save</option>
                    {SAVE_TARGETS.map((t) => <option key={t.key} value={t.key}>{t.label}</option>)}
                  </select>
                  {isPrior && <Input type="date" aria-label={`Date ${x.file.name} was signed`} className="h-8 w-40" value={x.signedOn} max={new Date().toISOString().slice(0, 10)} onChange={(e) => setReadFiles((l) => l.map((y, j) => (j === k ? { ...y, signedOn: e.target.value } : y)))} />}
                </div>
              );
            })}
          </div>
        )}
        {found.length > 1 ? (
          <div className="space-y-2 rounded-md border p-3">
            <p className="text-sm font-medium">These documents name {found.length} investors. Choose who you're adding now.</p>
            <div className="flex flex-wrap gap-2">{found.map((inv, i) => (
              <Button key={i} type="button" size="sm" variant="outline" onClick={() => applyFound(inv)}>{inv.entityName ?? ([inv.firstName, inv.lastName].filter(Boolean).join(" ") || inv.email)}</Button>
            ))}</div>
            <p className="text-xs text-muted-foreground">To add them all at once, use Upload a list and read the documents there.</p>
          </div>
        ) : null}
        {filledNote ? <p className="rounded-md bg-muted p-2 text-sm">{filledNote}</p> : null}
        {!chosen?.profileId ? (
          <div className="flex flex-wrap gap-2" role="group" aria-label="Investor kind">
            <Button type="button" size="sm" variant={type === "entity" ? "outline" : "default"} onClick={() => { setProfileTouched(true); set("profileType")("individual"); }}>Individual</Button>
            <Button type="button" size="sm" variant={type === "entity" ? "default" : "outline"} onClick={() => { setProfileTouched(true); set("profileType")("entity"); }}>Business / organization</Button>
          </div>
        ) : null}
        {type === "entity" ? <p className="text-xs text-muted-foreground">For another fund, LLC, corporation, partnership or family office. Enter the contact person below; the invitation is addressed to the business, which completes business verification (entity documents, owners and signers, entity W-9).</p> : null}
        <div className="grid gap-3 sm:grid-cols-2">
          {field("firstName", type === "entity" ? "Contact first name" : "Legal first name")}{field("lastName", type === "entity" ? "Contact last name" : "Last name")}
          {field("email", type === "entity" ? "Contact email" : canSaveWithoutEmail(isStaff, type) ? "Email (leave blank if you don't have it yet)" : "Email", { type: "email" })}{isEntityProfile(type) ? field("entityName", type === "trust" ? "Trust name" : "Legal business / entity name") : null}
        </div>
        {type !== "entity" ? (
          <div className="space-y-3 rounded-md border p-3">
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={contactOn} onChange={(e) => setContactOn(e.target.checked)} />
              Someone else completes the paperwork and gets the invitation (spouse, assistant, advisor)
            </label>
            {contactOn ? (
              <div className="grid gap-3 sm:grid-cols-2">
                {field("contactFirstName", "Contact first name")}{field("contactLastName", "Contact last name")}
                {field("contactEmail", "Contact email", { type: "email" })}
                <div className="space-y-1"><Label>Relationship to the investor</Label>
                  <Select value={f['contactRelationship'] ?? ""} onValueChange={set("contactRelationship")}><SelectTrigger><SelectValue placeholder="Choose" /></SelectTrigger>
                    <SelectContent>{PAPERWORK_CONTACT_RELATIONSHIPS.map((r) => <SelectItem key={r} value={r}>{PAPERWORK_CONTACT_LABELS[r]}</SelectItem>)}</SelectContent></Select></div>
                <p className="text-xs text-muted-foreground sm:col-span-2">The invitation and reminder emails go to the contact. The investor's legal name stays on the agreements, and the investor still signs (or an authority document goes on file).</p>
              </div>
            ) : null}
          </div>
        ) : null}
        <Button variant="outline" size="sm" onClick={runSearch}>Search existing investors</Button>

        {!teamMember && canSaveWithoutEmail(isStaff, type) && !chosen ? (
          <div className="space-y-3 rounded-md border p-3">
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={helperOn} onChange={(e) => setHelperOn(e.target.checked)} />
              Someone is helping fill in their details (their assistant or team)
            </label>
            {helperOn ? (
              <div className="grid gap-3 sm:grid-cols-2">
                {field("helperName", "Helper's full name")}{field("helperEmail", "Helper's email", { type: "email" })}
                <p className="text-xs text-muted-foreground sm:col-span-2">We email the helper a link to fill in the investor's details, including the investor's own email. As soon as that email is saved, the investor gets their invitation. Until then, reminders go to the helper. The investor still verifies their identity and signs.</p>
              </div>
            ) : null}
          </div>
        ) : null}

        {matches || matchBlocked ? (
          <div className="space-y-2 rounded-md border p-3">
            {!matches?.length ? <p className="text-sm text-muted-foreground">{matchBlocked ? "This may be someone already on Harmonious. If you're sure it's a different person, tick the box below and save again." : "No existing investor matches. Continue to create a new record."}</p> : <p className="text-sm font-medium">Possible existing investors</p>}
            {(matches ?? []).map((m) => (
              <div key={m.personId} className="flex flex-wrap items-start justify-between gap-2 border-t pt-2 first:border-0 first:pt-0">
                <div><p className="text-sm font-medium">{m.displayName}</p><p className="text-xs text-muted-foreground">{m.maskedEmail} · matched on {m.strength}{m.alreadyInFund ? " · already in this Fund" : ""}</p>
                  <div className="mt-1 flex flex-wrap gap-1">{m.profiles.map((p) => <Badge key={p.id} variant="secondary">{p.label}</Badge>)}</div></div>
                <div className="flex flex-wrap gap-1">
                  {m.profiles.map((p) => <Button key={p.id} size="sm" variant={chosen?.profileId === p.id ? "default" : "outline"} onClick={() => setChosen({ personId: m.personId, profileId: p.id })}>Use {p.label.replace("Existing ", "")}</Button>)}
                  <Button size="sm" variant={chosen?.personId === m.personId && !chosen.profileId ? "default" : "outline"} onClick={() => setChosen({ personId: m.personId, profileId: null })}>Use person, new profile</Button>
                </div>
              </div>
            ))}
            {(matches?.length ?? 0) > 0 || matchBlocked ? (
              <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={confirmedNew} onChange={(e) => { setConfirmedNew(e.target.checked); if (e.target.checked) setChosen(null); }} />Create new: this is a different person</label>
            ) : null}
          </div>
        ) : null}

        {!chosen?.profileId ? (
          <div className="space-y-1"><Label>Investing as</Label>
            <Select value={type} onValueChange={(v) => { setProfileTouched(true); set("profileType")(v); }}><SelectTrigger aria-label="Investing as"><SelectValue /></SelectTrigger>
              <SelectContent>{PROFILE_TYPES.map((t) => <SelectItem key={t} value={t}>{PROFILE_TYPE_LABELS[t]}</SelectItem>)}</SelectContent></Select></div>
        ) : null}
        <div className="grid gap-3 sm:grid-cols-2">{field("amount", "Investment amount (USD)", { inputMode: "decimal" })}</div>

        <button type="button" className="text-sm font-medium text-primary underline-offset-4 hover:underline" onClick={() => setFull((v) => !v)}>{full ? "Hide full investor details" : "Enter Full Investor Details"}</button>

        {full ? (
          <div className="space-y-4 rounded-md border p-3">
            <div className="flex gap-1 overflow-x-auto pb-1">{SECTIONS.map((s) => <Button key={s} size="sm" variant={s === section ? "default" : "ghost"} onClick={() => setSection(s)} className="shrink-0">{s}</Button>)}</div>
            {section === "Contact" ? <div className="grid gap-3 sm:grid-cols-2">
              {field("middleName", "Middle name")}{field("preferredName", "Preferred name")}{field("phone", "Phone")}{field("citizenship", "Citizenship (country)")}
              {isStaff ? field("dob", "Date of birth (Harmonious only)", { type: "date" }) : null}
              {field("address1", "Residential address")}{field("address2", "Address line 2")}{field("city", "City")}{field("region", "State / region")}{field("postal", "Postal code")}{field("country", "Country")}
              {field("mailing", "Mailing address (if different)")}
            </div> : null}
            {section === "Investment Profile" ? <div className="grid gap-3 sm:grid-cols-2">
              {type === "entity" ? <div className="space-y-1"><Label>Entity type</Label><Select value={f['entityType'] ?? ""} onValueChange={set("entityType")}><SelectTrigger><SelectValue placeholder="Choose" /></SelectTrigger><SelectContent>{ENTITY_TYPES.filter((t) => t !== "other_entity").map((t) => <SelectItem key={t} value={t}>{ENTITY_TYPE_LABELS[t]}</SelectItem>)}</SelectContent></Select></div> : null}
              {type === "entity" ? <FormationPlaceInput id="ci-jurisdiction" label="State or country of formation" value={f['jurisdiction']} onChange={set("jurisdiction")} /> : type === "trust" ? field("jurisdiction", "Jurisdiction") : null}
              {type === "trust" ? field("trustType", "Trust type") : null}
              {type === "ira" ? <>{field("custodianName", "Custodian")}{field("custodianAccountRef", "Custodian account reference (last 4 only)", { maxLength: 4 })}</> : null}
              {type === "individual" || type === "joint" ? <p className="text-sm text-muted-foreground sm:col-span-2">Add joint owners under Entity / Ownership.</p> : null}
              {field("taxId", type === "entity" || type === "trust" ? "EIN / Tax ID (optional)" : "SSN / Tax ID (optional)", { inputMode: "numeric", autoComplete: "off", type: "password", placeholder: "9 digits" })}
              <p className="text-xs text-muted-foreground sm:col-span-2">Stored encrypted. Only the last 4 digits are ever shown.</p>
            </div> : null}
            {section === "Entity / Ownership" ? <div className="space-y-2">
              {related.map((r, i) => <div key={i} className="grid gap-2 sm:grid-cols-5">
                <Input aria-label="First name" placeholder="First name" value={r.firstName} onChange={(e) => setRelated((l) => l.map((x, j) => j === i ? { ...x, firstName: e.target.value } : x))} />
                <Input aria-label="Last name" placeholder="Last name" value={r.lastName} onChange={(e) => setRelated((l) => l.map((x, j) => j === i ? { ...x, lastName: e.target.value } : x))} />
                <Input aria-label="Email" placeholder="Email (optional)" value={r.email} onChange={(e) => setRelated((l) => l.map((x, j) => j === i ? { ...x, email: e.target.value } : x))} />
                <Select value={r.role} onValueChange={(v) => setRelated((l) => l.map((x, j) => j === i ? { ...x, role: v } : x))}><SelectTrigger aria-label="Role"><SelectValue /></SelectTrigger><SelectContent>{["beneficial_owner", "control_person", "authorized_signer", "joint_owner", "trustee"].map((x) => <SelectItem key={x} value={x}>{prettyStatus(x)}</SelectItem>)}</SelectContent></Select>
                <Input aria-label="Ownership %" placeholder="Ownership %" inputMode="decimal" value={r.ownershipPercent} onChange={(e) => setRelated((l) => l.map((x, j) => j === i ? { ...x, ownershipPercent: e.target.value } : x))} />
              </div>)}
              <Button size="sm" variant="outline" onClick={() => setRelated((l) => [...l, { firstName: "", lastName: "", email: "", role: type === "joint" ? "joint_owner" : "beneficial_owner", ownershipPercent: "" }])}>Add person</Button>
            </div> : null}
            {section === "Investment" ? <div className="grid gap-3 sm:grid-cols-2">
              {field("commitment", "Commitment amount (USD)", { inputMode: "decimal" })}{isStaff ? field("accepted", "Accepted amount (Harmonious only)", { inputMode: "decimal" }) : null}
              {field("investmentDate", "Investment date", { type: "date" })}{field("units", "Shares / units", { inputMode: "decimal" })}{field("referral", "Source / referral")}
              <div className="space-y-1 sm:col-span-2"><Label htmlFor="ci-mn">Notes visible to the Fund Manager</Label><Textarea id="ci-mn" value={f['managerNotes'] ?? ""} onChange={(e) => set("managerNotes")(e.target.value)} /></div>
              {isStaff ? <div className="space-y-1 sm:col-span-2"><Label htmlFor="ci-in">Internal Harmonious notes</Label><Textarea id="ci-in" value={f['internalNotes'] ?? ""} onChange={(e) => set("internalNotes")(e.target.value)} /></div> : null}
            </div> : null}
            {section === "Eligibility" ? <p className="text-sm text-muted-foreground">Accreditation and eligibility are completed by the investor and reviewed by Harmonious. Readiness will show what remains after you save.</p> : null}
            {section === "Documents" ? <p className="text-sm text-muted-foreground">Subscription documents are prepared from this record once the investor continues onboarding. Upload supporting files from the investor record after saving.</p> : null}
            {section === "Review" ? <ul className="space-y-1 text-sm">
              <li><span className="text-muted-foreground">Name:</span> {`${f['firstName'] ?? ""} ${f['lastName'] ?? ""}`.trim() || "-"}</li>
              <li><span className="text-muted-foreground">Email:</span> {f['email'] || "-"}</li>
              <li><span className="text-muted-foreground">Investing as:</span> {PROFILE_TYPE_LABELS[type as keyof typeof PROFILE_TYPE_LABELS]} {f['entityName'] ? `· ${f['entityName']}` : ""}</li>
              <li><span className="text-muted-foreground">Amount:</span> {f['amount'] ? `$${f['amount']}` : "-"}</li>
              <li><span className="text-muted-foreground">Related people:</span> {related.filter((r) => r.firstName).length}</li>
              <li className="text-xs text-muted-foreground">Recorded as entered by {isStaff ? "Harmonious" : "the Fund Manager"}. The investor will be asked to confirm it.</li>
            </ul> : null}
          </div>
        ) : null}

        {mismatchPrompt ? (
          <div className="space-y-2 rounded-md border bg-muted p-3">
            <p className="text-sm font-medium">{mismatchPrompt}</p>
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={mismatchConfirmed} onChange={(e) => setMismatchConfirmed(e.target.checked)} />
              The investor named above is correct · save with this profile
            </label>
          </div>
        ) : null}
        <div className="flex flex-wrap gap-2">
          {teamMember
            ? <Button onClick={() => save(false)} disabled={busy}>{busy ? "Saving…" : "Add & invite"}</Button>
            : <>
              <Button onClick={() => save(true)} disabled={busy}>{busy ? "Saving…" : isStaff ? "Save & Continue" : "Add & invite · Open record"}</Button>
              <Button variant="outline" onClick={() => save(false)} disabled={busy}>{isStaff ? "Save" : "Add & invite"}</Button>
            </>}
        </div>
      </CardContent>
    </Card>
  );
}
