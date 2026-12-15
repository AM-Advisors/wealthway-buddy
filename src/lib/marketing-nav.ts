/**
 * Marketing menu: six homes, each with one tab row. Pure, shared by the
 * sidebar and the page tab rows so a page is listed in exactly one place.
 * Showing a tab is a courtesy; every page's server functions still check roles.
 */
export type MkTab = [path: string, label: string];
export type MkSection = {
  label: string;
  tabs: MkTab[];
  /** Second row under one tab: views that belong to that tab. */
  sub?: Record<string, MkTab[]>;
  /** Detail pages that belong to this section but have no tab of their own. */
  also?: string[];
};

export const MK_SECTIONS: MkSection[] = [
  { label: "Home", tabs: [["/marketing", "Overview"], ["/marketing/approvals", "Approvals"], ["/marketing/assists", "Sales requests"], ["/marketing/performance", "Performance"]] },
  {
    label: "Studio",
    tabs: [["/marketing/studio", "Plan"], ["/marketing/studio/research", "Research"], ["/marketing/content-studio", "AI drafts"], ["/marketing/design-studio", "Design"]],
    sub: {
      "/marketing/studio/research": [["/marketing/studio/research", "Stories"], ["/marketing/studio/research/monitoring", "Source health"], ["/marketing/seo-clusters", "Topical authority"]],
      "/marketing/design-studio": [["/marketing/design-studio", "Designs"], ["/marketing/collateral", "Collateral"]],
    },
  },
  { label: "Posts & email", tabs: [["/marketing/posts", "Social posts"], ["/marketing/emails", "Emails"], ["/marketing/flows", "Follow-up flows"], ["/marketing/audiences", "Audiences"], ["/marketing/classroom", "Classroom"]] },
  { label: "Calendar", tabs: [["/marketing/calendar", "Calendar"]], also: ["/marketing/campaigns"] },
  { label: "Library", tabs: [["/marketing/drive", "Drive & sheets"], ["/marketing/imports", "Imports"]] },
  { label: "Accounts", tabs: [["/marketing/channels", "Company pages"], ["/marketing/linkedin", "LinkedIn profiles"]] },
];

/** The six menu items, in order: each opens the first tab of its section. */
export const MK_MENU = MK_SECTIONS.map((s) => ({ title: s.label, url: s.tabs[0]![0] }));

/** People limited to editorial work see only these. */
export const MK_EDITORIAL_MENU = MK_MENU.filter((m) => m.title === "Studio" || m.title === "Calendar");

const under = (path: string, base: string) => path === base || path.startsWith(`${base}/`);

export type MkHit = { section: MkSection; tab: string; subTabs: MkTab[] | null; sub: string | null; exact: boolean };

/** Which section and tab a page belongs to. The longest matching address wins; Overview matches only itself. */
export function mkSectionFor(path: string): MkHit | null {
  const p = path.length > 1 ? path.replace(/\/+$/, "") : path;
  let best: { section: MkSection; tab: string; sub: string | null; len: number; exact: boolean } | null = null;
  const offer = (section: MkSection, tab: string, sub: string | null, address: string) => {
    const ok = address === "/marketing" ? p === address : under(p, address);
    if (ok && (!best || address.length > best.len)) best = { section, tab, sub, len: address.length, exact: p === address };
  };
  for (const section of MK_SECTIONS) {
    for (const [to] of section.tabs) offer(section, to, null, to);
    for (const [tab, views] of Object.entries(section.sub ?? {})) for (const [to] of views) offer(section, tab, to, to);
    for (const extra of section.also ?? []) offer(section, section.tabs[0]![0], null, extra);
  }
  if (!best) return null;
  const b = best as { section: MkSection; tab: string; sub: string | null; len: number; exact: boolean };
  const subTabs = b.section.sub?.[b.tab] ?? null;
  return { section: b.section, tab: b.tab, subTabs, sub: subTabs ? b.sub ?? b.tab : null, exact: b.exact };
}

/** Whether a menu item is the home of the page being viewed. */
export function mkMenuIsActive(menuUrl: string, path: string): boolean {
  const hit = mkSectionFor(path);
  return hit ? hit.section.tabs[0]![0] === menuUrl : path === menuUrl;
}
