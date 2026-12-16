# Investor view refresh

## Goal
Make what an investor sees after signing in calmer and easier to follow: a shorter menu, a home page with one clear next step, and an investment page that shows the key facts first. Nothing about who may sign, approve, fund or verify changes, and no investor records change.

## Already in the preview (not published)
- **My Investments** in the investor menu, with each investment listed under it and a "To do" marker when something is waiting on the investor.
- A summary box at the top of each investment: fund name, who is investing, investment amount, amount received and status.
- Signed copies loaded by Harmonious or the fund (such as Mark Sorrell's Series A and Series B packets) now appear in the investor's signed documents.

## 1. Menu: 13 items down to 7
Today: Home, My Funds, Activity, Portfolio, Wealth & services, Reports, Report Cards, Documents, Signatures, Tax, Messages, Help, Profile, plus Inbox and Notifications & tasks below.

Proposed:

```text
Home
My Investments
   ROAS Hedge LP
   (each investment)
Documents        signed copies, fund documents and anything waiting for a signature
Reports & tax    reports, statements, K-1s and tax forms
Portfolio        only for investors with more than one investment
Messages         one inbox (replaces separate Messages and Inbox)
Help
```

- **My Funds** leaves the investor menu. That page is built for people who manage funds (it offers "Add Fund or SPV"). Investors who also manage a fund keep it in their fund manager menu, and "Shared funds" still appears for people on a fund team.
- **Activity** and **Signatures** stop being separate menu items. Activity sits inside each investment; anything waiting for a signature shows on Home and under Documents.
- **Profile** moves to the account menu at the bottom, where sign-out already is.
- **Wealth & services** and **Report Cards** keep showing only for people who have those services, grouped under a small "Services" heading.
- Every old address keeps working, so saved links and emails still open the right page.

## 2. Home page
- Short greeting ("Welcome back, Mark") without the long service description paragraph.
- The single next-step card stays first, with its one Continue button.
- Below it, one **Your investments** list for everyone, including investors with a single investment: fund, who is investing, amount, a four-step progress line and one Open button per row.
- Remove the second "Your subscriptions" card and its quick links (My funds, Client portal, Diligence rooms), which repeat the list above and point to pages most investors do not use.
- The totals and chart ("Your portfolio") show only when there are two or more investments.
- Larger text for labels that are currently very small.

## 3. Investment page
- Keep the new summary box. Add the class or classes with the amount in each (for Mark: Series A-1 $50,000, Series B $50,000), shown only when the fund has classes and one is recorded.
- Before close, show two tabs: **Steps** and **Documents**. After close, group the eight tabs into four: **Overview**, **Money** (capital and activity), **Reports** (performance and reports) and **Documents & tax**.
- Documents tab: one list with clear groups, "Signed by you" and "Fund documents", with dates in plain words and one download button per row.
- The step list stays exactly as it is; it already matches what staff and managers see.

## What stays the same
- Signing, verification, funding and approval rules, and every server check.
- The numbers themselves: amounts come from the same records as today, nothing is recalculated on the page.
- Fund manager, company and Operations menus.

## Technical details
- `src/lib/client-navigation.ts`: new investor menu, with tests updated in `client-navigation.test.ts`; `client-sidebar.tsx` renders the Services group and moves Profile to the account footer.
- `src/lib/investment-workspace.ts`: grouped tabs with old `?tab=` values mapped to the new groups so existing links resolve; test added.
- `investor-dashboard.tsx` and `home.tsx`: list for all investors, remove the duplicate investor summary card for the investor workspace only.
- Class amounts on the investor page: a small owner-scoped read of `investment_class_allocations` and the recorded class, labels from approved fund terms; no fee or carry figures shown.
- `/qa-sandbox` investor walkthrough updated and used for the browser check at desktop and phone width.
- No database changes.

## Two choices for you
- Whether **Portfolio** should stay visible for investors with a single investment.
- Whether investors should see their **class name** on the investment page, or only the amount.
