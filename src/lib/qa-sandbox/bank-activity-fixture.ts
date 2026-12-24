import { bankAssignmentFromTag, bankAssignmentProblem, bankAssignmentCount } from "@/lib/bank-line-assignment";
import { fundMoneyNamesModel } from "@/lib/fund-money-names";
import { bankActivitySummary, bankAssignmentSuggestions, unfinishedBankMatches, suggestionFingerprint, validateSuggestionApproval, type SuggestionApproval, resolveVendorName } from "@/lib/bank-activity-model";
import { STATEMENT_CATEGORIES } from "@/lib/fund-books-model";

export const QA_BANK_ACTIVITY_FNS = ["fundBooksFn", "categorizeTransactionFn", "categorizeTransactionsFn", "setTransactionVendorFn", "tagTransactionFn", "assignBankLineFn", "bankAssignmentConflictsFn", "bankSuggestionsFn", "bankCompletionMatchesFn", "approveBankSuggestionsFn"] as const;

/** Invented bank lines only. Calls never reach the real backend. */
export function createQaBankActivity() {
  const line = (id: string, posted_on: string, name: string, cents: number, direction: "in" | "out", category: string | null, tag: { onboarding_id?: string | null; asset_label?: string | null; vendor_name?: string | null } | null = null) =>
    ({ id, posted_on, name, description: "From statement Fictional.pdf", amount_cents: direction === "in" ? cents : -cents, direction, books: category ? { id: `e-${id}`, category } : null, tag, countedOnboardingId: null as string | null, earlierImportedReceipt: false });
  return {
    managerName: "Example GP LLC",
    managers: ["Example GP LLC", "Casey Example"],
    transactions: [
      line("qa-bank-1", "2026-03-04", "WIRE FEE 0031", 2500, "out", "Wire transfer fee", { vendor_name: "Fictional Bank" }),
      line("qa-bank-2", "2026-03-02", "ORIG CO NAME:EXAMPLE LAW LLP", 480000, "out", null),
      line("qa-bank-3", "2026-02-18", "WIRE IN EXAMPLE INVESTOR ONE", 25000000, "in", "Capital contribution", { onboarding_id: "qa-investor-1" }),
      line("qa-bank-4", "2026-02-10", "WIRE FEE 0031", 2500, "out", null),
      line("qa-bank-5", "2026-01-22", "PURCHASE EXAMPLE HOLDINGS", 12000000, "out", "Investment purchase", { asset_label: "Example Holdings" }),
      line("qa-bank-6", "2026-01-09", "WIRE IN EXAMPLE INVESTOR TWO", 10000000, "in", null),
      line("qa-bank-7", "2026-01-08", "WIRE IN EXAMPLE INVESTOR ONE", 5000000, "in", null),
      line("qa-bank-8", "2026-01-07", "PURCHASE EXAMPLE HOLDINGS", 2500000, "out", null),
      line("qa-bank-9", "2026-01-06", "ORIG CO NAME:EXAMPLE LAW LLP", 200000, "out", null, { vendor_name: "Example Legal" }),
      line("qa-management-fee", "2026-03-05", "RECORDED MANAGEMENT FEE", 150000, "out", "Management fee"),
      line("qa-conflict", "2026-03-06", "LEGACY MULTIPLE ASSIGNMENTS", 12300, "out", "Other expense", { vendor_name: "Legacy Vendor", asset_label: "Example Holdings" }),
      // Labelled to an investor whose money was recorded before wires were matched: shows Needs review.
      { ...line("qa-bank-earlier", "2026-01-04", "WIRE IN EXAMPLE INVESTOR TWO", 6000000, "in", "Capital contribution", { onboarding_id: "qa-investor-2" }), earlierImportedReceipt: true },
      line("qa-bank-10", "2026-01-05", "ORIG CO NAME:EXAMPLE LAW LLP", 300000, "out", null, { vendor_name: "Example Counsel" }),
    ],
    investors: [{ id: "qa-investor-1", name: "Example Investor One" }, { id: "qa-investor-2", name: "Example Investor Two" }, { id: "qa-entity", name: "Example Holdings LLC", contactName: "Casey Example" }, { id: "qa-trust", name: "Example Family Trust", contactName: "Casey Example" }],
    assets: ["Example Holdings", "Sample Ventures"],
    vendors: ["Fictional Bank"],
    // Names saved in the fictional Statement review, so both test screens offer one list.
    statementVendors: [] as string[],
    statementFeeNames: [] as string[],
    repeatCosts: [] as unknown[],
  };
}
export type QaBankActivity = ReturnType<typeof createQaBankActivity>;

/** The same shared-names rule the real screens use, over fictional records only. */
export function qaMoneyNames(state: QaBankActivity) {
  return fundMoneyNamesModel({
    documentManager: state.managerName, recordedManagers: state.managers,
    feeLines: [...state.transactions.map((t) => ({ category: t.books?.category ?? null, vendor: t.tag?.vendor_name ?? null })), ...state.statementFeeNames.map((vendor) => ({ category: "Management fee", vendor }))],
    vendorSources: [...state.vendors, ...state.transactions.map((t) => t.tag?.vendor_name ?? null), ...state.statementVendors],
  });
}

export function handleQaBankActivityCall(fnName: string, data: any, role: "staff" | "manager", state: QaBankActivity): unknown {
  const find = (id: string) => { const row = state.transactions.find((t) => t.id === id); if (!row) throw new Error("That bank transaction is not in this fund."); return row; };
  const category = (id: string, value: string | null) => {
    if (value && !STATEMENT_CATEGORIES.includes(value)) throw new Error("Pick a category from the list.");
    find(id).books = value ? { id: `e-${id}`, category: value } : null;
  };
  switch (fnName) {
    case "bankCompletionMatchesFn": { const matches = unfinishedBankMatches(find(data.sourceId), state.transactions); return { ids: matches.slice(0, 20).map((row) => row.id), total: matches.length }; }
    case "bankAssignmentConflictsFn": return structuredClone(state.transactions.filter((row) => bankAssignmentCount(bankAssignmentFromTag(row.tag)) > 1 && (!data.after || row.id > data.after)).sort((a,b) => a.id.localeCompare(b.id)).slice(0,50));
    case "bankSuggestionsFn": return data.ids.map((id: string) => { const row = find(id); return structuredClone({ row, fingerprint: suggestionFingerprint(row), suggestions: bankAssignmentSuggestions(row, state.transactions) }); });
    case "approveBankSuggestionsFn": {
      if (!data.bulk && data.approvals.length !== 1) throw new Error("Review each bank line once.");
      const refused = new Map<string, string>();
      for (const approval of data.approvals as SuggestionApproval[]) { const problem = validateSuggestionApproval(find(approval.id), state.transactions, approval); if (problem && !data.bulk) throw new Error(problem); if (problem) refused.set(approval.id, problem); }
      return { outcomes: data.approvals.map((approval: SuggestionApproval) => {
        if (refused.has(approval.id)) return { id: approval.id, saved: false, funding: "unchanged", note: refused.get(approval.id)! };
        const row = find(approval.id); const values = approval.values;
        if (values.vendor) { row.tag = { onboarding_id: null, asset_label: null, vendor_name: values.vendor }; if (!state.vendors.includes(values.vendor)) state.vendors.push(values.vendor); }
        if (values.category) category(row.id, values.category);
        if (values.asset) row.tag = { onboarding_id: null, vendor_name: null, asset_label: values.asset };
        if (values.investor) row.tag = { vendor_name: null, asset_label: null, onboarding_id: values.investor };
        const counted = !!values.investor && role === "staff" && row.direction === "in";
        if (counted) row.countedOnboardingId = values.investor!;
        return { id: row.id, saved: true, funding: counted ? "counted" : "label_only", note: null };
      }) };
    }
    case "fundBooksFn": return { ...structuredClone(state), ...qaMoneyNames(state), summary: bankActivitySummary(state.transactions), canCountFunding: role === "staff" };
    case "categorizeTransactionFn": category(String(data.bankTransactionId), data.category ?? null); return { ok: true };
    case "categorizeTransactionsFn": for (const id of data.bankTransactionIds as string[]) category(id, data.category ?? null); return { ok: true, count: data.bankTransactionIds.length };
    case "setTransactionVendorFn": {
      const name = resolveVendorName(data.vendor, qaMoneyNames(state).vendors);
      let skipped = 0; let count = 0;
      for (const id of data.bankTransactionIds as string[]) { const row = find(id);
        if (data.bankTransactionIds.length > 1 && (row.countedOnboardingId || row.tag?.onboarding_id || (row.tag?.asset_label && row.tag.asset_label !== row.tag.vendor_name))) { skipped++; continue; }
        if (row.countedOnboardingId) throw new Error("This wire already counts toward an investor's funding.");
        row.tag = { onboarding_id: null, asset_label: null, vendor_name: name }; count++;
      }
      if (name && !state.vendors.includes(name)) state.vendors = [...state.vendors, name].sort();
      return { ok: true, vendor: name, count, skipped };
    }
    default: {
      if (fnName === "assignBankLineFn") {
        data = { ...data, onboardingId: data.investor, assetLabel: data.asset };
        const row = find(String(data.bankTransactionId));
        if (data.expected && JSON.stringify(bankAssignmentFromTag(row.tag)) !== JSON.stringify(data.expected)) throw new Error("This line changed. Refresh before saving.");
        const problem = bankAssignmentProblem({ investor: data.investor, asset: null, label: data.asset, vendor: data.vendor }, row.countedOnboardingId);
        if (problem) throw new Error(problem);
        if (data.vendor) { row.tag = { onboarding_id: null, asset_label: null, vendor_name: data.vendor }; return { ok: true, funding: "label_only", note: null }; }
      }
      if (data.onboardingId && data.assetLabel) throw new Error("Choose one vendor, investor or asset.");
      const row = find(String(data.bankTransactionId));
      if (row.countedOnboardingId && row.countedOnboardingId !== data.onboardingId) throw new Error("This wire already counts toward an investor's funding, so the investor can't be changed here.");
      row.tag = { vendor_name: null, onboarding_id: data.onboardingId ?? null, asset_label: data.assetLabel ?? null };
      // Only the fictional staff role counts an incoming wire; a manager's pick stays a label.
      if (role !== "staff" || !data.onboardingId || row.direction !== "in") return { ok: true, funding: row.countedOnboardingId ? "already_counted" : "label_only", note: null };
      row.countedOnboardingId = data.onboardingId;
      return { ok: true, funding: "counted", note: null };
    }
  }
}
