import { SidebarFavorites, FavoriteStar } from "@/components/sidebar-favorites";
import { Fragment } from "react";
import { Link, useRouterState } from "@tanstack/react-router";
import {
  Bell,
  MessageSquare,
  Briefcase,
  Building2,
  ChevronsUpDown,
  ClipboardList,
  FileSpreadsheet,
  FileText,
  History,
  Home,
  LogOut,
  PieChart,
  Receipt,
  Settings,
  Table,
  UserRound,
  Users,
} from "lucide-react";

import { Logo, LogoIcon } from "@/components/Logo";
import { ClientBrandStyles, useClientBrand } from "@/components/client-brand";
import { useClientWorkspace } from "@/components/client-workspace";
import { getMyCapTables } from "@/lib/cap-table-billing.functions";
import { myEntitlementsFn } from "@/lib/saas-orders.functions";
import { filterByEntitlements } from "@/lib/saas-order-model";
import { filterByHiddenTabs } from "@/lib/client-tab-access";
import { filterByServiceMenu, serviceAreaForPath } from "@/lib/service-menu";
import { useServiceMenu } from "@/components/use-service-menu";
import { myHiddenTabsFn } from "@/lib/client-tab-access.functions";
import { getStripeEnvironment } from "@/lib/stripe";
import { SidebarAccountFooter } from "@/components/sidebar-account-footer";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarMenuSub,
  SidebarMenuSubButton,
  SidebarMenuSubItem,
  useSidebar,
} from "@/components/ui/sidebar";
import { getNavigation } from "@/lib/navigation";
import { INVESTOR_MENU_COVERS, investmentMenuLinks } from "@/lib/client-navigation";
import { useInvestorDashboard } from "@/components/investor-dashboard";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { listMySharedFunds } from "@/lib/fund-team-access.functions";
import { useInboxUnread } from "@/components/unified-inbox";
import { useShellSecondaryReady } from "@/components/use-shell-secondary-ready";
import { useActiveViewAs } from "@/components/view-as";
import { clientPerspectiveMenuFn } from "@/lib/view-as.functions";
import { clientPerspectiveDestination, clientPerspectiveLinks, usesClientPerspectiveMenu } from "@/lib/client-perspective-menu";

const ICONS: Record<string, typeof Home> = {
  home: Home,
  briefcase: Briefcase,
  history: History,
  bell: Bell,
  message: MessageSquare,
  report: FileSpreadsheet,
  document: FileText,
  tax: Receipt,
  person: UserRound,
  building: Building2,
  people: Users,
  money: Receipt,
  table: Table,
  tasks: ClipboardList,
  pie: PieChart,
  settings: Settings,
};

/**
 * The menu for the client application. Every item comes from the workspace the
 * person is actually in, so nobody sees a destination that belongs to someone
 * else's relationship - and Harmonious-only sections never appear here.
 */
export function ClientSidebar({ onSignOut }: { onSignOut: () => void }) {
  const { state } = useSidebar();
  const collapsed = state === "collapsed";
  const pathname = useRouterState({ select: (r) => r.location.pathname });
  const previewPage = useRouterState({ select: (r) => r.location.search as { page?: string } });
  const { session, options, activeId, activeKind, applicationSurface } = useClientWorkspace();
  const preview = useActiveViewAs(session?.operations === true);
  const inClientView = usesClientPerspectiveMenu(pathname, session?.operations === true, preview.data);
  const previewMenuFn = useServerFn(clientPerspectiveMenuFn);
  const previewMenu = useQuery({
    queryKey: ["view-as", "menu", preview.data?.perspective, preview.data?.offeringId, preview.data?.onboardingId],
    queryFn: () => previewMenuFn({ data: { environment: getStripeEnvironment() } }),
    enabled: inClientView, retry: false,
  });

  const navigation = getNavigation(session as never, activeId, pathname, applicationSurface);
  const capFn = useServerFn(getMyCapTables);
  const caps = useQuery({ queryKey: ["my-cap-tables"], queryFn: () => capFn({ data: { environment: getStripeEnvironment() } }), staleTime: 60_000 });
  const capLinks = ["/client/cap-table"];
  // Cap Table links only show once the client has an active (or free) cap table.
  const entFn = useServerFn(myEntitlementsFn);
  const ents = useQuery({ queryKey: ["my-entitlements"], queryFn: () => entFn(), staleTime: 60_000 });
  const base = caps.data?.hasActive
    ? navigation.primary
    : navigation.primary.filter((i: { url: string }) => !capLinks.some((c) => i.url === c || i.url.startsWith(`${c}/`)));
  // Clients on purchased-services menus only see what they bought; legacy clients are unchanged.
  const hiddenFn = useServerFn(myHiddenTabsFn);
  const hidden = useQuery({ queryKey: ["my-hidden-tabs"], queryFn: () => hiddenFn(), staleTime: 60_000 });
  // Areas staff switched off for this client are hidden completely.
  // Optional services (Wealth & services, Report Cards) only show for people who have them.
  const services = useServiceMenu();
  const items = inClientView
    ? previewMenu.data ? clientPerspectiveLinks(previewMenu.data) : []
    : filterByServiceMenu(filterByHiddenTabs(filterByEntitlements(base, ents.data ?? null), hidden.data ?? []), services);
  const active = (options ?? []).find((o) => o.id === activeId);
  const brand = useClientBrand(active?.kind === "company");
  const sharedFn = useServerFn(listMySharedFunds);
  const shared = useQuery({ queryKey: ["my-shared-funds"], queryFn: () => sharedFn(), staleTime: 60_000 });
  const hasShared = (shared.data?.funds?.length ?? 0) > 0;
  const secondaryReady = useShellSecondaryReady();
  const inbox = useInboxUnread(secondaryReady);
  // Investors get each of their investments one click away, from the same list their home shows.
  const investorHome = useInvestorDashboard(false, activeKind === "investor" && !inClientView);
  const investor = activeKind === "investor" || (inClientView && previewMenu.data?.perspective === "investor");
  // Investors see optional services under their own heading; other workspaces keep one list.
  const serviceItems = investor ? items.filter((i) => serviceAreaForPath(i.url) !== null) : [];
  const mainItems = investor ? items.filter((i) => serviceAreaForPath(i.url) === null) : items;
  const myInvestments = activeKind === "investor" && !inClientView ? investmentMenuLinks((investorHome.data?.investments ?? []) as never) : [];

  const isActive = (url: string) => {
    if (inClientView) return pathname === "/view-as" ? url === (previewPage.page ?? "/home") : url === "/manager";
    const base = url.split("?")[0] ?? url;
    if (base === "/client") {
      // Settings covers every client-portal page except Funds and Cap Table.
      return pathname.startsWith("/client") && !pathname.startsWith("/client/funds") && !pathname.startsWith("/client/cap-table") && !pathname.startsWith("/client/home");
    }
    if (base === "/home" || base === "/manager" || base === "/professional") {
      return pathname === base;
    }
    if (investor && (INVESTOR_MENU_COVERS[base] ?? []).some((c) => pathname === c || pathname.startsWith(`${c}/`))) return true;
    return pathname === base || pathname.startsWith(`${base}/`);
  };

  return (
    <Sidebar collapsible="icon" data-testid="client-sidebar">
      <SidebarHeader>
        <Link to={activeKind === "fund_manager" ? "/manager" : "/home"} aria-label="Harmonious home" data-testid="brand-logo" className="flex items-center px-2 py-1">
          <ClientBrandStyles brand={brand} />
          {brand?.logo_path ? (
            <img src={brand.logo_path} alt="Company logo" className={collapsed ? "h-6 w-6 object-contain object-left" : "h-7 w-auto max-w-[160px] object-contain object-left"} />
          ) : collapsed ? (
            <><span className="dark:hidden"><LogoIcon variant="navy" className="h-6 w-6 object-contain" /></span><span className="hidden dark:block"><LogoIcon variant="white" className="h-6 w-6 object-contain" /></span></>
          ) : (
            <><span className="dark:hidden"><Logo variant="navy" className="h-7 w-auto" /></span><span className="hidden dark:block"><Logo variant="white" className="h-7 w-auto" /></span></>
          )}
        </Link>
        {!collapsed && <p className="px-2 pb-2 text-xs font-medium text-sidebar-foreground/70">Client portal</p>}
      </SidebarHeader>

      <SidebarContent>
        <SidebarGroup>
          <SidebarGroupContent>
            <SidebarMenu>
              {mainItems.map((item) => {
                const Icon = ICONS[item.icon ?? "home"] ?? Home;
                return (
                  <Fragment key={item.url}>
                  <SidebarMenuItem className="group/item">
                    <SidebarMenuButton
                      asChild
                      isActive={isActive(item.url)}
                      tooltip={item.title}
                      className="data-[active=true]:border-l-2 data-[active=true]:border-sidebar-primary data-[active=true]:bg-sidebar-accent data-[active=true]:font-medium"
                    >
                      <Link {...(inClientView && previewMenu.data ? clientPerspectiveDestination(previewMenu.data, item.url) : { to: item.url as never })} data-tour={`nav:${item.url}`} className="flex items-center gap-2">
                        <Icon className="h-4 w-4 shrink-0" />
                        {!collapsed && <span className="flex-1 truncate">{item.title}</span>}
                        {!collapsed && item.url === "/inbox" && !!inbox.data?.unread && <span className="rounded-full bg-sidebar-primary px-1.5 text-xs text-sidebar-primary-foreground">{inbox.data.unread}</span>}
                      </Link>
                    </SidebarMenuButton>
                    {!collapsed && !inClientView && <FavoriteStar url={item.url} label={item.title} className="absolute right-1 top-1/2 hidden -translate-y-1/2 group-hover/item:block" />}
                  </SidebarMenuItem>
                    {investor && item.url === "/home" && myInvestments.length > 0 && (
                <SidebarMenuItem>
                  <SidebarMenuButton asChild isActive={pathname.startsWith("/investment/")} tooltip="My Investments">
                    <Link to="/investment/$onboardingId" params={{ onboardingId: myInvestments[0]?.id ?? "" }} className="flex items-center gap-2">
                      <Briefcase className="h-4 w-4 shrink-0" />
                      {!collapsed && <span className="truncate">My Investments</span>}
                    </Link>
                  </SidebarMenuButton>
                  <SidebarMenuSub aria-label="My Investments">
                    {myInvestments.map((inv) => (
                      <SidebarMenuSubItem key={inv.id}>
                        <SidebarMenuSubButton asChild isActive={pathname === `/investment/${inv.id}`} className="h-auto min-h-8 py-1.5">
                          <Link to="/investment/$onboardingId" params={{ onboardingId: inv.id }}>
                            <span className="min-w-0 flex-1 whitespace-normal break-words leading-snug">{inv.title}</span>
                            {inv.needsAction && <span className="shrink-0 rounded-full bg-sidebar-primary px-1.5 text-xs text-sidebar-primary-foreground">To do</span>}
                          </Link>
                        </SidebarMenuSubButton>
                      </SidebarMenuSubItem>
                    ))}
                  </SidebarMenuSub>
                </SidebarMenuItem>
              )}
                  </Fragment>
                );
              })}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
        {serviceItems.length > 0 && (
          <SidebarGroup>
            {!collapsed && <SidebarGroupLabel>Services</SidebarGroupLabel>}
            <SidebarGroupContent>
              <SidebarMenu>
                {serviceItems.map((item) => {
                  const Icon = ICONS[item.icon ?? "home"] ?? Home;
                  return (
                    <SidebarMenuItem key={item.url}>
                      <SidebarMenuButton asChild isActive={isActive(item.url)} tooltip={item.title}>
                        <Link {...(inClientView && previewMenu.data ? clientPerspectiveDestination(previewMenu.data, item.url) : { to: item.url as never })} className="flex items-center gap-2">
                          <Icon className="h-4 w-4 shrink-0" />
                          {!collapsed && <span className="truncate">{item.title}</span>}
                        </Link>
                      </SidebarMenuButton>
                    </SidebarMenuItem>
                  );
                })}
              </SidebarMenu>
            </SidebarGroupContent>
          </SidebarGroup>
        )}
        {inClientView && previewMenu.isError && <p role="alert" className="px-4 text-sm text-muted-foreground">The client’s menu could not be loaded.</p>}
        {!inClientView && <SidebarFavorites collapsed={collapsed} allowed={(u) => !/^\/(ops|admin|sales|marketing|account-manager)(\/|$)/.test(u)} />}

        {!inClientView && <SidebarGroup>
          <SidebarGroupContent>
            <SidebarMenu>
              {hasShared && (
                <SidebarMenuItem>
                  <SidebarMenuButton asChild isActive={isActive("/shared-funds")} tooltip="Shared funds">
                    <Link to="/shared-funds" className="flex items-center gap-2">
                      <Users className="h-4 w-4 shrink-0" />
                      {!collapsed && <span className="truncate">Shared funds</span>}
                    </Link>
                  </SidebarMenuButton>
                </SidebarMenuItem>
              )}
              {!investor && <SidebarMenuItem>
                <SidebarMenuButton asChild isActive={isActive("/inbox")} tooltip="Inbox">
                  <Link to="/inbox" className="flex items-center gap-2">
                    <MessageSquare className="h-4 w-4 shrink-0" />
                    {!collapsed && <span className="flex-1 truncate">Inbox</span>}
                    {!collapsed && !!inbox.data?.unread && <span className="rounded-full bg-sidebar-primary px-1.5 text-xs text-sidebar-primary-foreground">{inbox.data.unread}</span>}
                  </Link>
                </SidebarMenuButton>
              </SidebarMenuItem>}
              <SidebarMenuItem>
                <SidebarMenuButton asChild isActive={isActive("/prepared")} tooltip="Notifications and tasks">
                  <Link to="/prepared" className="flex items-center gap-2">
                    <Bell className="h-4 w-4 shrink-0" />
                    {!collapsed && <span className="truncate">Notifications & tasks</span>}
                  </Link>
                </SidebarMenuButton>
              </SidebarMenuItem>
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>}
      </SidebarContent>

      <SidebarAccountFooter workspaceLabel={inClientView ? preview.data?.fundName ?? "Client perspective" : active?.label ?? "Your workspace"} onSignOut={onSignOut} />
    </Sidebar>
  );
}
