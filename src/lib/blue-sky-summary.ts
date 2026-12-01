/** Pure Blue Sky per-state summary for the fund Compliance tab. Read-only projection. */
import { stateCode } from "@/lib/blue-sky-fees";

export type BlueSkyInvestorInput = { id: string; name: string; region: string | null; amountCents: number; joinedOn: string | null; closedOn: string | null };
export type BlueSkyFilingInput = { state: string | null; status: string; filedOn: string | null; confirmation: string | null };
export type BlueSkyInvestorRow = { id: string; name: string; amountCents: number; joinedOn: string | null; closedOn: string | null; joinedAfterFiling: boolean };
export type BlueSkyStateRow = {
  state: string; investors: number; amountCents: number; firstJoinedOn: string | null; closeDates: string[];
  filing: "filed" | "needed" | "not_needed"; filedOn: string | null; confirmation: string | null; rows: BlueSkyInvestorRow[];
};
export const MISSING_STATE = "State missing";

const d10 = (v: string | null) => (v ? v.slice(0, 10) : null);

export function blueSkySummary(investors: BlueSkyInvestorInput[], filings: BlueSkyFilingInput[]) {
  const filed = new Map<string, { filedOn: string | null; confirmation: string | null; notNeeded: boolean }>();
  for (const f of filings) {
    const c = stateCode(f.state); if (!c) continue;
    const prev = filed.get(c);
    if (f.status === "filed" && (!prev || prev.notNeeded || (f.filedOn ?? "") < (prev.filedOn ?? "9999"))) filed.set(c, { filedOn: d10(f.filedOn), confirmation: f.confirmation, notNeeded: false });
    else if (f.status === "not_required" && !prev) filed.set(c, { filedOn: null, confirmation: null, notNeeded: true });
  }
  const groups = new Map<string, BlueSkyInvestorInput[]>();
  for (const i of investors) { const k = stateCode(i.region) ?? MISSING_STATE; groups.set(k, [...(groups.get(k) ?? []), i]); }
  const states: BlueSkyStateRow[] = [...groups.entries()].map(([state, list]) => {
    const f = filed.get(state);
    const rows = list.map((i) => {
      const joinedOn = d10(i.joinedOn);
      return { id: i.id, name: i.name, amountCents: i.amountCents, joinedOn, closedOn: d10(i.closedOn), joinedAfterFiling: !!(f?.filedOn && joinedOn && joinedOn > f.filedOn) };
    }).sort((a, b) => (a.joinedOn ?? "9999").localeCompare(b.joinedOn ?? "9999"));
    const joined = rows.map((r) => r.joinedOn).filter(Boolean) as string[];
    return {
      state, investors: rows.length, amountCents: rows.reduce((s, r) => s + r.amountCents, 0), firstJoinedOn: joined.sort()[0] ?? null,
      closeDates: [...new Set(rows.map((r) => r.closedOn).filter(Boolean) as string[])].sort(),
      filing: state === MISSING_STATE ? "needed" : f?.notNeeded ? "not_needed" : f ? "filed" : "needed",
      filedOn: f?.filedOn ?? null, confirmation: f?.confirmation ?? null, rows,
    } as BlueSkyStateRow;
  }).sort((a, b) => (a.state === MISSING_STATE ? 1 : b.state === MISSING_STATE ? -1 : a.state.localeCompare(b.state)));
  return { states, totalInvestors: investors.length, totalCents: states.reduce((s, r) => s + r.amountCents, 0) };
}
