/**
 * Pure projection for the "What I own" page: plain choices for adding something,
 * owned items grouped in everyday words, net worth per currency and a dated
 * "Coming up" list. Reads the consolidated portfolio view; never changes it.
 */
import { STALE_VALUE_DAYS, type PortfolioLine, type ProjectedItem } from './wealth-portfolio-model';
import { WEALTH_ASSET_CLASSES } from './wealth-services';

type AssetClass = (typeof WEALTH_ASSET_CLASSES)[number];
export type AddChoice =
  | { key: string; label: string; hint: string; form: 'holding'; assetClass: AssetClass }
  | { key: string; label: string; hint: string; form: 'investment' | 'debt' };

/** What a person can add, in everyday words. Each choice opens the matching existing form. */
export const ADD_CHOICES: AddChoice[] = [
  { key: 'property', label: 'A home or property', hint: 'A house, land or rental property', form: 'holding', assetClass: 'real_estate' },
  { key: 'bank', label: 'A bank account or cash', hint: 'Checking, savings or cash on hand', form: 'holding', assetClass: 'cash' },
  { key: 'brokerage', label: 'A brokerage account', hint: 'Stocks, funds and other traded investments', form: 'holding', assetClass: 'public_equity' },
  { key: 'retirement', label: 'A retirement account', hint: 'IRA, 401(k) or pension', form: 'holding', assetClass: 'retirement' },
  { key: 'investment', label: 'An investment in a fund or company', hint: 'What you committed, paid in and received', form: 'investment' },
  { key: 'business', label: 'A business I own', hint: 'Your share of a private company', form: 'holding', assetClass: 'business' },
  { key: 'vehicle', label: 'A vehicle', hint: 'Car, boat or aircraft', form: 'holding', assetClass: 'vehicle' },
  { key: 'collectibles', label: 'Art or collectibles', hint: 'Art, jewelry, wine and similar items', form: 'holding', assetClass: 'collectibles' },
  { key: 'insurance', label: 'An insurance policy', hint: 'A policy with a cash value', form: 'holding', assetClass: 'insurance' },
  { key: 'debt', label: 'A loan or debt I owe', hint: 'Mortgage, credit line or other balance', form: 'debt' },
  { key: 'receivable', label: 'Money someone owes me', hint: 'A loan you made to someone', form: 'holding', assetClass: 'receivable' },
];

const GROUPS: { label: string; classes: string[] }[] = [
  { label: 'Homes and property', classes: ['real_estate'] },
  { label: 'Cash and bank accounts', classes: ['cash'] },
  { label: 'Stocks, bonds and brokerage', classes: ['public_equity', 'fixed_income'] },
  { label: 'Retirement accounts', classes: ['retirement'] },
  { label: 'Funds and private investments', classes: ['private_fund'] },
  { label: 'Businesses', classes: ['business'] },
  { label: 'Vehicles', classes: ['vehicle'] },
  { label: 'Art and collectibles', classes: ['collectibles'] },
  { label: 'Insurance policies', classes: ['insurance'] },
  { label: 'Money owed to me', classes: ['receivable'] },
];
export const OTHER_GROUP = 'Other';
export function groupLabelFor(assetClass: string): string {
  return GROUPS.find(g => g.classes.includes(assetClass))?.label ?? OTHER_GROUP;
}

export type OwnedGroup = { label: string; items: PortfolioLine[]; totals: { currency: string; valueCents: number; missing: number }[] };
/** Items grouped in everyday words. Totals add only counted lines, one figure per currency. */
export function ownedGroups(lines: PortfolioLine[]): OwnedGroup[] {
  const order = [...GROUPS.map(g => g.label), OTHER_GROUP];
  const map = new Map<string, PortfolioLine[]>();
  for (const l of lines) { const k = groupLabelFor(l.assetClass); map.set(k, [...(map.get(k) ?? []), l]); }
  return order.filter(label => map.has(label)).map(label => {
    const items = map.get(label) ?? [];
    const counted = items.filter(i => i.counted);
    const totals = [...new Set(counted.map(i => i.currency))].sort().map(currency => {
      const rows = counted.filter(i => i.currency === currency);
      return { currency, valueCents: rows.reduce((n, r) => n + (r.valueCents ?? 0), 0), missing: rows.filter(r => r.valueCents === null).length };
    });
    return { label, items, totals };
  });
}

export type NetWorthRow = { currency: string; ownCents: number; oweCents: number; netCents: number; missingValues: number };
/** Owned less owed, one row per currency. Currencies are never added together. */
export function netWorth(totals: { currency: string; valueCents: number; missingValues: number }[], debts: { currency: string; amount_cents: number }[]): NetWorthRow[] {
  const currencies = [...new Set([...totals.map(t => t.currency), ...debts.map(d => d.currency)])].sort();
  return currencies.map(currency => {
    const t = totals.find(x => x.currency === currency);
    const owe = debts.filter(d => d.currency === currency).reduce((n, d) => n + d.amount_cents, 0);
    const own = t?.valueCents ?? 0;
    return { currency, ownCents: own, oweCents: owe, netCents: own - owe, missingValues: t?.missingValues ?? 0 };
  });
}

export type ComingUpItem = { id: string; kind: 'payment_due' | 'money_expected' | 'value_out_of_date' | 'awaiting_statement'; title: string; detail: string; date: string | null; amountCents: number | null; currency: string };
const plainDate = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
const daysBetween = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);
/** Dated items first (soonest at the top), then values that need a fresh look. Nothing here is estimated. */
export function comingUp(input: { upcoming: ProjectedItem[]; lines: PortfolioLine[]; asOf: string; staleDays?: number }): ComingUpItem[] {
  const stale = input.staleDays ?? STALE_VALUE_DAYS;
  const dated: ComingUpItem[] = input.upcoming.map(u => ({
    id: `up:${u.id}`, kind: u.kind === 'capital_call' ? 'payment_due' : 'money_expected',
    title: u.kind === 'capital_call' ? `Payment expected: ${u.name}` : `Money expected: ${u.name}`,
    detail: u.source === 'fund_records' ? 'Announced by the fund' : 'Entered by you as expected',
    date: u.date, amountCents: u.amountCents, currency: u.currency,
  }));
  dated.sort((a, b) => (a.date ?? '9999').localeCompare(b.date ?? '9999'));
  const checks: ComingUpItem[] = [];
  for (const l of input.lines) {
    if (!l.counted) continue;
    if (l.kind === 'fund' && l.valueCents === null) checks.push({ id: `wait:${l.key}`, kind: 'awaiting_statement', title: `Waiting for a first statement: ${l.name}`, detail: 'Its value appears once the fund publishes a statement', date: null, amountCents: null, currency: l.currency });
    else if (l.kind === 'holding' && l.valueDate && daysBetween(l.valueDate, input.asOf) > stale) checks.push({ id: `stale:${l.key}`, kind: 'value_out_of_date', title: `Update the value: ${l.name}`, detail: `Last valued ${plainDate(l.valueDate)}, more than ${stale} days ago`, date: null, amountCents: null, currency: l.currency });
  }
  return [...dated, ...checks];
}
