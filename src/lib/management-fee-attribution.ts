/** A read-only association with the fund's recorded Manager / GP, never a payment instruction. */
export function fundFeeManagerNames(fundId: string, documentManager: string | null | undefined, team: { offering_id: string; full_name: string | null; team_role: string; removed_at?: string | null }[], accounts: { offering_id: string; name: string | null }[] = []): string[] {
  const recorded = [documentManager, ...team.filter((m) => m.offering_id === fundId && !m.removed_at).map((m) => m.full_name), ...accounts.filter((m) => m.offering_id === fundId).map((m) => m.name)];
  const names = new Map<string, string>();
  for (const value of recorded) {
    const name = value?.trim().replace(/\s+/g, " ");
    if (name && !names.has(name.toLowerCase())) names.set(name.toLowerCase(), name);
  }
  return [...names.values()];
}

export const managementFeeChoices = (category: string | null | undefined, managers: string[], savedNames: string[] = []): string[] => category === "Management fee" ? fundFeeManagerNames("", null, [], [...managers, ...savedNames].map((name) => ({ offering_id: "", name }))) : [];

export function managementFeeRecipient(category: string | null | undefined, manager: string | null | undefined): string | null {
  if (category !== "Management fee") return null;
  const name = manager?.trim();
  return name ? `Fund manager: ${name}` : "Fund manager: name not recorded";
}