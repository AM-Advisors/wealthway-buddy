import { Link, Navigate, Outlet, useRouterState } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  Activity,
  ArrowLeft,
  Building2,
  CalendarDays,
  CheckSquare,
  Inbox,
  FileText,
  Settings,
  Link2,
  UserCog,
  ShieldCheck,
  Users,
  WalletCards,
} from "lucide-react";

import { getManagerFundHome } from "@/lib/manager-fund.functions";
import { getFundOpenMode, listMySharedFunds } from "@/lib/fund-team-access.functions";
import { FundAddMenu } from "@/components/fund-add-menu";
import { ViewAsBanner, useActiveViewAs } from "@/components/view-as";
import { regTypeLabel } from "@/lib/reg-types";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { readOnlyAllowsKey, readOnlyAllowsTarget } from "@/lib/read-only-view";
import type { ReactNode, SyntheticEvent, KeyboardEvent as ReactKeyboardEvent } from "react";

/**
 * Client View content. Blocks every click, key and edit except on elements
 * marked data-view-safe (copy a link, open a preview), which change nothing.
 * Replaces the HTML inert attribute, which cannot make any exception.
 */
function ReadOnlyRegion({ className, children }: { className: string; children: ReactNode }) {
  const block = (e: SyntheticEvent) => {
    if (readOnlyAllowsTarget(e.target as HTMLElement)) return;
    e.preventDefault();
    e.stopPropagation();
  };
  const blockKey = (e: ReactKeyboardEvent) => {
    if (readOnlyAllowsKey(e.key, { ctrlOrMeta: e.ctrlKey || e.metaKey, target: e.target as HTMLElement })) return;
    e.preventDefault();
    e.stopPropagation();
  };
  return (
    <div
      className={className}
      aria-readonly="true"
      data-mode="client-view"
      onPointerDownCapture={block}
      onMouseDownCapture={block}
      onClickCapture={block}
      onDoubleClickCapture={block}
      onAuxClickCapture={block}
      onKeyDownCapture={blockKey}
      onBeforeInputCapture={block}
      onPasteCapture={block}
      onCutCapture={block}
      onDropCapture={block}
      onDragStartCapture={block}
      onSubmitCapture={block}
    >
      {children}
    </div>
  );
}

const groups = [
  { label: "Fund", items: [
    { slug: "", label: "Overview", icon: Building2 },
    { slug: "approvals", label: "Approvals", icon: CheckSquare },
    { slug: "requests", label: "Requests", icon: Inbox },
    { slug: "calendar", label: "Calendar", icon: CalendarDays },
    { slug: "settings", label: "Details", icon: Settings },
    { slug: "team", label: "Team", icon: UserCog },
  ] },
  { label: "Investors", items: [
    { slug: "investors", label: "Investors", icon: Users },
    { slug: "cap-table", label: "Cap Table", icon: Activity },
    { slug: "onboarding-link", label: "Onboarding Link", icon: Link2 },
  ] },
  { label: "Fund records", items: [
    { slug: "assets", label: "Investments", icon: Activity },
    { slug: "transactions", label: "Money", icon: WalletCards },
    { slug: "documents", label: "Documents", icon: FileText },
    { slug: "side-letters", label: "Side Letters", icon: FileText },
    { slug: "compliance", label: "Compliance", icon: ShieldCheck },
  ] },
] as const;
const label = (v: string | null) => (v ? v.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase()) : "Not started");

export function FundWorkspaceLayout({ fundId }: { fundId: string }) {
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const load = useServerFn(getManagerFundHome);
  const query = useQuery({
    queryKey: ["manager-fund-home", fundId],
    queryFn: () => load({ data: { offeringId: fundId } }),
  });
  // Client View for a fund manager is this same page, read-only, under the Client View banner.
  const viewAs = useActiveViewAs();
  const clientView = (viewAs.data as any)?.perspective === "fund_manager" && (viewAs.data as any)?.offeringId === fundId ? viewAs.data : null;

  // Someone with view-only access to this fund (team list, fund contact or shared access)
  // goes to that fund's viewer page instead of the manager page's "isn't available".
  const sharedFn = useServerFn(listMySharedFunds);
  const shared = useQuery({ queryKey: ["my-shared-funds"], queryFn: () => sharedFn(), enabled: query.isError, retry: false });

  const modeFn = useServerFn(getFundOpenMode);
  const mode = useQuery({ queryKey: ["fund-open-mode", fundId], queryFn: () => modeFn({ data: { fundId } }), retry: false, enabled: !clientView });

  if (!clientView && mode.data?.mode === "viewer") {
    return <Navigate to="/shared-funds" search={{ fund: fundId }} replace />;
  }

  if (query.isLoading || (!clientView && mode.isLoading) || (query.isError && shared.isLoading)) {
    return <main className="mx-auto max-w-7xl px-4 py-10 text-sm text-muted-foreground">Loading fund…</main>;
  }

  if (query.isError && shared.data?.funds.some((f) => f.fundId === fundId)) {
    return <Navigate to="/shared-funds" search={{ fund: fundId }} replace />;
  }

  if (query.isError || !query.data) {
    return (
      <main className="mx-auto max-w-3xl px-4 py-16 text-center">
        <h1 className="text-2xl">This fund isn't available</h1>
        <p className="mt-3 text-sm text-muted-foreground">You may not be assigned to this fund.</p>
        <Button asChild variant="outline" className="mt-6">
          <Link to="/manager">Back to My funds</Link>
        </Button>
      </main>
    );
  }

  const { fund, progress, setupStatus } = query.data;
  const percent = setupStatus?.percent ?? Math.round((progress.done / progress.total) * 100);

  return (
    <main className="min-w-0 bg-background">
      {clientView ? <ViewAsBanner ctx={clientView} /> : null}
      <header className="border-b bg-card">
        <div className="mx-auto max-w-7xl px-4 py-5 sm:px-6">
          <Link to="/manager" className="inline-flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground">
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden /> My funds
          </Link>
          <div className="mt-3 flex flex-wrap items-start justify-between gap-4">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-2xl sm:text-3xl">{fund.name}</h1>
                <Badge variant={fund.isOpen ? "default" : "outline"}>{fund.isOpen ? "Open" : "Closed"}</Badge>
                <Badge variant="secondary">{regTypeLabel(fund.regType)}</Badge>
              </div>
              <p className="mt-1 text-sm text-muted-foreground">
                {[fund.legalEntityName, fund.fundType, fund.stateFormed].filter(Boolean).join(" · ") || "Fund workspace"}
              </p>
            </div>
            {clientView ? null : <span data-tour="fund-add"><FundAddMenu fundId={fundId} /></span>}
            <div data-tour="fund-progress" className="grid min-w-64 grid-cols-2 gap-3 rounded-lg border bg-background p-3">
              <div className="col-span-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-muted-foreground">Fund setup</span>
                  <span className="font-medium">{percent}%</span>
                </div>
                <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-muted">
                  <div className="h-full rounded-full bg-primary transition-all" style={{ width: `${percent}%` }} />
                </div>
              </div>
              <div><p className="text-[11px] uppercase tracking-wide text-muted-foreground">Stage</p><p className="text-sm">{label(setupStatus?.stage ?? null)}</p></div>
              <div><p className="text-[11px] uppercase tracking-wide text-muted-foreground">Launch</p><p className="text-sm">{label(setupStatus?.launchState ?? null)}</p></div>
            </div>
          </div>
        </div>
        <FundWorkspaceNavigation fundId={fundId} pathname={pathname} />
      </header>
      {clientView ? (
        // Read-only: sections can be switched above, nothing below can be clicked or changed except copy/preview actions marked data-view-safe. Staff-only notes are hidden.
        <ReadOnlyRegion className="mx-auto max-w-7xl px-4 py-6 sm:px-6 [&_[data-staff-only]]:hidden">
          <Outlet />
        </ReadOnlyRegion>
      ) : (
        <div className="mx-auto max-w-7xl px-4 py-6 sm:px-6">
          <Outlet />
        </div>
      )}
    </main>
  );
}

/** Shared manager navigation; every section stays visible without horizontal scrolling. */
export function FundWorkspaceNavigation({ fundId, pathname }: { fundId: string; pathname: string }) {
  return (
        <nav className="mx-auto grid max-w-7xl gap-3 px-4 pb-3 sm:px-6 xl:grid-cols-[minmax(0,6fr)_minmax(0,3fr)_minmax(0,5fr)]" aria-label="Fund sections">
          {groups.map((group) => (
            <div key={group.label} className="flex min-w-0 flex-col">
              <span className="px-3 pt-1 text-[10px] font-medium uppercase tracking-wider text-muted-foreground">{group.label}</span>
              <div className="flex flex-wrap gap-1">
                {group.items.map((section) => {
                  const to = section.slug ? `/manager/fund/$fundId/${section.slug}` : "/manager/fund/$fundId";
                  const href = section.slug ? `/manager/fund/${fundId}/${section.slug}` : `/manager/fund/${fundId}`;
                  const active = section.slug ? pathname === href || (section.slug === "transactions" && pathname === `/manager/fund/${fundId}/banking`) : pathname === href || pathname === `${href}/`;
                  return (
                    <Link
                      key={section.label}
                      to={to as never}
                      params={{ fundId } as never}
                      data-tour={`fund-section:${section.slug || "overview"}`}
                      className={cn(
                        "flex h-10 shrink-0 items-center gap-2 border-b-2 px-3 text-sm transition-colors",
                        active ? "border-primary font-medium text-foreground" : "border-transparent text-muted-foreground hover:text-foreground",
                      )}
                    >
                      <section.icon className="h-4 w-4" aria-hidden />
                      {section.label}
                    </Link>
                  );
                })}
              </div>
            </div>
          ))}
        </nav>
  );
}
