import { OpsRecordPage } from "@/components/ops-record";
import { FillForInvestorButton } from "@/components/fill-for-investor";
import { AccountIdentityQueue } from "@/components/account-identity-queue";
import { InvestorVerificationCard } from "@/components/investor-verification-card";
import { PersonalInvestmentLinkCard } from "@/components/personal-investment-link";
import { InvestorReviewPanel } from "@/components/fund-tabs/investors-tab";
import { InvestorHelpers, InvestorQuickEdit } from "@/components/investor-panel-extras";
import { InvestorPeopleAndContacts } from "@/components/investor-people-contacts";
import { InvestorPriorVerification } from "@/components/investor-prior-verification";
import { UploadForInvestor } from "@/components/upload-for-investor";
import { InvestorStepHistory } from "@/components/investor-step-history";
import { InvestorRecordDocuments } from "@/components/investor-document-review";
import { InvestorDocumentAi } from "@/components/investor-document-ai";
import { PersonSections } from "@/components/person-sections";
import { TrustPeopleCard } from "@/components/trust-people-card";
import { EntityRequirementsInline } from "@/components/entity-requirements-inline";
import { DistributionBankCard, InvestorTaxIdCard, RelatedPartiesEditor } from "@/components/investor-record-extras";
import { useEffect, useRef, useState } from "react";
import { ArrowLeft, Pencil } from "lucide-react";
import { Link, useNavigate, useRouterState } from "@tanstack/react-router";
import { openTargetFor } from "@/lib/readiness-open-target";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { approveToFundFn } from "@/lib/investor-onboarding.functions";
import { SubscriptionAgreementRecord } from "@/components/subscription-agreement-record";
import { ClassAgreementsCard } from "@/components/class-agreements-card";
import { investorRecordDetailFn, resolveSuggestionFn, updateInvestorRecordFn } from "@/lib/investor-record.functions";
import { CLAIM_STATE_LABELS, SOURCE_LABELS, entrySourceLabel, type EntrySource } from "@/lib/investor-record-model";
import { money, prettyStatus, statusTone } from "@/lib/status";
import { InvestorAvatar, InvestorFacts, InvestorSectionTabs } from "@/components/investor-ui";
import { formatSuggestionValue, humanizeKey, pendingApprovalRequestId } from "@/lib/locked-edit-format";
import { onboardingSigningLabel } from "@/lib/investment-lifecycle";
import { verificationLabel } from "@/lib/verification-status";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { AcceptCloseCard } from "@/components/accept-close-card";
import { ManualReceiptCard } from "@/components/manual-receipt-card";
import { ResolveExceptionsDialog } from "@/components/resolve-exceptions-dialog";
import { BsaProfilePanel } from "@/components/bsa-profile-panel";
import { InvestorSessionActivity } from "@/components/investor-session-activity";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
const CONTACT_KEYS: Record<string, true> = { firstName: true, middleName: true, lastName: true, preferredName: true, email: true, phone: true, citizenship: true, dob: true, address1: true, address2: true, city: true, region: true, postal: true, country: true };
import { Textarea } from "@/components/ui/textarea";
import { PowerOfAttorneyCard } from "@/components/power-of-attorney-card";

export const INVESTOR_RECORD_TABS = ["overview", "investment", "profile", "onboarding", "readiness", "documents", "activity", "history", "accreditation"] as const;
export type InvestorRecordTab = (typeof INVESTOR_RECORD_TABS)[number];
/** Four visible tabs; older links to merged tabs still land in the right place. */
const VISIBLE_TABS = ["overview", "details", "actions", "documents", "activity"] as const;
type VisibleTab = (typeof VISIBLE_TABS)[number] | "bsa" | "investor360";
const TAB_LABEL: Record<VisibleTab, string> = { overview: "Overview", details: "Details", actions: "Verification & actions", documents: "Documents", activity: "Activity", bsa: "BSA (staff only)", investor360: "Investor 360" };
function visibleTab(t?: InvestorRecordTab): VisibleTab {
  if (t === "investment" || t === "profile") return "details";
  if (t === "documents") return "documents";
  if (t === "activity" || t === "history") return "activity";
  return "overview";
}

export function InvestorRecordPage({ fundId, onboardingId, initial }: { fundId: string; onboardingId: string; initial?: InvestorRecordTab | undefined }) {
  // Staff open records on the Operations address; links stay there so the sign-in is kept.
  const onOps = useRouterState({ select: (st) => st.location.pathname.startsWith("/ops") });
  // Real tabs: the header stays on top and only the chosen tab's content shows below it.
  const [tab, setTab] = useState<VisibleTab>(visibleTab(initial));
  const [resolvingIssues, setResolvingIssues] = useState(false);
  useEffect(() => { if (initial) setTab(visibleTab(initial)); }, [initial]);
  const contactRef = useRef<HTMLDivElement>(null);
  const [editingContact, setEditingContact] = useState(false);
  const [contactFormKey, setContactFormKey] = useState(0);
  const correctDetails = () => {
    setTab("details");
    setEditingContact(true);
    setTimeout(() => {
      contactRef.current?.scrollIntoView({ behavior: "auto", block: "start" });
      document.getElementById("ir-firstName")?.focus({ preventScroll: true });
    }, 50);
  };
  const load = useServerFn(investorRecordDetailFn);
  const update = useServerFn(updateInvestorRecordFn);
  const resolve = useServerFn(resolveSuggestionFn);
  const approveInvestor = useServerFn(approveToFundFn);
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { data, isLoading, error } = useQuery({ queryKey: ["investor-record", onboardingId], queryFn: () => load({ data: { onboardingId } }) });
  // Typed values live in a ref, not state: a keystroke must never redraw this long page
  // (redraws let password managers rescan and move focus or the scroll position).
  const editRef = useRef<Record<string, string>>({});
  const edit = editRef.current;
  // Profile section shows its save button only once a profile field changes (one redraw, not per keystroke).
  const PROFILE_KEYS = ["legalName", "entity-jurisdiction", "jurisdiction", "entity-phone", "entity-address1", "entity-address2", "entity-city", "entity-region", "entity-postal", "entity-country", "custodianName"];
  const [profileDirty, setProfileDirty] = useState(false);
  const set = (k: string) => (e: { target: { value: string } }) => { editRef.current[k] = e.target.value; if (PROFILE_KEYS.includes(k)) setProfileDirty((d) => d || true); };
  const clearEdits = () => { for (const k of Object.keys(editRef.current)) delete editRef.current[k]; setProfileDirty(false); };
  const refresh = () => { qc.invalidateQueries({ queryKey: ["investor-record", onboardingId] }); qc.invalidateQueries({ queryKey: ["fund-investor-records", fundId] }); for (const queryKey of [["onboarding"], ["onboarding-profiles"], ["profile-detail"], ["investment-profiles"], ["investment-readiness"], ["investor-prefill", onboardingId], ["personal-investment-link", onboardingId], ["investor-quick-edit", onboardingId], ["fund-investor"], ["fund-investor-grid"]]) qc.invalidateQueries({ queryKey }); };

  if (isLoading) return <p className="text-sm text-muted-foreground">Loading investor…</p>;
  if (error || !data) return <p className="text-sm text-destructive">{(error as Error)?.message ?? "Investor not found."}</p>;
  const staff = data.viewer === "staff";
  const p = data.person; const inv = data.investment as any;
  const openItem = async (key: string, owner?: string | null) => {
    if (key === "manager_approval" || key === "approved_to_fund") {
      // The button approves right here; it used to only jump to the top of the page.
      if (!window.confirm(`Approve ${data.overview.name} for admission to this fund?`)) return;
      try {
        await approveInvestor({ data: { onboardingId } });
        toast.success("Investor approved.");
        refresh();
      } catch (e) { toast.error((e as Error).message); }
      return;
    }
    const t = openTargetFor(key, owner);
    if (t.kind === "review") { setTab("overview"); return; }
    if (t.kind === "tab") { setTab(t.tab); setTimeout(() => window.scrollTo({ top: 0, behavior: "smooth" }), 50); return; }
    if (t.kind === "fund") {
      if (onOps) navigate({ to: "/ops/fund/$fundId", params: { fundId }, search: { tab: t.area } });
      else if (t.area === "approvals") navigate({ to: "/manager/fund/$fundId/approvals", params: { fundId } });
      else navigate({ to: "/manager/fund-banking/$fundId", params: { fundId } });
      return;
    }
    if (t.kind === "ops_onboarding") {
      // Open issues and acceptance both resolve right here on this investor's page.
      if (staff && key === "exceptions") setResolvingIssues(true);
      else if (key === "acceptance") {
        setTab("overview");
        setTimeout(() => {
          const card = document.getElementById("accept-admit-card");
          if (!card) { toast.message("Funding & admission is still loading. Try again in a moment."); return; }
          card.scrollIntoView({ behavior: "smooth", block: "start" });
        }, 80);
      }
      else if (staff) navigate({ to: "/admin/investor-onboarding", search: { onboarding: onboardingId } });
      else toast.message("Harmonious handles this step. It's already on their list.");
      return;
    }
    if (t.action === "send_tax_form") setTab("overview");
  };
  const cents = (v?: string) => (v ? Math.round(Number(v.replace(/[$,\s]/g, "")) * 100) : undefined);

  const save = async (payload: any) => {
    try {
      const r = await update({ data: payload });
      toast.success(r.suggested ? `${r.changed} saved; ${r.suggested} sent to Harmonious for review.` : r.changed ? "Saved" : "No changes");
      if ((r as any).agreementRequestOut) toast.warning("A signing request with the earlier amount is already out. Send a new one from Documents so the investor signs the new amount.");
      if (r.invitationSent === true) toast.success("Their invitation was emailed to the new address.");
      else if (r.invitationSent === false) toast.warning("Their invitation could not be sent. Use Send invitation to try again.");
      clearEdits(); refresh();
      return true;
    } catch (e) {
      const requestId = pendingApprovalRequestId(e);
      toast.error(requestId ? "This information is locked. Your change is ready for review." : (e as Error).message, staff && requestId ? {
        action: {
          label: "Review & approve",
          onClick: () => void navigate({ to: "/ops/locked-edits", search: requestId ? { request: requestId } : {} }),
        },
      } : undefined);
      return false;
    }
  };
  const field = (k: string, label: string, cur: unknown, props: Record<string, unknown> = {}) => (
    <div className="space-y-1"><Label htmlFor={`ir-${k}`}>{label}</Label><Input id={`ir-${k}`} defaultValue={cur == null ? "" : String(cur)} onChange={set(k)} disabled={data.overview.removed} {...props} readOnly={k in CONTACT_KEYS && !editingContact} /></div>
  );

  return (
    <section className="mx-auto w-full max-w-7xl space-y-6 px-4 pb-12 pt-8 sm:px-6">
      <div className="space-y-4 rounded-xl border bg-card p-4 sm:p-6">
        <nav aria-label="Breadcrumb" className="-ml-2 flex min-w-0 flex-wrap items-center gap-0.5">{onOps ? <><Link to="/ops/fund/$fundId" params={{ fundId }} className="inline-flex min-w-0 items-center gap-1.5 rounded-md px-2 py-1 text-sm text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"><ArrowLeft className="h-4 w-4 shrink-0" /><span className="truncate">{data.fund?.name ?? "Fund"}</span></Link><span className="text-sm text-muted-foreground" aria-hidden>/</span><Link to="/ops/fund/$fundId" params={{ fundId }} search={{ tab: "investors" }} className="rounded-md px-2 py-1 text-sm text-muted-foreground transition-colors hover:bg-muted hover:text-foreground">Investors</Link></> : <><Link to="/manager/fund/$fundId" params={{ fundId }} className="inline-flex min-w-0 items-center gap-1.5 rounded-md px-2 py-1 text-sm text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"><ArrowLeft className="h-4 w-4 shrink-0" /><span className="truncate">{data.fund?.name ?? "Fund"}</span></Link><span className="text-sm text-muted-foreground" aria-hidden>/</span><Link to="/manager/fund/$fundId/investors" params={{ fundId }} className="rounded-md px-2 py-1 text-sm text-muted-foreground transition-colors hover:bg-muted hover:text-foreground">Investors</Link></>}</nav>
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex min-w-0 items-start gap-4">
            <InvestorAvatar name={data.overview.name} large />
            <div className="min-w-0">
              <h2 className="font-heading text-2xl font-semibold sm:text-3xl">{data.overview.name}</h2>
              <p className="mt-1 text-base text-muted-foreground">{data.profile?.legalName || data.profile?.label || "No investing profile yet"} · {onboardingSigningLabel(data.overview.stage, Boolean((data.overview as any).executedSnapshot ?? (data.overview as any).investorSigned)) ?? prettyStatus(data.overview.stage)} · Entered by {entrySourceLabel(data.overview.enteredBy)}{data.overview.investorConfirmedAt ? " · confirmed by investor" : ""}</p>
              <div className="mt-2 flex flex-wrap gap-2">
                {data.overview.removed ? <Badge variant="destructive">Removed from Fund</Badge> : null}
                {data.claimState === "prepared" ? <Badge variant="outline">{CLAIM_STATE_LABELS[data.claimState]}</Badge> : null}
                {data.pendingReviewCount ? <Badge variant="secondary">{data.pendingReviewCount} awaiting Harmonious review</Badge> : null}
              </div>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            {!data.overview.removed ? <FillForInvestorButton onboardingId={onboardingId} name={data.overview.name} /> : null}
            {!data.overview.removed ? <Button size="sm" variant="outline" onClick={correctDetails}><Pencil className="mr-2 h-4 w-4" />Correct investor details</Button> : null}
          </div>
        </div>
        <InvestorFacts facts={[
          { label: "Investment amount", value: inv.amountCents ? money(inv.amountCents) : "Not entered" },
          ...(inv.commitmentCents ? [{ label: "Commitment", value: money(inv.commitmentCents) }] : []),
          { label: "Money received", value: inv.fundedCents ? money(inv.fundedCents) : "None yet" },
          { label: "Investing as", value: data.profile?.typeLabel ?? "Not chosen yet" },
          { label: "Email", value: p?.email || "Not on file" },
          { label: "Sign-in", value: data.investorHasAccount ? "Has an account" : "No account yet" },
        ]} />
      </div>
      <InvestorSectionTabs sticky label="Investor sections" value={tab} onChange={setTab} tabs={([...VISIBLE_TABS, ...(staff ? ["investor360" as const, "bsa" as const] : [])] as VisibleTab[]).map((t) => ({ value: t, label: TAB_LABEL[t] }))} />

      {tab === "investor360" && staff ? <section aria-labelledby="ir-sec-360"><h3 id="ir-sec-360" className="scroll-mt-28 pt-2 text-lg font-semibold">Investor 360</h3>{data.overview.investorUserId ? <OpsRecordPage type="investor" id={data.overview.investorUserId} embedded /> : <p className="text-sm text-muted-foreground">No investor account linked yet.</p>}</section> : null}

      {tab === "overview" ? <>
      <h3 id="ir-sec-overview" className="scroll-mt-28 pt-2 text-lg font-semibold">Overview</h3>
      <div className="grid gap-4 md:grid-cols-2">
        {!data.overview.removed && <PersonalInvestmentLinkCard onboardingId={onboardingId} email={p?.email ?? undefined} noAccount={!data.investorHasAccount} />}
        <Card className="md:col-span-2"><CardHeader><CardTitle className="text-base">Status, review & actions</CardTitle></CardHeader><CardContent><InvestorReviewPanel fundId={fundId} id={onboardingId} embedded onOpenItem={openItem} initialAccreditationReview={initial === "accreditation"} /></CardContent></Card>
        {data.profile?.id ? <PowerOfAttorneyCard subject={{ kind: "investment_profile", id: data.profile.id }} /> : null}
        {staff && !data.overview.removed ? <ManualReceiptCard onboardingId={onboardingId} /> : null}
        {(staff || data.viewer === "manager") && !data.overview.removed ? <AcceptCloseCard onboardingId={onboardingId} /> : null}
        {staff && data.suggestions.length ? <Card className="md:col-span-2"><CardHeader><CardTitle className="text-base">Information conflicts & suggested updates</CardTitle></CardHeader><CardContent className="divide-y">
          {data.suggestions.map((s) => <div key={s.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
            <div><p className="font-medium">{humanizeKey(s.field)}</p><p className="text-muted-foreground">Harmonious record: {formatSuggestionValue(s.field, s.current)} · {SOURCE_LABELS[s.source as EntrySource] ?? entrySourceLabel(s.source)}: {formatSuggestionValue(s.field, s.proposed)}{s.status === "review_later" ? " · marked for later" : ""}</p></div>
            <div className="flex gap-1">{(["accept", "reject", "review_later"] as const).map((a) => <Button key={a} size="sm" variant={a === "accept" ? "default" : "outline"} onClick={async () => { try { await resolve({ data: { id: s.id, action: a } }); toast.success("Recorded"); refresh(); } catch (e) { toast.error((e as Error).message); } }}>{a === "review_later" ? "Review later" : prettyStatus(a)}</Button>)}</div>
          </div>)}</CardContent></Card> : null}
      </div>
      </> : null}

      {tab === "details" ? <>
      <h3 id="ir-sec-details" className="scroll-mt-28 pt-2 text-lg font-semibold">Details</h3>
      <Card><CardHeader><CardTitle className="text-base">Investment details</CardTitle></CardHeader><CardContent className="grid gap-3 sm:grid-cols-2">
        {field("amount", "Investment amount (USD)", inv.amountCents ? inv.amountCents / 100 : "")}
        {field("commitment", "Commitment amount (USD)", inv.commitmentCents ? inv.commitmentCents / 100 : "")}
        {staff ? field("accepted", "Accepted amount (USD)", inv.acceptedCents ? inv.acceptedCents / 100 : "") : null}
        {field("investmentDate", "Investment date", inv.investmentDate, { type: "date" })}
        {field("units", "Shares / units", inv.unitCount)}
        {field("referral", "Source / referral", inv.sourceReferral)}
        <div className="space-y-1 sm:col-span-2"><Label htmlFor="ir-mn">Notes visible to the Fund Manager</Label><Textarea id="ir-mn" defaultValue={inv.managerNotes ?? ""} onChange={set("managerNotes")} /></div>
        {staff ? <div className="space-y-1 sm:col-span-2"><Label htmlFor="ir-in">Internal Harmonious notes</Label><Textarea id="ir-in" defaultValue={inv.internalNotes ?? ""} onChange={set("internalNotes")} /></div> : null}
        {staff && (data as any).amountReasonRequired ? <div className="space-y-1 sm:col-span-2"><Label htmlFor="ir-amount-reason">Reason for an amount change</Label><Input id="ir-amount-reason" defaultValue="" onChange={set("amountReason")} placeholder="For example: Capital call 2 raised the commitment" /><p className="text-xs text-muted-foreground">Needed when you change an amount, because this investor has already signed or sent money. Amounts save right away and the change is kept with their Subscription Agreement.</p></div> : null}
        <Button className="sm:w-fit" disabled={data.overview.removed} onClick={() => save({ onboardingId, investment: {
          amountCents: cents(edit['amount']), commitmentCents: cents(edit['commitment']), acceptedCents: staff ? cents(edit['accepted']) : undefined,
          investmentDate: edit['investmentDate'], unitCount: edit['units'] ? Number(edit['units']) : undefined, sourceReferral: edit['referral'],
          managerNotes: edit['managerNotes'], internalNotes: staff ? edit['internalNotes'] : undefined,
        }, ...(staff && edit['amountReason']?.trim() ? { reason: edit['amountReason'].trim() } : {}) })}>{data.detailsEditMode === "suggest" ? "Submit investment changes" : "Save investment"}</Button>
      </CardContent></Card>

      <div className="flex flex-col gap-4">
        <Card ref={contactRef} className={`scroll-mt-4 ${data.profile && (data.profile.type === "entity" || data.profile.type === "trust") ? "order-last" : ""}`}><CardHeader><CardTitle className="text-base">{data.profile && (data.profile.type === "entity" || data.profile.type === "trust") ? "Account login (who signs in)" : "Investor details"}</CardTitle>
          {data.profile && (data.profile.type === "entity" || data.profile.type === "trust") ? <p className="text-sm text-muted-foreground">This person signs in to the portal. The {data.profile.typeLabel.toLowerCase()} above is the investor; its trustees and signers are listed in "{data.profile.typeLabel} &amp; people".</p> : null}
          {data.contactEditMode === "suggest" ? <p className="text-sm text-muted-foreground">Changes need review because signing or funding has started, or this contact is shared with another investment.</p>
            : data.claimState === "prepared" ? <p className="text-sm text-muted-foreground">Prepared record: entered by {entrySourceLabel(data.overview.enteredBy)}, not by the investor. Nobody has access to it until the investor signs in with this email, and they'll be asked to confirm it.</p> : null}
        </CardHeader><CardContent key={contactFormKey} className="grid gap-3 sm:grid-cols-2">
          {field("firstName", "Legal first name", p?.firstName)}{field("middleName", "Middle name", p?.middleName)}{field("lastName", "Last name", p?.lastName)}{field("preferredName", "Preferred name", p?.preferredName)}
          {field("email", "Email", p?.email)}{field("phone", "Phone", p?.phone)}{field("citizenship", "Citizenship", p?.citizenship)}
          {field("dob", staff ? "Date of birth" : "Date of birth (entered values are visible to Harmonious only)", staff ? (p as any)?.dateOfBirth : undefined, { type: "date" })}
          {field("address1", "Residential address", p?.addressLine1)}{field("address2", "Address line 2", p?.addressLine2)}{field("city", "City", p?.city)}{field("region", "State / region", p?.region)}{field("postal", "Postal code", p?.postalCode)}{field("country", "Country", p?.country)}
          <div className="flex flex-wrap gap-2 sm:col-span-2">{!editingContact ? (!data.overview.removed ? <Button variant="outline" onClick={() => setEditingContact(true)}><Pencil className="mr-2 h-4 w-4" />Edit</Button> : null) : <><Button disabled={data.overview.removed} onClick={async () => { if (await save({ onboardingId, person: {
            firstName: edit['firstName'], middleName: edit['middleName'], lastName: edit['lastName'], preferredName: edit['preferredName'], email: edit['email'], phone: edit['phone'],
            citizenship: edit['citizenship'], dateOfBirth: edit["dob"] || undefined, addressLine1: edit['address1'], addressLine2: edit['address2'], city: edit['city'], region: edit['region'], postalCode: edit['postal'], country: edit['country'],
          } })) setEditingContact(false); }}>{data.contactEditMode === "suggest" ? "Submit correction for review" : "Save investor details"}</Button>
          <Button variant="outline" onClick={() => { clearEdits(); setContactFormKey((k) => k + 1); setEditingContact(false); }}>Cancel</Button></>}</div>
        </CardContent></Card>
        {data.profile ? (() => {
          const isEntity = data.profile.type === "entity" || data.profile.type === "trust";
          const editableProfile = !data.overview.removed && (data as any).profileEditMode === "direct";
          return <>
            <Card><CardHeader><CardTitle className="text-base">{isEntity ? `Investor details · ${data.profile.typeLabel}` : `How they're investing · ${data.profile.typeLabel}`}</CardTitle>
              {isEntity ? <p className="text-sm text-muted-foreground">The {data.profile.typeLabel.toLowerCase()} is the investor. Fields marked <span className="text-destructive">*</span> are required.</p> : null}
            </CardHeader><CardContent className="grid gap-3 sm:grid-cols-2">
              {isEntity ? <EntityRequirementsInline onboardingId={onboardingId} legalName={data.profile.legalName} einOnFile={Boolean((data.profile as any).taxIdLast4)} trust={data.profile.type === "trust"} taxIdType={data.profile.taxIdType} related={data.related as any} editable={editableProfile} onChanged={refresh} entity={{ phone: Boolean((data.profile as any).phone), address: Boolean((data.profile as any).addressLine1 && (data.profile as any).city), jurisdiction: Boolean((data.profile.details as any)?.jurisdiction) }} /> : null}
              {field("legalName", isEntity ? "Legal name *" : "Legal investor name", data.profile.legalName)}
              {isEntity ? field("entity-jurisdiction", "State or country of formation", (data.profile.details as any).jurisdiction) : null}
              {isEntity ? <>
                {field("entity-phone", `${data.profile.typeLabel} phone`, (data.profile as any).phone, { type: "tel" })}
                {field("entity-address1", `${data.profile.typeLabel} address`, (data.profile as any).addressLine1)}{field("entity-address2", "Address line 2", (data.profile as any).addressLine2)}
                {field("entity-city", "City", (data.profile as any).city)}{field("entity-region", "State / region", (data.profile as any).region)}
                {field("entity-postal", "Postal code", (data.profile as any).postalCode)}{field("entity-country", "Country", (data.profile as any).country)}
              </> : null}
              {data.profile.type === "ira" ? field("custodianName", "Custodian", (data.profile.details as any).custodianName) : null}
              {profileDirty ? <Button className="sm:col-span-2 sm:w-fit" disabled={data.overview.removed} onClick={() => save({ onboardingId, profile: { legalName: edit['legalName'], phone: edit['entity-phone'], addressLine1: edit['entity-address1'], addressLine2: edit['entity-address2'], city: edit['entity-city'], region: edit['entity-region'], postalCode: edit['entity-postal'], country: edit['entity-country'],
                details: Object.fromEntries([["jurisdiction", edit['entity-jurisdiction'] ?? edit['jurisdiction']], ["custodianName", edit['custodianName']]].filter(([, v]) => v !== undefined)) } })}>Save {isEntity ? "entity details" : "profile"}</Button> : null}
              {!data.overview.removed ? <InvestorPeopleAndContacts embedded onboardingId={onboardingId} onSaved={refresh} /> : null}
            </CardContent></Card>
            <InvestorTaxIdCard onboardingId={onboardingId} last4={(data.profile as any).taxIdLast4} editable={editableProfile} onChanged={refresh} entity={isEntity} trust={data.profile.type === "trust"} taxIdType={data.profile.taxIdType} staff={staff} />
            <TrustPeopleCard onboardingId={onboardingId} canSendIdLink={staff} title={isEntity ? `${data.profile.typeLabel} & people` : "People on this investment"} />
            <Card><CardHeader><CardTitle className="text-base">{isEntity ? "Edit roles, owners and signers" : "Edit other people on this investment"}</CardTitle></CardHeader><CardContent className="grid gap-3 sm:grid-cols-2">
              <RelatedPartiesEditor onboardingId={onboardingId} related={data.related as any} editable={editableProfile} onChanged={refresh} entity={isEntity} />
              <p className="text-xs text-muted-foreground sm:col-span-2">ID images and verification evidence are never shown here.</p>
            </CardContent></Card>
          </>;
        })() : null}
        {!data.overview.removed ? <DistributionBankCard onboardingId={onboardingId} hasAccount={Boolean((data as any).investorHasAccount)} /> : null}
      </div>
      </> : null}

      {tab === "actions" ? <>
      <h3 id="ir-sec-actions" className="scroll-mt-28 pt-2 text-lg font-semibold">Verification &amp; actions</h3>
      <div className="space-y-4">
      {staff && data.overview.investorUserId ? <AccountIdentityQueue userId={data.overview.investorUserId} investorName={[p?.firstName, p?.middleName, p?.lastName].filter(Boolean).join(" ")} investorEmail={p?.email ?? undefined} /> : null}
      {staff && !data.overview.investorUserId ? <Card><CardHeader><CardTitle className="text-base">Identity & compliance screening</CardTitle></CardHeader><CardContent className="space-y-2 text-sm">
        <div className="flex flex-wrap gap-2">
          <Badge variant={statusTone((p as any)?.kycStatus ?? "not_started")}>Identity: {verificationLabel((p as any)?.kycStatus)}</Badge>
          <Badge variant={statusTone((p as any)?.amlStatus ?? "not_started")}>Screening: {verificationLabel((p as any)?.amlStatus)}</Badge>
        </div>
        {((p as any)?.screeningEvidence ?? []).length ? <div className="space-y-2">
          {((p as any).screeningEvidence as any[]).map((e) => <div key={e.id} className="space-y-1 rounded-md border p-3">
            <div className="flex flex-wrap items-center justify-between gap-2"><span className="font-medium">{e.mode === "prior" ? "Earlier verification loaded" : e.mode === "assisted" ? "Identity check run by a helper (ID photo, no selfie)" : e.mode === "document" ? "Compliance screening rerun" : "Identity check"}</span><Badge variant="outline">{e.superseded ? "Replaced by approved screening" : e.amlStatus ? `Screening: ${verificationLabel(e.amlStatus)}` : prettyStatus(e.status)}</Badge></div>
            <p className="text-xs text-muted-foreground">Recorded {new Date(e.createdAt).toLocaleDateString()}{e.checkedOn ? ` · originally checked ${e.checkedOn}` : ""}{e.documentType ? ` · ID ${e.documentType}` : ""}{e.idStatus ? ` · ID ${verificationLabel(e.idStatus)}` : ""}{e.fieldsLoaded ? ` · ${e.fieldsLoaded} details loaded` : ""}</p>
            {e.note ? <p className="text-xs">{e.note}</p> : null}
          </div>)}
          <p className="text-xs text-muted-foreground">No portal login yet. A full identity check with photo ID and selfie appears here after they accept their invite and verify.</p>
        </div> : <p className="text-muted-foreground">This investor has no portal login yet and no screening is recorded. Verification starts after they accept their invite and sign in.</p>}
      </CardContent></Card> : null}
        {staff && data.overview.investorUserId ? <InvestorVerificationCard investorUserId={data.overview.investorUserId} /> : null}
        <InvestorPriorVerification onboardingId={onboardingId} onSaved={refresh} />
        <InvestorQuickEdit onboardingId={onboardingId} onSaved={refresh} />
        <InvestorHelpers onboardingId={onboardingId} />
      </div>
      </> : null}

      {tab === "documents" ? <>
      <h3 id="ir-sec-documents" className="scroll-mt-28 pt-2 text-lg font-semibold">Documents</h3>
      <div className="space-y-4">{!data.overview.removed ? <UploadForInvestor onboardingId={onboardingId} identityStatus={(p as any)?.kycStatus} /> : null}{staff ? <InvestorDocumentAi onboardingId={onboardingId} fundId={fundId} /> : null}<ClassAgreementsCard onboardingId={onboardingId} audience="team" onChanged={refresh} /><SubscriptionAgreementRecord onboardingId={onboardingId} audience="team" onChanged={refresh} /><InvestorRecordDocuments offeringId={fundId} onboardingId={onboardingId} /><Card><CardContent className="pt-6 text-sm text-muted-foreground">Values read from imported documents show up as suggested updates for Harmonious to review; they never overwrite this record automatically.
        <div className="mt-2"><Link to={onOps ? "/ops/fund/$fundId" : "/manager/fund/$fundId/documents"} params={{ fundId }} className="text-primary hover:underline">Open Fund documents</Link></div></CardContent></Card></div>
      </> : null}

      {tab === "activity" ? <>
      <h3 id="ir-sec-activity" className="scroll-mt-28 pt-2 text-lg font-semibold">Activity</h3>
      <PersonSections onboardingId={onboardingId} variant="activity" staff={staff} />
      <InvestorStepHistory offeringId={fundId} onboardingId={onboardingId} />
      {staff ? <InvestorSessionActivity onboardingId={onboardingId} /> : null}
      <Card><CardContent className="pt-6">{data.activity.length ? <ul className="divide-y text-sm">{data.activity.map((a: any, i: number) => <li key={i} className="py-2"><p>{a.label}</p><p className="text-xs text-muted-foreground">{new Date(a.at).toLocaleString()} · {a.source}{a.field ? ` · ${a.field}: ${JSON.stringify(a.from)} → ${JSON.stringify(a.to)}` : ""}</p></li>)}</ul> : <p className="text-sm text-muted-foreground">No activity yet.</p>}</CardContent></Card>
      </> : null}
      {staff && tab === "bsa" ? <>
      <h3 id="ir-sec-bsa" className="scroll-mt-28 pt-2 text-lg font-semibold">BSA (staff only)</h3>
      <BsaProfilePanel onboardingId={onboardingId} />
      </> : null}
      {staff ? <ResolveExceptionsDialog onboardingId={onboardingId} open={resolvingIssues} onOpenChange={setResolvingIssues} onResolved={refresh} /> : null}
    </section>
  );
}
