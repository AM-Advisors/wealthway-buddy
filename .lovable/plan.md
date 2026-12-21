# Portfolio for individuals and families

## What exists today

Portfolio lives in three separate places:

- **Fund Portfolio** (managers and Harmonious): a fund's assets, values and asset documents.
- **Investor Portfolio**: a person's holdings in funds on Harmonious, with commitment, paid in, distributions and value from published statements.
- **Wealth & services** (one person's private page), with five tabs:
  - Consolidated portfolio: holdings, ownership through trusts and LLCs with each asset counted once, outside private investments with their calls and distributions, cash needs, returns, spreadsheet import, quarterly report (PDF and spreadsheet), change history.
  - Overview: net worth, asset breakdown, cash flow, debts.
  - Personal portfolio: holdings typed in by hand, in seven kinds (cash, public equity, fixed income, private fund, real estate, private business, other).
  - Personal Report Cards and History.

What I confirmed about its limits:

- **One person only.** There is no family. A person can let someone else view their whole portfolio, but nothing combines a couple, children or a family's trusts into one picture. The only "household" record is for tax returns.
- **Nobody is using it yet.** No personal holdings, debts, entities, imports or reports have been saved by anyone.
- **Thin records.** A holding is a name, kind, cost, value and date. There is no place for its documents, account details, insurance, loan, or who to call.
- **Hard to start.** The page opens with a service picker and three tabs that overlap (Consolidated, Overview, Personal portfolio).
- **Account connections are in test mode** and hidden, so everything is typed or imported.
- **No reminders** for things like renewals, expected tax forms or upcoming calls outside Harmonious funds.
- **Prices are undecided.**

## How it can expand

### Step 1: One clear "What I own" page

- Replace the five tabs with one page: net worth at the top, then **What I own**, **What I owe**, **What I've committed**, and **Coming up**.
- One "Add something" button with plain choices: a home or property, a bank or brokerage account, a retirement account, an investment in a fund or company, a business I own, a vehicle, art or collectibles, an insurance policy, a loan I owe, money someone owes me.
- Harmonious fund investments appear automatically, as they do now.
- The service picker moves off this page to the services screen.

### Step 2: Families

- A person creates a **family** and adds members: spouse or partner, children, parents. Members without a login (children, for example) can be listed so things can be held in their name.
- Family trusts, LLCs and partnerships are added once and shared by the family, using the ownership tracking that already exists.
- Three views: **Whole family**, **One person**, **One trust or company**. Each asset still counts once.
- Each adult chooses what the family can see: everything, totals only, or nothing. Nobody's private records become visible without their own choice.
- A family can name a **family lead** who may add and correct records for the family.

### Step 3: Fuller records for each thing owned

- A page per asset with its key facts (address, account ending, policy number shown masked, lender, renewal date), value history, and a **document shelf** for deeds, statements, policies and appraisals.
- **Read a document to fill in the details**: upload a statement or subscription agreement and review suggested values before saving. This reuses the document reader already used for investors.
- Debts linked to the asset they belong to (mortgage to the home), so equity shows per asset.

### Step 4: Investments they make

- A simple timeline for each outside investment: committed, called, paid, distributed, current value.
- **Coming up** list: expected capital calls, distributions, tax forms due (K-1s), policy renewals, and values that are more than 120 days old.
- Optional reminder emails for those dates.

### Step 5: Trusted people and reports

- Invite an advisor, accountant or family office to **view only**, for one person or the whole family, with an end date. This uses the existing "let someone view" permission.
- **Net worth statement** for a person or family, as a PDF, plus a one-page summary to hand to a lender or accountant.
- Year-over-year change.

### Later

- Live bank and brokerage connections, once verified outside test mode.
- Pricing and billing for the standalone service.
- Benchmarks and risk analytics remain out of scope.

## What stays the same

- Values typed by the owner are labeled as owner-recorded, never as verified valuations.
- Personal records never enter a fund's books, and fund managers never see them through managing a fund.
- No returns are made up, currencies are never added together, and nothing moves money.
- Corrections add a new entry; earlier entries are kept.
- Wealth & services stays hidden in the menu for people who don't have it.

## Suggested order

Step 1 and Step 2 first, since they change how the page works for everyone. Steps 3 to 5 can follow one at a time.

## Decisions for you

1. Who can start a family: any person with the service, or only Harmonious for now?
2. Default sharing inside a family: totals only, or everything, until the person changes it?
3. May the family lead edit other adults' records, or only add shared family items?
4. Is this for existing investors first, or also people who have no fund investment with Harmonious?

## Technical details

- Step 1: presentation only. Combine `wealth-workspace.tsx`, `wealth-dashboard.tsx` and `wealth-portfolio.tsx` into one page over the existing readers (`wealth-dashboard.functions.ts`, `wealth-portfolio.functions.ts`); extend `WEALTH_ASSET_CLASSES` and `ASSET_CLASS_LABELS` with the new kinds; move service selection to the services route.
- Step 2: new tables for families, members (login optional, linked to `persons` where one exists) and per-member sharing choices, with append-only events. A family view is a projection that runs the existing `buildPortfolio` look-through across consenting members with shared entities de-duplicated. Access is checked server-side in `resolvePortfolioAccess`; the tax household tables stay separate.
- Step 3: per-holding detail and a private document shelf modeled on `asset-documents.ts` (append-only, replace or withdraw), owner and permitted family only. Document reading reuses `investor-document-ai.server.ts` patterns and saves only after review.
- Step 4: dated items from existing projected flows plus new owner-entered dates; reminders through the existing email queue with per-person opt-in.
- Step 5: scope the existing delegation (`personDelegationAllows`, view investments) to a family; report PDF extends `portfolioReportPdf` and its fixed, hashed versions.
- Pure rules get tests beside `wealth-portfolio-model.test.ts`; a fictional family is added to the QA sandbox for checks.
