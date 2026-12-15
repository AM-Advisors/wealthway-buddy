# Simplify Marketing: one Studio, one Calendar, fewer menu items

## What is there today

The Marketing menu has 11 items, and several of them lead to overlapping pages:

- **Three calendars.** "Calendar" opens a publishing calendar (scheduled posts and emails), with two more views behind it: an Editorial calendar (planned content items) and Campaigns (themes and dates). The same piece of content can appear on two of them.
- **Four studios.** Studio (weekly content plan), Content Studio (AI drafts), Design Studio and Collateral Studio. They sit under two different menu items (Content and Library) with different names.
- **Approvals in several places.** The Approvals page, the Overview page ("Waiting for approval" appears twice on it) and the publishing calendar each list items to approve.
- **Writing is split.** Social posts, Email and Classroom are three separate menu items, and personal LinkedIn posts are written under Accounts.
- **One page with no menu entry.** Topical authority is only reachable from buttons inside other pages.

## New menu (11 items become 6)

```text
MARKETING
  Home            Overview | Approvals | Sales requests | Performance
  Studio          Plan | Research | AI drafts | Design
  Posts & email   Social posts | Emails | Follow-up flows | Audiences | Classroom
  Calendar        (one calendar)
  Library         Drive & sheets | Imports
  Accounts        Company pages | LinkedIn profiles
```

### Home
- Overview keeps the weekly summary and charts, with a single "Waiting for approval" list that links to the Approvals view.
- Approvals stays the one place to approve posts, emails, articles and collateral.
- Sales requests and Performance become views here instead of separate menu items.

### Studio (the only studio)
- **Plan**: the weekly content plan (today's Studio page).
- **Research**: stories and monitoring, plus Topical authority as a view inside it.
- **AI drafts**: today's Content Studio, renamed so there is one "Studio" name.
- **Design**: today's Design Studio and Collateral Studio together, as "Designs" and "Collateral" on one page with the shared brand kit.
- The cross-link buttons between the old studios are removed, since the tabs replace them.

### Posts & email
- Social posts, Emails, Follow-up flows, Audiences and Classroom articles in one tab row. Each editor stays as it is.
- Personal LinkedIn posts are written from Social posts; Accounts keeps only connecting profiles and choosing who may use them.

### Calendar (the only calendar)
- One month view showing planned content items, scheduled and published posts and emails, and campaign date ranges as bands across the top.
- Filter chips: All, Planned content, Posts, Emails, Campaigns.
- A planned item that is linked to a post or email shows once, with its plan step and its publishing status together, and opens the item.
- Kept from the current calendars: drag to reschedule planned items, click a day to add an item, approve or send back a post or email from the day.
- "Campaigns" button opens the campaign list in a side panel; each campaign still opens its own page.
- People limited to editorial work see the same Calendar and Studio, showing only what they may see today.

### Library and Accounts
- Library keeps Drive & sheets and Imports (Collateral moves to Studio, Design).
- Accounts is unchanged apart from the LinkedIn post writing moving out.

## What does not change
- Who may approve, publish, send or connect accounts, and every check behind those actions.
- Test and live publishing mode, the publishing queue, unsubscribe handling and tracking.
- All saved content, history and approvals. Nothing is deleted or merged in the records.
- Every old address keeps working and lands on its new home, so bookmarks and Slack links still open.

## Build order
1. New menu and tab rows; old addresses redirect to their new homes.
2. One Calendar page; the Editorial calendar and Campaigns addresses redirect into it.
3. Studio tabs, including Design with Collateral, and Research with Topical authority.
4. Home views (Overview, Approvals, Sales requests, Performance) and the single approvals list on Overview.
5. Posts & email tab row, with personal LinkedIn posts under Social posts.
6. Check each page signed out of real data in the fictional test area where it is modeled, and update the menu tests.

## Technical details
- Menu: replace the 11 `mk-*` items in `src/components/ops-sidebar.tsx` with six, keeping `canSee("marketing")` and `canSee("marketingPublishing")`; the restricted list becomes Studio and Calendar. Update `MK_SECTIONS` / `mkSectionFor` in `src/components/marketing-ui.tsx`, the active-item rule in the sidebar, `src/lib/ops-nav-registry.ts` and `ops-menu-consolidation.test.ts`.
- Calendar: `marketing_.calendar.tsx` renders one grid from the existing readers (`getMarketingCalendar`, the studio item reader used by `marketing_.studio_.calendar.tsx`, `getCampaigns`) and existing writers (`moveStudioItem`, `saveStudioItem`, `decideMarketingPost`, `decideMarketingEmail`). A small pure model (`src/lib/marketing-calendar-model.ts`, with a test) merges rows and collapses a studio item with its linked post or email into one entry. Filter lives in the URL (`?show=`). `marketing_.studio_.calendar.tsx` and `marketing_.campaigns.tsx` become redirects; `marketing_.campaigns_.$id.tsx` stays.
- Studio: `marketing_.content-studio.tsx`, `marketing_.design-studio.tsx`, `marketing_.collateral.tsx` and `marketing_.seo-clusters.tsx` keep their routes and components but are titled and tabbed as Studio views; Collateral is embedded as a view of Design with the old address redirecting to it.
- Home: `marketing_.approvals.tsx`, `marketing_.assists.tsx`, `marketing_.performance.tsx` join the Home tab row; `marketing.tsx` drops its duplicate approval panel.
- LinkedIn personal posts: move the post composer and list from `marketing_.linkedin.tsx` into a view of `marketing_.posts.tsx`, using the same server functions.
- No database changes and no server function changes.

## Optional ideas
- A "New" button on the Calendar that offers post, email or planned item in one menu.
- Showing Classroom articles' publish dates on the Calendar.
