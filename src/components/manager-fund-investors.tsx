import { InviteInvestorButton, InviteInvestorMenuItem } from "@/components/personal-investment-link";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { InvestorAmountsCell, InvestorAmountsFigures } from "@/components/investor-amounts";
import { AMOUNT_FILTERS, amountFilterValue, amountTotals, matchesAmountFilter, type AmountFilter } from "@/lib/investor-amounts";
import { TestInvestorBadge } from "@/components/test-investor-control";
import { InvestorSortControls, useInvestorSort } from "@/components/investor-sort-controls";
import { sortInvestorRows } from "@/lib/investor-list-sort";
import { fmtDate } from "@/components/fund-tabs/shared";
import { FillForInvestorButton } from "@/components/fill-for-investor";
import { InvestorPerspectiveButton } from "@/components/investor-perspective";
import { useApplicationRoute, useInvestorRecordRoute } from "@/lib/use-investor-record-route";
import { useMemo, useState, type ReactNode } from "react";
import { InvestorRecordsSync } from "@/components/investor-records-sync";
import { funnelStageOf, managerBucketOf, FUNNEL_LABELS, MANAGER_BUCKET_LABELS } from "@/lib/dashboard-metrics";
import { Link, useRouterState } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Download, Link as LinkIcon, Plus, X } from "lucide-react";
import { ADD_ENTITY_INVESTOR_GUIDE_DOWNLOAD, ADD_INVESTOR_GUIDE_DOWNLOAD } from "@/lib/add-investor-guide-content";
import { InvestorActionsMenu } from "@/components/investor-actions-menu";
import { FundInvestorChanges, MembershipTransferDialog, SignatureUpdateDialog } from "@/components/investor-changes";
import { linkedInvestorRecords } from "@/lib/linked-investor-navigation";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { ChevronDown } from "lucide-react";
import { AddExistingInvestor } from "@/components/add-existing-investor";
import { BulkAddInvestors } from "@/components/bulk-add-investors";
import { bulkSendKycLinksFn } from "@/lib/investor-bulk.functions";
import { whatsLeft } from "@/lib/whats-left-model";
import { InviteUnfinished } from "@/components/invite-unfinished";
import { BulkInvestorRecords } from "@/components/bulk-investor-records";
import { CreateInvestor } from "@/components/create-investor";
import { FundOnboardingSettings } from "@/components/fund-onboarding-settings";
import { ManagerAddInvestor } from "@/components/manager-add-investor";
import { FundDriveIntakeButton } from "@/components/fund-drive-intake";
import { PrepareInvestor } from "@/components/prepare-investor";
import { copyText, FundOnboardingLinkCard } from "@/components/fund-onboarding-link";
import { FundVerificationLinkCard } from "@/components/fund-verification-link-card";
import { getFundInvestorActions, removeFundAccess, removeLegacyApplicationFromFund } from "@/lib/invitations.functions";
import { fundReadinessFn, managerOnboardingBoardFn } from "@/lib/investor-onboarding.functions";
import { ResendInviteButton, ResendInviteMenuItem } from "@/components/invite-resend";
import { fundInvestorRecordsFn, removeFromFundFn } from "@/lib/investor-record.functions";
import { getFundLinkFn } from "@/lib/fund-onboarding-link.functions";
import { getManagerFundHome } from "@/lib/manager-fund.functions";
import { managerRowFromApplication } from "@/lib/prepared-investor-workflow";
import {
  CLAIM_STATE_LABELS, ROSTER_READINESS_LABELS, fundInvestorsSummary, rosterReadiness, rosterOwner, rosterFilterMatches, rosterProgress, rosterNextLabel, type RosterFilter,
  type ClaimState, type RecordStatus, type RosterReadiness,
} from "@/lib/investor-record-model";
import { money, prettyStatus } from "@/lib/status";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { InvestorNameCell, InvestorStepProgress } from "@/components/investor-ui";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";

type Panel = "existing" | "create" | "invite" | "records" | "prep" | "bulkInvite" | null;
const PANEL_FROM_SEARCH: Record<string, Panel> = { existing: "existing", create: "create", records: "records", invite: "invite", prep: "prep", bulk: "bulkInvite" };

const recordTone: Record<RecordStatus, "default" | "secondary" | "outline" | "destructive"> = {
  complete: "default", missing_information: "outline", investor_confirmation_needed: "secondary", conflict_detected: "secondary", needs_harmonious_review: "secondary",
};
const readinessTone: Record<RosterReadiness, "default" | "secondary" | "outline" | "destructive"> = {
  ready: "default", needs_attention: "destructive", in_progress: "outline", closed: "secondary", unknown: "outline",
};
const claimTone: Record<ClaimState, "outline" | "secondary"> = { prepared: "outline", claimed: "secondary", investor_started: "secondary" };

/** One Fund Investors roster: canonical Person → Profile → Investment rows, plus clearly separate pending invitations. */
export function ManagerFundInvestors({ fundId, moreSections }: { fundId: string; moreSections?: ReactNode }) {
  const { sort, direction } = useInvestorSort();
  const recordTo = useInvestorRecordRoute();
  const applicationTo = useApplicationRoute();
  const [chooser, setChooser] = useState(false);
  const [filter, setFilter] = useState<RosterFilter>("all");
  const [leftKey, setLeftKey] = useState<string | null>(null);
  const [remindBusy, setRemindBusy] = useState(false);
  const bulkKyc = useServerFn(bulkSendKycLinksFn);
  const [showTests, setShowTests] = useState(false);
  const [amountFilter, setAmountFilter] = useState<AmountFilter>("all");
  const [moreOpen, setMoreOpen] = useState(false);
  const [change, setChange] = useState<{ kind: "transfer" | "signature"; onboardingId: string; name: string } | null>(null);
  const qc = useQueryClient();
  const loadRecords = useServerFn(fundInvestorRecordsFn);
  const loadReadiness = useServerFn(fundReadinessFn);
  const loadBoard = useServerFn(managerOnboardingBoardFn);
  const loadActions = useServerFn(getFundInvestorActions);
  const loadHome = useServerFn(getManagerFundHome);
  const loadLink = useServerFn(getFundLinkFn);
  const remove = useServerFn(removeFromFundFn);
  const revoke = useServerFn(removeFundAccess);
  const removeLegacy = useServerFn(removeLegacyApplicationFromFund);

  const records = useQuery({ queryKey: ["fund-investor-records", fundId], queryFn: () => loadRecords({ data: { offeringId: fundId } }) });
  const readiness = useQuery({ queryKey: ["fund-readiness", fundId], queryFn: () => loadReadiness({ data: { offeringId: fundId } }), retry: false });
  // Read-only viewers (fund team or company members) get the roster only; manager-only lists are not requested.
  const manageable = records.isSuccess && !records.data.readOnly;
  const board = useQuery({ queryKey: ["fund-investor-progress", fundId], queryFn: () => loadBoard({ data: { offeringId: fundId } }), enabled: manageable });
  const actions = useQuery({ queryKey: ["fund-investor-actions", fundId], queryFn: () => loadActions({ data: { fundId } }), enabled: manageable });
  const home = useQuery({ queryKey: ["manager-fund-home", fundId], queryFn: () => loadHome({ data: { offeringId: fundId } }), enabled: manageable });

  const initial = useRouterState({ select: (st) => (st.location.search as any)?.add as string | undefined });
  const [panel, setPanel] = useState<Panel>(initial ? PANEL_FROM_SEARCH[initial] ?? null : null);
  const toggle = (p: Panel) => setPanel(panel === p ? null : p);
  const [search, setSearch] = useState("");
  const drill = useRouterState({ select: (st) => ({ stage: (st.location.search as any)?.stage as string | undefined, bucket: (st.location.search as any)?.bucket as string | undefined }) });
  const isStaff = Boolean(records.data?.isStaff ?? actions.data?.isStaff);
  const readOnly = Boolean(records.data?.readOnly);
  // A fund team member with "Manage investors" adds and invites investors and copies the fund link;
  // opening, editing and removing records stay with the fund manager (server-checked).
  const canAdd = !readOnly || Boolean(records.data?.canAddInvestors);
  const teamMember = readOnly && canAdd;
  const TEAM_PANELS: Panel[] = ["create", "bulkInvite"];

  const refresh = () => ["fund-investor-records", "fund-readiness", "fund-investor-progress", "fund-investor-actions", "manager-fund-home"].forEach((k) => qc.invalidateQueries({ queryKey: [k, fundId] }));
  const run = async (fn: () => Promise<unknown>, ok: string) => { try { await fn(); toast.success(ok); refresh(); } catch (e) { toast.error((e as Error).message); } };
  const [copying, setCopying] = useState(false);
  const copyLink = async () => {
    if (copying) return;
    setCopying(true);
    try { const d = await loadLink({ data: { offeringId: fundId } }); if (d.url) await copyText(d.url, "Onboarding link copied"); else toast.message("No active onboarding link yet. Open More for this fund below the list to set one up."); }
    catch (e) { toast.error((e as Error).message); }
    finally { setCopying(false); }
  };

  const readinessRows = ((readiness.data as any)?.rows ?? []) as any[];
  const readinessById = useMemo(() => new Map(readinessRows.map((r) => [r.onboardingId, r])), [readinessRows]);
  const left = useMemo(() => whatsLeft(readinessRows), [readinessRows]);
  const leftGroup = left.find((g) => g.key === leftKey) ?? null;
  const sendIdentityLinks = async (ids: string[]) => {
    if (!window.confirm(`Email an identity check link to ${ids.length} investor${ids.length === 1 ? "" : "s"} who still need one?`)) return;
    setRemindBusy(true);
    try {
      const results = await bulkKyc({ data: { fundId, onboardingIds: ids } });
      const sent = results.filter((r) => r.outcome === "sent").length;
      const skipped = results.length - sent;
      toast.success(`${sent} identity check link${sent === 1 ? "" : "s"} sent.${skipped ? ` ${skipped} skipped (no email on file, or already verified).` : ""}`);
    } catch (e) { toast.error((e as Error).message); } finally { setRemindBusy(false); }
  };
  const items = records.data?.items ?? [];
  const activeItems = items.filter((r) => !r.isTestInvestor);
  const testItems = items.filter((r) => r.isTestInvestor);
  const linkedRecords = linkedInvestorRecords(fundId, items);
  const totals = amountTotals(activeItems.flatMap((r) => r.amounts ? [r.amounts] : []));
  const differCount = activeItems.filter((r) => r.amounts?.differs).length;
  // Invitations: onboarding invites not yet opened + fund-access invitees who haven't started. Never shown as investments.
  // Display-only de-duplication: the same person can appear as an investment, an earlier application and an invitation.
  // Investments are the canonical roster; other rows show only when they don't match an investment already listed.
  const norm = (v: unknown) => String(v ?? "").trim().toLowerCase().replace(/\s+/g, " ");
  // Same email = same investor on this list (one row per person); names alone are kept too since this is display-only.
  const itemNames = new Set(items.map((i) => norm(i.name)).filter(Boolean));
  const itemEmails = new Set(items.map((i) => norm(i.email)).filter(Boolean));
  const known = (name: unknown, email: unknown, names: Set<string>, emails: Set<string>) => (norm(email) && emails.has(norm(email))) || (norm(name) && (names.has(norm(name)) || emails.has(norm(name))));
  const legacy = ((home.data?.applications ?? []) as any[]).filter((a) => !linkedRecords.has(a.applicationId) && !known(a.name, a.email, itemNames, itemEmails));
  const knownNames = new Set([...itemNames, ...legacy.map((a) => norm(a.name)).filter(Boolean)]);
  const knownEmails = new Set([...itemEmails, ...legacy.map((a) => norm(a.email)).filter(Boolean)]);
  const pendingOnboard = (((board.data as any)?.items ?? []) as any[]).filter((i) => String(i.id).startsWith("invite:")).filter((i) => !known(i.investorName, i.email ?? i.investorEmail, knownNames, knownEmails));
  const pendingAccess = (actions.data?.pending ?? []).filter((p: any) => !known(p.name, p.email, knownNames, knownEmails));
  const countsLoading = readiness.isLoading || (manageable && (board.isLoading || actions.isLoading || home.isLoading));
  const summary = fundInvestorsSummary(activeItems.map((i) => i.onboardingId), readinessRows, pendingOnboard.length + pendingAccess.length);

  const term = search.trim().toLowerCase();
  const drillMatch = (onboardingId: string) => {
    if (!drill.stage && !drill.bucket) return true;
    const rr = readinessById.get(onboardingId);
    if (!rr) return false;
    const fact = { onboardingId, offeringId: fundId, fundingStatus: null, intendedCents: null, readiness: rr.readiness };
    return (!drill.stage || funnelStageOf(fact) === drill.stage) && (!drill.bucket || managerBucketOf(fact) === drill.bucket);
  };
  const shown = sortInvestorRows((showTests ? testItems : activeItems).filter((r) => drillMatch(r.onboardingId)).filter((r) => showTests || !leftGroup || leftGroup.onboardingIds.includes(r.onboardingId)).filter((r) => showTests || rosterFilterMatches(filter, readinessById.get(r.onboardingId))).filter((r) => amountFilter === "all" || (r.amounts ? matchesAmountFilter(r.amounts, amountFilter) : false)).filter((r) => !term || r.name.toLowerCase().includes(term) || (r.profileLabel ?? "").toLowerCase().includes(term) || (r.entityName ?? "").toLowerCase().includes(term) || (r.contacts ?? []).some((c) => c.name.toLowerCase().includes(term))), sort, direction, (r) => ({ id: r.onboardingId, name: r.entityName ?? r.name, date: r.investmentDate, amount: r.amountCents, signed: r.amounts?.signedCents ?? null, received: r.amounts?.receivedCents ?? null, remaining: r.amounts?.remainingCents ?? null, progress: rosterProgress(readinessById.get(r.onboardingId)) }));
  const shownLegacy = sortInvestorRows(showTests ? [] : legacy.filter(() => !drill.stage && !drill.bucket && filter === "all" && amountFilter === "all").filter((a) => !term || String(a.name ?? "").toLowerCase().includes(term)), sort, direction, (r: any) => ({ id: String(r.applicationId), name: managerRowFromApplication(r).investor, date: r.investmentDate ?? null, amount: r.commitmentCents ?? null }));

  if (records.isLoading) return <p className="text-sm text-muted-foreground">Loading investors…</p>;
  if (records.error) return <p className="text-sm text-destructive">{(records.error as Error).message}</p>;

  const rowMenu = (r: (typeof items)[number]) => (
    <InvestorActionsMenu
      name={r.name}
      open={<Link to={recordTo} params={{ fundId, onboardingId: r.onboardingId }}>Open investor</Link>}
      details={<Link to={recordTo} params={{ fundId, onboardingId: r.onboardingId }} search={{ tab: "profile" }}>{r.hasAccount && !isStaff ? "Suggest detail changes" : "Edit investor details"}</Link>}
      investment={<Link to={recordTo} params={{ fundId, onboardingId: r.onboardingId }} search={{ tab: "investment" }}>Edit investment</Link>}
      readiness={<Link to={recordTo} params={{ fundId, onboardingId: r.onboardingId }} search={{ tab: "readiness" }}>View readiness</Link>}
      changes={<>
        <DropdownMenuItem onClick={() => setChange({ kind: "transfer", onboardingId: r.onboardingId, name: r.entityName ?? r.name })}>Transfer membership</DropdownMenuItem>
        <DropdownMenuItem onClick={() => setChange({ kind: "signature", onboardingId: r.onboardingId, name: r.entityName ?? r.name })}>Request updated signature</DropdownMenuItem>
      </>}
      invitation={<InviteInvestorMenuItem onboardingId={r.onboardingId} />}
      removal={<DropdownMenuItem className="text-destructive" onClick={() => { if (window.confirm(`Remove ${r.name} from this Fund? Their person record, other Funds and history are kept.`)) run(() => remove({ data: { onboardingId: r.onboardingId } }), "Removed from Fund"); }}>Remove from Fund</DropdownMenuItem>}
    />
  );
  const legacyMenu = (applicationId: string, name: string) => {
    const a = actions.data?.rows[applicationId];
    return (
      <InvestorActionsMenu
        name={name}
        open={<Link to={applicationTo} params={{ applicationId }}>Open investor</Link>}
        invitation={a?.invitationId ? <ResendInviteMenuItem target={{ kind: "fund", id: a.invitationId }} label="Resend invitation" /> : undefined}
        removal={<DropdownMenuItem className="text-destructive" onClick={() => { if (window.confirm(`Remove ${name} from this Fund? Their account and past records are kept.`)) run(() => removeLegacy({ data: { applicationId, offeringId: fundId } }), "Removed from Fund"); }}>Remove from Fund</DropdownMenuItem>}
      />
    );
  };
  const readinessCell = (id: string) => {
    const rr = readinessById.get(id); const st = rosterReadiness(rr);
    return { st, label: ROSTER_READINESS_LABELS[st], next: rosterNextLabel(rr), owner: rosterOwner(rr) };
  };

  /** One plain status per row: problems with the record win, otherwise investment readiness. */
  const oneStatus = (r: (typeof items)[number]) => {
    const rc = readinessCell(r.onboardingId);
    if ((isStaff && r.recordStatus === "conflict_detected") || r.recordStatus === "needs_harmonious_review") return { label: r.recordStatusLabel, tone: recordTone[r.recordStatus], rc };
    if (r.recordStatus === "missing_information" && rc.st !== "closed") return { label: "Details missing", tone: "outline" as const, rc };
    return { label: rc.label, tone: readinessTone[rc.st], rc };
  };
  const STAGE_TONE: Record<string, string> = { complete: "border-primary bg-primary/10 text-primary", not_applicable: "border-muted text-muted-foreground line-through" };
  const stageChips = (id: string) => {
    const st = (readinessById.get(id) as any)?.readiness?.stages as { stage: string; title: string; status: string }[] | undefined;
    if (!st?.length) return null;
    return <div className="mt-1 flex flex-wrap gap-1">{st.map((g) => <span key={g.stage} title={g.status === "complete" ? "Done" : g.status.replace(/_/g, " ")} className={`rounded border px-1.5 py-0.5 text-[11px] ${STAGE_TONE[g.status] ?? "border-destructive/40 text-destructive"}`}>{g.status === "complete" ? "✓ " : ""}{g.title}</span>)}</div>;
  };
  const progressBar = (id: string) => { const p = rosterProgress(readinessById.get(id)); return p ? <InvestorStepProgress done={p.done} total={p.total} /> : null; };
  const nextLine = (rc: ReturnType<typeof readinessCell>) => rc.owner && rc.owner !== "-" && rc.next !== "No action needed" ? `${rc.owner}: ${rc.next}` : rc.next;
  const pendingCount = pendingOnboard.length + pendingAccess.length;
  const showInvites = !showTests && !drill.stage && !drill.bucket && (filter === "all" || filter === "investor");
  const shownInvites = showInvites ? pendingCount : 0;
  const addOptions: { p: Panel; title: string; body: string; staff?: boolean }[] = [
    { p: "create", title: "Add one investor", body: "Enter their name and email, or upload their documents to fill it in. We check for an existing record and email them a personal invitation." },
    { p: "records", title: "Upload a list or documents", body: "Add many investors from a spreadsheet or a stack of documents read for you. You see a preview before anything is saved." },
    { p: "bulkInvite", title: "Invite several by email", body: "Paste email addresses to send fund invitations." },
    { p: "prep", title: "Prepare a draft", body: "Fill in an investor's details for review before they are invited." },
    { p: "existing", title: "Add an existing investor", body: "Link someone already on Harmonious to this fund.", staff: true },
  ];
  const panelTitle = addOptions.find((o) => o.p === panel)?.title ?? (panel === "invite" ? "Invite investor" : "");

  return (
    <section className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div><h2 className="text-xl">{showTests ? "Test investors" : "Investors"}</h2><p className="mt-1 text-sm text-muted-foreground">{showTests ? "Test investments stay separate from active totals. Open a record or use Test walkthrough to review the investor steps." : teamMember ? "Active investors in this fund. You can add and invite investors; the fund manager changes their details." : readOnly ? "Active investors in this fund. You can view this list; the fund manager adds and changes investors." : "Active investors in this fund. Click a name to see everything about that investor."}</p></div>
        {canAdd && <div className="flex w-full flex-wrap gap-2 sm:w-auto">
          <Button className="flex-1 sm:flex-none" onClick={() => setChooser(true)}><Plus className="mr-1 h-4 w-4" />Add investor</Button>
          <Button variant="outline" data-view-safe onClick={copyLink} disabled={copying}><LinkIcon className="mr-1 h-4 w-4" />Copy link</Button>
          {isStaff && <FundDriveIntakeButton fundId={fundId} onApplied={() => { void qc.invalidateQueries(); }} />}
        </div>}
      </div>

      <Dialog open={chooser} onOpenChange={setChooser}>
        <DialogContent className="max-w-lg">
          <DialogHeader><DialogTitle>Add investors</DialogTitle><DialogDescription>Choose how you'd like to add them.</DialogDescription></DialogHeader>
          <div className="grid gap-2">
            {addOptions.filter((o) => (!o.staff || isStaff) && (!teamMember || TEAM_PANELS.includes(o.p))).map((o) => (
              <button key={o.title} type="button" onClick={() => { setPanel(o.p); setChooser(false); }} className="rounded-lg border p-3 text-left transition-colors hover:bg-muted">
                <p className="font-medium">{o.title}</p><p className="text-sm text-muted-foreground">{o.body}</p>
              </button>))}
            <button type="button" onClick={() => { setChooser(false); void copyLink(); }} className="rounded-lg border p-3 text-left transition-colors hover:bg-muted">
              <p className="font-medium">Share the fund link</p><p className="text-sm text-muted-foreground">Copy the onboarding link so investors can sign up themselves.</p>
            </button>
          </div>
          <a href={ADD_INVESTOR_GUIDE_DOWNLOAD.href} download={ADD_INVESTOR_GUIDE_DOWNLOAD.filename} className="inline-flex items-center gap-1 text-sm font-medium text-primary underline-offset-4 hover:underline"><Download className="h-4 w-4" />Step-by-step guide (PDF)</a>
          <a href={ADD_ENTITY_INVESTOR_GUIDE_DOWNLOAD.href} download={ADD_ENTITY_INVESTOR_GUIDE_DOWNLOAD.filename} className="inline-flex items-center gap-1 text-sm font-medium text-primary underline-offset-4 hover:underline"><Download className="h-4 w-4" />Fund or family office with several people (PDF)</a>
        </DialogContent>
      </Dialog>

      {panel && (!readOnly || (teamMember && TEAM_PANELS.includes(panel))) && <Card>
        <CardHeader className="flex-row items-center justify-between space-y-0"><CardTitle className="text-base">{panelTitle}</CardTitle><Button size="icon" variant="ghost" aria-label="Close" onClick={() => setPanel(null)}><X className="h-4 w-4" /></Button></CardHeader>
        <CardContent>
          {panel === "create" && <CreateInvestor fundId={fundId} isStaff={isStaff} teamMember={teamMember} onDone={() => { setPanel(null); refresh(); }} />}
          {panel === "records" && <BulkInvestorRecords fundId={fundId} isStaff={isStaff} />}
          {panel === "existing" && <AddExistingInvestor fundId={fundId} />}
          {panel === "invite" && <ManagerAddInvestor fundId={fundId} />}
          {panel === "prep" && <PrepareInvestor fundId={fundId} />}
          {panel === "bulkInvite" && <BulkAddInvestors fundId={fundId} existingEmails={legacy.map((a) => String(a.email ?? "")).filter(Boolean)} />}
        </CardContent>
      </Card>}

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-card p-3">
        <p className="text-sm text-muted-foreground">{showTests ? `${testItems.length} test ${testItems.length === 1 ? "investment" : "investments"}, never included in active totals.` : `${activeItems.length} active ${activeItems.length === 1 ? "investor" : "investors"}. Test investments are hidden.`}</p>
        <Button variant={showTests ? "default" : "outline"} aria-pressed={showTests} onClick={() => setShowTests((value) => !value)}>{showTests ? "Back to active investors" : `Test investors (${testItems.length})`}</Button>
      </div>

      {manageable && <FundInvestorChanges fundId={fundId} onChanged={refresh} />}
      {change?.kind === "transfer" && <MembershipTransferDialog fundId={fundId} onboardingId={change.onboardingId} investorName={change.name} open onOpenChange={(o) => { if (!o) setChange(null); }} onSaved={refresh} />}
      {change?.kind === "signature" && <SignatureUpdateDialog fundId={fundId} onboardingId={change.onboardingId} investorName={change.name} open onOpenChange={(o) => { if (!o) setChange(null); }} />}

      {!showTests && manageable ? <InviteUnfinished fundId={fundId} onSent={refresh} openInvestor={(onboardingId, name) => <Link to={recordTo} params={{ fundId, onboardingId }} search={{ tab: "profile" }} className="underline">{name}</Link>} /> : null}
      {!showTests && manageable && left.length > 0 ? <section aria-label="What's left" className="space-y-2 rounded-xl border bg-card p-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h3 className="font-heading text-base font-semibold">What's left</h3>
          {leftGroup ? <button type="button" className="text-sm underline" onClick={() => setLeftKey(null)}>Show all investors</button> : <p className="text-sm text-muted-foreground">Choose a step to see the investors it is open for.</p>}
        </div>
        <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {left.map((g) => (
            <li key={g.key}>
              <button type="button" aria-pressed={leftKey === g.key} onClick={() => setLeftKey(leftKey === g.key ? null : g.key)} className={`grid w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-2 rounded-lg border p-3 text-left transition-colors ${leftKey === g.key ? "border-primary bg-primary/5" : "hover:bg-muted"}`}>
                <span className="min-w-0"><span className="block truncate text-sm font-medium">{g.label}</span><span className="block text-xs text-muted-foreground">Waiting on: {g.waitingOn}</span></span>
                <span className="font-heading text-lg font-semibold">{g.count}</span>
              </button>
            </li>
          ))}
        </ul>
        {leftGroup?.key === "identity_verification" ? <Button size="sm" variant="outline" disabled={remindBusy} onClick={() => void sendIdentityLinks(leftGroup.onboardingIds)}>{remindBusy ? "Sending…" : `Email identity check links (${leftGroup.count})`}</Button> : null}
        {leftGroup && leftGroup.key !== "identity_verification" ? <p className="text-sm text-muted-foreground">{leftGroup.investorStep ? "Open an investor below to send their reminder or enter the information for them." : "Open an investor below to complete this step."}</p> : null}
      </section> : null}

      {!showTests && <div className="grid grid-cols-2 gap-px overflow-hidden rounded-xl border bg-border sm:grid-cols-4" role="group" aria-label="Filter investors">
        {([["all", "Investors", summary.total + legacy.length + pendingCount], ["investor", "Waiting on investor", summary.needsInvestor + summary.invited], ["harmonious", isStaff ? "Waiting on Harmonious" : "Waiting on review", summary.needsHarmonious], ["done", "Ready or funded", summary.ready + summary.funded]] as const).map(([k, l, v]) => (
          <button key={k} type="button" aria-pressed={filter === k} onClick={() => setFilter(filter === k && k !== "all" ? "all" : k)} className={`p-3 text-left transition-colors ${filter === k ? "bg-primary text-primary-foreground" : "bg-card hover:bg-muted"}`}>
            <p className={`text-xs ${filter === k ? "" : "text-muted-foreground"}`}>{l}</p><p className="font-heading text-xl font-semibold">{countsLoading ? "…" : v}</p>
          </button>
        ))}
      </div>}

        {!showTests && activeItems.some((r) => r.amounts) ? <section aria-label="Fund amounts" className="space-y-1">
          <InvestorAmountsFigures signedCents={totals.signedCents} committedCents={totals.committedCents} receivedCents={totals.receivedCents} unprovenCents={totals.unprovenCents} remainingCents={Math.max(0, totals.committedCents - totals.receivedCents - totals.unprovenCents)} signedEmpty="$0" />
          <p className="text-xs text-muted-foreground">Active investors only.{totals.unsigned ? ` ${totals.unsigned} ${totals.unsigned === 1 ? "investor has" : "investors have"} not signed yet, so Signed for does not include them.` : ""}{differCount ? ` ${differCount} ${differCount === 1 ? "investor has" : "investors have"} a commitment that differs from the signed amount.` : ""}{totals.signedMissing ? ` ${totals.signedMissing} signed ${totals.signedMissing === 1 ? "investor has" : "investors have"} no agreement amount recorded yet.` : ""}{totals.unprovenCents > 0 ? " Received counts only money proven by a bank wire." : ""}</p>
        </section> : null}
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <Input className="sm:w-64" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search investors" aria-label="Search investors" />
            <InvestorSortControls />
            <Select value={amountFilter} onValueChange={(value) => setAmountFilter(amountFilterValue(value))}>
              <SelectTrigger aria-label="Filter investors by amounts" className="w-64"><SelectValue /></SelectTrigger>
              <SelectContent>{AMOUNT_FILTERS.map((item) => <SelectItem key={item.value} value={item.value}>{item.label}</SelectItem>)}</SelectContent>
            </Select>
            {drill.stage || drill.bucket ? <p className="text-sm">Showing: <b>{drill.stage ? (FUNNEL_LABELS as any)[drill.stage] ?? drill.stage : (MANAGER_BUCKET_LABELS as any)[drill.bucket!] ?? drill.bucket}</b> · <Link to="/manager/fund/$fundId/investors" params={{ fundId }} className="underline">Show all</Link></p> : null}
          </div>
          {shown.length === 0 && shownLegacy.length === 0 && shownInvites === 0 ? <p className="rounded-md border py-8 text-center text-sm text-muted-foreground">{term ? "No investors match your search." : drill.stage || drill.bucket || amountFilter !== "all" || (!showTests && filter !== "all") ? "No investors match the selected filters. Show all investors to see the full list." : showTests ? "No test investors in this fund. Harmonious can mark one from the investor's account." : activeItems.length > 0 || legacy.length > 0 || pendingCount > 0 ? "No investors to display in this view." : canAdd ? "No active investors yet. Use Add investor to begin." : "No active investors yet."}</p> :
            <div className="overflow-hidden rounded-xl border bg-card">
            <ul className="divide-y">
              {shown.map((r) => { const s = oneStatus(r); const body = (<>
                    <InvestorNameCell name={r.entityName ?? r.name} badges={r.isTestInvestor ? <TestInvestorBadge className="ml-2 border-accent text-foreground" /> : null}>
                      {r.entityName ? <EntityContacts r={r} /> : <p className="truncate text-xs text-muted-foreground">{r.nameMissing && r.profileLabel && r.profileLabel === r.name ? "Contact name needed" : (r.profileLabel ?? r.profileType ?? "Profile needed")}{r.claimState === "prepared" ? (r.invited ? " · Invited, not signed in yet" : " · Not signed in yet") : ""}</p>}</InvestorNameCell>
                    <div className="min-w-0"><InvestorAmountsCell amounts={r.amounts} fallbackCents={r.amountCents} /><p className="mt-1 text-xs text-muted-foreground">Investment date: {r.investmentDate ? fmtDate(r.investmentDate) : "Not recorded"}</p></div>
                    <div className="min-w-0"><Badge variant={s.tone}>{s.label}</Badge><p className="mt-1 truncate text-sm text-muted-foreground">{nextLine(s.rc)}</p>{progressBar(r.onboardingId)}{stageChips(r.onboardingId)}</div>
                  </>); const rowClass = "grid min-w-0 basis-full flex-1 gap-1 sm:basis-auto sm:grid-cols-[minmax(0,2fr)_minmax(11.5rem,1.2fr)_minmax(0,2fr)] sm:items-center sm:gap-4"; return (
                <li key={r.onboardingId} className="flex flex-wrap items-center gap-3 p-3 hover:bg-muted/30 sm:flex-nowrap">
                  {readOnly ? <><div className={rowClass}>{body}</div>{records.data?.canViewPerspective && <InvestorPerspectiveButton onboardingId={r.onboardingId} label={r.isTestInvestor ? "Test walkthrough" : "View client perspective"} />}{teamMember ? <InviteInvestorButton onboardingId={r.onboardingId} compact /> : null}</> : <><Link to={recordTo} params={{ fundId, onboardingId: r.onboardingId }} className={rowClass}>{body}</Link><FillForInvestorButton onboardingId={r.onboardingId} name={r.name} /><InvestorPerspectiveButton onboardingId={r.onboardingId} label={r.isTestInvestor ? "Test walkthrough" : "View client perspective"} />{rowMenu(r)}</>}
                </li>); })}
              {shownLegacy.map((row: any) => { const s = managerRowFromApplication(row); const linked = linkedRecords.get(row.applicationId); return (
                <li key={row.applicationId} className="flex items-center gap-3 p-3 hover:bg-muted/30">
                  <Link {...(linked ? { to: recordTo, params: { fundId, onboardingId: linked.onboardingId } } : { to: applicationTo, params: { applicationId: row.applicationId } })} className="grid min-w-0 flex-1 gap-1 sm:grid-cols-[minmax(0,2fr)_minmax(11.5rem,1.2fr)_minmax(0,2fr)] sm:items-center sm:gap-4">
                    <InvestorNameCell name={s.investor}><p className="truncate text-xs text-muted-foreground">{prettyStatus(s.investingAs)} · Earlier application</p></InvestorNameCell>
                    <p className="text-base font-medium">{s.commitmentCents ? money(s.commitmentCents) : <span className="text-sm font-normal text-muted-foreground">No amount yet</span>}</p>
                    <div className="min-w-0"><Badge variant="outline">{prettyStatus(row.stage)}</Badge><p className="mt-1 truncate text-sm text-muted-foreground">{s.nextAction}</p></div>
                  </Link>{linked ? rowMenu(linked) : legacyMenu(row.applicationId, s.investor)}
                </li>); })}
              {showInvites && pendingOnboard.filter((i) => !term || String(i.investorName ?? "").toLowerCase().includes(term)).map((i) => (
                <li key={i.id} className="flex flex-wrap items-center justify-between gap-2 p-3 text-sm">
                  <InvestorNameCell name={String(i.investorName ?? "Invited investor")}><p className="text-xs text-muted-foreground"><Badge variant="outline" className="mr-1">Invited</Badge>Not started{i.requestedAmountCents ? ` · intends ${money(i.requestedAmountCents)}` : ""}</p></InvestorNameCell>
                  <ResendInviteButton target={{ kind: "onboarding", invitationId: String(i.id).slice(7) }} label="Resend invitation" />
                </li>))}
              {showInvites && pendingAccess.filter((p) => !term || String(p.name ?? "").toLowerCase().includes(term)).map((p) => (
                <li key={p.userId} className="flex flex-wrap items-center justify-between gap-2 p-3 text-sm">
                  <InvestorNameCell name={String(p.name ?? "Invited investor")}><p className="text-xs text-muted-foreground"><Badge variant="outline" className="mr-1">Invited</Badge>Has fund access, not started</p></InvestorNameCell>
                  <div className="flex gap-2">
                    {p.invitationId ? <ResendInviteButton target={{ kind: "fund", id: p.invitationId }} /> : null}
                    <Button size="sm" variant="ghost" className="text-destructive" onClick={() => { if (window.confirm(`Revoke ${p.name}'s access to this fund?`)) run(() => revoke({ data: { userId: p.userId, offeringId: fundId, role: "investor" } }), "Fund access revoked"); }}>Revoke</Button>
                  </div>
                </li>))}
            </ul></div>}
          {isStaff ? <InvestorRecordsSync fundId={fundId} /> : null}
        </div>

      {isStaff ? <FundVerificationLinkCard fundId={fundId} /> : null}

      {!readOnly && <Collapsible open={moreOpen} onOpenChange={setMoreOpen} className="rounded-xl border">
        <CollapsibleTrigger className="flex w-full items-center justify-between p-3 text-left font-medium">More for this fund: link, settings and reports<ChevronDown className={`h-4 w-4 transition-transform ${moreOpen ? "rotate-180" : ""}`} /></CollapsibleTrigger>
        <CollapsibleContent className="space-y-5 border-t p-3">
          {moreOpen && <><FundOnboardingLinkCard fundId={fundId} /><FundOnboardingSettings fundId={fundId} />{moreSections}</>}
        </CollapsibleContent>
      </Collapsible>}
    </section>
  );
}

function EntityContacts({ r }: { r: { contacts?: { name: string; role: string; email: string | null; phone: string | null }[]; contactName?: string | null; contactEmail?: string | null; profileType?: string | null; claimState?: string; invited?: boolean } }) {
  const people = r.contacts?.length ? r.contacts : r.contactName ? [{ name: r.contactName, role: "Contact", email: r.contactEmail ?? null, phone: null }] : [];
  return <div className="text-xs text-muted-foreground">
    <p>{r.profileType ?? "Entity"}{r.claimState === "prepared" ? (r.invited ? " · Invited, not signed in yet" : " · Not signed in yet") : ""}</p>
    {people.length ? <ul className="mt-1 space-y-0.5">{people.map((c) => <li key={c.name} className="break-words"><span className="font-medium text-foreground">{c.name}</span> <span className="capitalize">({c.role})</span>{c.email ? ` · ${c.email}` : ""}{c.phone ? ` · ${c.phone}` : ""}</li>)}</ul> : <p>Contact name needed</p>}
  </div>;
}
