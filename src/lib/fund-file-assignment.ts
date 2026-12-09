export type FundFileInvestorChoice = {
  id: string;
  name?: string | null;
  profileName?: string | null;
};

function normalized(value: string | null | undefined) {
  return (value ?? "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function aliasesFor(investor: FundFileInvestorChoice) {
  return [investor.name, investor.profileName]
    .map(normalized)
    .filter((alias) => alias.length >= 6 && alias !== "unnamed investor" && alias !== "investor");
}

function oneMatch(matches: Set<string>) {
  return matches.size === 1 ? ([...matches][0] ?? null) : null;
}

/**
 * Suggest only one unambiguous whole-name match. Staff still confirm the investor;
 * an unclear or missing match never chooses anyone automatically.
 */
export function suggestedInvestorForFile(
  fileName: string | null | undefined,
  investors: readonly FundFileInvestorChoice[],
) {
  const haystack = ` ${normalized(fileName)} `;
  if (!haystack.trim()) return null;
  const matches = new Set<string>();
  for (const investor of investors) {
    if (aliasesFor(investor).some((alias) => haystack.includes(` ${alias} `))) matches.add(investor.id);
  }
  return oneMatch(matches);
}

/** Names read from the document are advisory too; ambiguous matches choose nobody. */
export function suggestedInvestorForDocumentNames(
  documentNames: readonly { name: string }[],
  investors: readonly FundFileInvestorChoice[],
) {
  const names = documentNames.map((entry) => normalized(entry.name)).filter(Boolean);
  const matches = new Set<string>();
  for (const investor of investors) {
    const aliases = aliasesFor(investor);
    if (names.some((name) => aliases.some((alias) => name === alias))) matches.add(investor.id);
  }
  return oneMatch(matches);
}

/** Accept only a real ISO date that is not in the future. */
export function assignmentDocumentDate(value: unknown, today: string) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value) || value > today) return null;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== value) return null;
  return value;
}
