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
    const aliases = [investor.name, investor.profileName]
      .map(normalized)
      .filter((alias) => alias.length >= 6 && alias !== "unnamed investor" && alias !== "investor");
    if (aliases.some((alias) => haystack.includes(` ${alias} `))) matches.add(investor.id);
  }
  return matches.size === 1 ? ([...matches][0] ?? null) : null;
}
