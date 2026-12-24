// Fictional data for checking "Add an asset from its agreement". Nothing is read, uploaded or saved anywhere.
import { assetBankTotals, intakeAsset, normalizeAssetIntake, possibleDuplicates } from "@/lib/asset-intake";

const block = (message: string) => { const error = new Error(message); error.name = "QaBlockedError"; return error; };
export const QA_ASSET_INTAKE_FNS = ["readAssetAgreementFn", "saveAssetWithAgreementFn", "assetConnectionsFn", "assetBankActivityFn", "fundK1ReportsFn"] as const;

type QaAsset = { id: string; asset_name: string; issuer_name: string; asset_class: string; instrument: string | null; acquisition_date: string | null; cost_basis_cents: number; ownership_pct: number | null; status: string; latestValueCents: number | null; latestValueDate: string | null; pendingMark: null; documents: string[]; bank: { amountCents: number; direction: "in" | "out" }[] };

export function createQaAssetIntake() {
  const assets: QaAsset[] = [{ id: "qa-intake-asset-1", asset_name: "Example Robotics Co.", issuer_name: "Example Robotics Co.", asset_class: "private_preferred", instrument: "Preferred shares", acquisition_date: "2026-01-15", cost_basis_cents: 12000000, ownership_pct: null, status: "active", latestValueCents: null, latestValueDate: null, pendingMark: null, documents: [], bank: [{ amountCents: -12000000, direction: "out" }] }];
  return { assets, reads: 0, waiting: [{ source: "proposed" as const, id: "qa-proposed-1", assetName: "Invented Solar Holdings", issuerName: "Invented Solar Holdings LLC", type: "spv_interest", costCents: 5000000, quantity: null, date: null, agreementName: "fictional-solar-purchase.pdf" }] };
}
export type QaAssetIntake = ReturnType<typeof createQaAssetIntake>;

const field = (value: string | null, source: string | null = null) => ({ value, source });

export function handleQaAssetIntakeCall(fnName: string, data: any, fundId: string, state: QaAssetIntake): unknown {
  if (fnName === "fundK1ReportsFn") return { staff: true, reports: [] };
  if (data?.fundId !== fundId) throw block("Only the fictional fund is available.");
  const known = () => state.assets.map((a) => ({ id: a.id, assetName: a.asset_name, issuerName: a.issuer_name }));
  if (fnName === "assetConnectionsFn") {
    return {
      write: true,
      byAsset: Object.fromEntries(state.assets.map((a) => [a.id, { documents: a.documents.length, hasAgreement: a.documents.includes("purchase_agreement"), bank: assetBankTotals(a.bank) }])),
      waiting: state.waiting,
      unconnectedBankLabels: [],
      qaAssets: state.assets,
    };
  }
  if (fnName === "assetBankActivityFn") return { allowed: true, lines: [], totals: assetBankTotals([]) };
  if (fnName === "readAssetAgreementFn") {
    state.reads += 1;
    const name = String(data.fileName ?? "").toLowerCase();
    if (name.endsWith(".doc")) return { read: false, reason: "Save this older Office file as a PDF or a newer Word, Excel or PowerPoint file, then read the new copy.", duplicates: [] };
    const robotics = name.includes("robotics");
    const reading = normalizeAssetIntake({
      assetName: field(robotics ? "Example Robotics Co. Series B" : "Northwind Labs Series A", "p. 1"),
      issuerName: field(robotics ? "Example Robotics Co." : "Northwind Labs, Inc.", "p. 1"),
      assetClass: field("private_preferred", "p. 2"),
      instrument: field(robotics ? "Series B Preferred Stock" : "Series A Preferred Stock", "p. 2"),
      acquisitionDate: field(robotics ? "2026-01-15" : "2026-03-02", "p. 9"),
      cost: field(robotics ? "120000" : "250,000.00", "p. 3"),
      quantity: field(null),
      ownershipPct: field(null),
      documentKind: "purchase_agreement",
      reviewPoints: [{ text: "The signature page for the company is blank in this copy.", source: "p. 9" }],
    });
    return { read: true, reading, duplicates: possibleDuplicates({ assetName: reading.values.assetName ?? "", issuerName: reading.values.issuerName ?? "" }, known()) };
  }
  if (fnName === "saveAssetWithAgreementFn") {
    const kinds = ((data.files ?? []) as { kind: string }[]).map((f) => f.kind);
    if (data.existingAssetId) {
      const asset = state.assets.find((a) => a.id === data.existingAssetId);
      if (!asset) throw new Error("That asset isn't in this fund.");
      if (!kinds.length) throw new Error("Add the agreement to file on this asset.");
      asset.documents.push(...kinds);
      return { assetId: asset.id, created: false, documents: kinds.length };
    }
    const checked = intakeAsset(data.form);
    if (!checked.ok) throw new Error(`Still needed: ${checked.missing.join(", ")}.`);
    const waiting = data.proposedId ? state.waiting.find((w) => w.id === data.proposedId) : null;
    if (data.proposedId && !waiting) throw new Error("That proposed asset isn't in this fund.");
    if (waiting?.agreementName && !kinds.includes("purchase_agreement")) kinds.push("purchase_agreement");
    const a = checked.asset;
    const id = `qa-intake-asset-${state.assets.length + 1}`;
    state.assets.push({ id, asset_name: a.assetName, issuer_name: a.issuerName, asset_class: a.assetClass, instrument: a.instrument, acquisition_date: a.acquisitionDate, cost_basis_cents: a.costCents, ownership_pct: a.ownershipPct, status: "active", latestValueCents: null, latestValueDate: null, pendingMark: null, documents: kinds, bank: [] });
    if (waiting) state.waiting = state.waiting.filter((w) => w.id !== waiting.id);
    return { assetId: id, created: true, documents: kinds.length };
  }
  throw block("This fictional asset action is not modeled.");
}
