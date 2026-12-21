import { describe, expect, it } from 'vitest';
import { ADD_CHOICES, comingUp, groupLabelFor, netWorth, ownedGroups } from './what-i-own';
import { WEALTH_ASSET_CLASSES } from './wealth-services';
import { ASSET_CLASS_LABELS, type PortfolioLine } from './wealth-portfolio-model';

const line = (o: Partial<PortfolioLine>): PortfolioLine => ({ key: 'k', kind: 'holding', name: 'Item', holder: 'You', assetClass: 'cash', sector: 'Not recorded', geography: 'Not recorded', currency: 'USD', grossValueCents: 100, sharePct: 1, valueCents: 100, costCents: null, valueDate: '2026-12-01', source: 'manual', counted: true, excludedReason: null, holdingId: 'h', positionId: null, observationId: 'o', holderEntityId: null, representsEntityId: null, ...o });

describe('what I own', () => {
  it('offers only kinds the records accept, each with a label', () => {
    for (const c of ADD_CHOICES) if (c.form === 'holding') {
      expect(WEALTH_ASSET_CLASSES).toContain(c.assetClass);
      expect(ASSET_CLASS_LABELS[c.assetClass]).toBeTruthy();
    }
    expect(ADD_CHOICES.map(c => c.key)).toEqual(expect.arrayContaining(['property', 'bank', 'retirement', 'investment', 'business', 'vehicle', 'collectibles', 'insurance', 'debt', 'receivable']));
  });

  it('groups items in everyday words and adds only counted values per currency', () => {
    const groups = ownedGroups([
      line({ key: 'a', assetClass: 'real_estate', valueCents: 50_000_000 }),
      line({ key: 'b', assetClass: 'real_estate', valueCents: 20_000_000, counted: false }),
      line({ key: 'c', assetClass: 'real_estate', valueCents: null }),
      line({ key: 'd', assetClass: 'cash', currency: 'EUR', valueCents: 1_000 }),
      line({ key: 'e', assetClass: 'something_new', valueCents: 5 }),
    ]);
    expect(groups.map(g => g.label)).toEqual(['Homes and property', 'Cash and bank accounts', 'Other']);
    expect(groups[0]?.items).toHaveLength(3);
    expect(groups[0]?.totals).toEqual([{ currency: 'USD', valueCents: 50_000_000, missing: 1 }]);
    expect(groups[1]?.totals).toEqual([{ currency: 'EUR', valueCents: 1_000, missing: 0 }]);
    expect(groupLabelFor('fixed_income')).toBe('Stocks, bonds and brokerage');
  });

  it('net worth is owned less owed and never mixes currencies', () => {
    const rows = netWorth(
      [{ currency: 'USD', valueCents: 100_000_00, missingValues: 1 }, { currency: 'EUR', valueCents: 5_000_00, missingValues: 0 }],
      [{ currency: 'USD', amount_cents: 40_000_00 }, { currency: 'USD', amount_cents: 10_000_00 }, { currency: 'GBP', amount_cents: 700_00 }],
    );
    expect(rows).toEqual([
      { currency: 'EUR', ownCents: 5_000_00, oweCents: 0, netCents: 5_000_00, missingValues: 0 },
      { currency: 'GBP', ownCents: 0, oweCents: 700_00, netCents: -700_00, missingValues: 0 },
      { currency: 'USD', ownCents: 100_000_00, oweCents: 50_000_00, netCents: 50_000_00, missingValues: 1 },
    ]);
  });

  it('coming up lists dated items soonest first, then values older than 120 days and funds awaiting a statement', () => {
    const items = comingUp({
      asOf: '2026-12-21',
      upcoming: [
        { id: 'late', kind: 'distribution', name: 'Fund B', currency: 'USD', amountCents: 500, date: '2027-03-01', source: 'manual' },
        { id: 'soon', kind: 'capital_call', name: 'Fund A', currency: 'USD', amountCents: 900, date: '2027-01-15', source: 'fund_records' },
        { id: 'undated', kind: 'capital_call', name: 'Fund C', currency: 'USD', amountCents: null, date: null, source: 'manual' },
      ],
      lines: [
        line({ key: 'old', name: 'Lake house', valueDate: '2026-08-22' }),
        line({ key: 'edge', name: 'Boat', valueDate: '2026-08-23' }),
        line({ key: 'fund', kind: 'fund', name: 'New Fund', valueCents: null, valueDate: null }),
        line({ key: 'skipped', name: 'Not counted', valueDate: '2020-01-01', counted: false }),
      ],
    });
    expect(items.map(i => i.id)).toEqual(['up:soon', 'up:late', 'up:undated', 'stale:old', 'wait:fund']);
    expect(items[0]).toMatchObject({ kind: 'payment_due', detail: 'Announced by the fund', amountCents: 900 });
    expect(items[1]?.kind).toBe('money_expected');
  });
});
