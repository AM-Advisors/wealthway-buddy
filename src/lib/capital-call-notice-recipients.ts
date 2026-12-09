/** Who gets the investor capital call notice email, and who is copied. Pure so it can be tested. */

export type NoticeLine = { id: string; participating?: boolean | null; called_cents?: number | null; fee_cents?: number | null; total_due_cents?: number | null; investor_user_id?: string | null };

export function lineDueCents(line: NoticeLine): number {
  return Number(line.total_due_cents ?? Number(line.called_cents ?? 0) + Number(line.fee_cents ?? 0));
}

/** Only included investors with something to pay and a linked account get the email. */
export function noticeLines<T extends NoticeLine>(lines: T[]): T[] {
  return lines.filter((l) => l.participating !== false && lineDueCents(l) > 0 && !!l.investor_user_id);
}

/** Fund managers copied on each investor email: unique, never Harmonious staff, never the investor themself. */
export function noticeCc(managerEmails: (string | null | undefined)[], investorEmail: string): string[] {
  const me = investorEmail.trim().toLowerCase();
  const out = new Set<string>();
  for (const raw of managerEmails) {
    const e = String(raw ?? "").trim().toLowerCase();
    if (!e || e === me || e.endsWith("@harmonious.co")) continue;
    out.add(e);
  }
  return [...out];
}
