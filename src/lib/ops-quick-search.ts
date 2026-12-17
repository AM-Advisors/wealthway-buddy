/** Each word may match a different name field, so full names work too. */
export function peopleSearchFilter(query: string, fields: readonly string[]): string {
  const terms = query
    .replace(/[%,()\\"*_.]/g, " ")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  return terms
    .map((term) => `or(${fields.map((field) => `${field}.ilike.%${term}%`).join(",")})`)
    .join(",");
}

export type PeopleSearchHit = {
  id: string;
  userId: string | null;
  name: string;
  email: string;
  url: string;
  detail: string;
};

/** Deduplicate only explicit account links, never infer identity from an email. */
export function combinePeopleHits(groups: readonly PeopleSearchHit[][]): PeopleSearchHit[] {
  const seen = new Set<string>();
  return groups
    .flat()
    .filter((hit) => {
      const key = hit.userId ? `user:${hit.userId}` : hit.id;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .slice(0, 20);
}
