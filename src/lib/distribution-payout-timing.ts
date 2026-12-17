/**
 * When a distribution's payments should go out, as chosen by the fund manager.
 * A schedule for people to follow: nothing here sends, approves or moves money.
 */
export const PAYOUT_TIMINGS = ["as_ready", "set_dates", "other"] as const;
export type PayoutTiming = (typeof PAYOUT_TIMINGS)[number];

export const PAYOUT_TIMING_LABELS: Record<PayoutTiming, string> = {
  as_ready: "As each investor is ready",
  set_dates: "On set dates",
  other: "Other",
};

export const PAYOUT_TIMING_HELP: Record<PayoutTiming, string> = {
  as_ready:
    "Each investor is paid once their bank details are received and confirmed, without waiting for the others.",
  set_dates:
    "Investors who are ready by a date are paid on that date. Anyone not ready moves to the next date.",
  other: "Write the instruction the payments team should follow.",
};

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const validDate = (d: string) => ISO.test(d) && !Number.isNaN(Date.parse(`${d}T00:00:00Z`));

export function isPayoutTiming(v: unknown): v is PayoutTiming {
  return typeof v === "string" && (PAYOUT_TIMINGS as readonly string[]).includes(v);
}

/** Valid dates only, once each, earliest first. */
export function normalizePayoutDates(
  dates: readonly (string | null | undefined)[] | null | undefined,
): string[] {
  return [
    ...new Set((dates ?? []).filter((d): d is string => typeof d === "string" && validDate(d))),
  ].sort();
}

export const MAX_PAYOUT_DATES = 24;

export function payoutTimingError(input: {
  timing: string | null | undefined;
  dates?: readonly string[] | null | undefined;
  note?: string | null | undefined;
}): string | null {
  if (!isPayoutTiming(input.timing)) return "Choose when payments should go out.";
  if (input.timing === "set_dates") {
    const raw = input.dates ?? [];
    if (raw.some((d) => !validDate(d))) return "Each payment date must be a valid date.";
    const dates = normalizePayoutDates(raw);
    if (dates.length === 0) return "Pick at least one payment date.";
    if (dates.length > MAX_PAYOUT_DATES)
      return `Pick no more than ${MAX_PAYOUT_DATES} payment dates.`;
  }
  if (input.timing === "other" && (input.note ?? "").trim().length < 5) {
    return "Describe when payments should go out.";
  }
  return null;
}

/** What is stored for a valid choice: dates only for set dates, a note only for other. */
export function payoutTimingValues(input: {
  timing: PayoutTiming;
  dates?: readonly string[] | null | undefined;
  note?: string | null | undefined;
}) {
  const dates = input.timing === "set_dates" ? normalizePayoutDates(input.dates) : [];
  return {
    timing: input.timing,
    dates,
    note: input.timing === "other" ? (input.note ?? "").trim() : null,
    /** Earliest chosen date, kept as the single planned date older screens read. */
    plannedDate: dates[0] ?? null,
  };
}

export type PayoutLine = {
  id: string;
  /** Cash this investor is owed, after withholding. Lines with none are left out. */
  netCents: number;
  /** Bank details are on file and confirmed. */
  bankReady: boolean;
  /** A bank transfer has been recorded for this investor. */
  paid: boolean;
};

export type PayoutGroup = {
  key: string;
  label: string;
  /** ISO date for a set-date group. */
  date?: string;
  lineIds: string[];
  totalCents: number;
};

const shortDate = (d: string) =>
  new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });

/**
 * Sort unpaid investors into what to do next. Being in a "ready" group means bank
 * details are confirmed; recording a payment still passes every existing check.
 */
export function payoutGroups(input: {
  timing: string | null | undefined;
  dates?: readonly string[] | null | undefined;
  today: string;
  /** The distribution has its approval; before that nothing can be paid. */
  approved: boolean;
  lines: readonly PayoutLine[];
}): PayoutGroup[] {
  const owed = input.lines.filter((l) => l.netCents > 0);
  const group = (
    key: string,
    label: string,
    ls: readonly PayoutLine[],
    date?: string,
  ): PayoutGroup => ({
    key,
    label,
    ...(date ? { date } : {}),
    lineIds: ls.map((l) => l.id),
    totalCents: ls.reduce((s, l) => s + l.netCents, 0),
  });
  const paid = owed.filter((l) => l.paid);
  const ready = owed.filter((l) => !l.paid && l.bankReady);
  const waiting = owed.filter((l) => !l.paid && !l.bankReady);
  const readyLabel = input.approved
    ? "Ready to pay now"
    : "Bank details confirmed, waiting on approval";
  const out: PayoutGroup[] = [];

  if (input.timing === "set_dates") {
    const dates = normalizePayoutDates(input.dates);
    const today = input.today.slice(0, 10);
    const upcoming = dates.filter((d) => d >= today);
    const next = upcoming[0];
    if (!next && ready.length)
      out.push(group("ready_overdue", "Ready, all set dates have passed", ready));
    for (const d of upcoming)
      out.push(group(`date:${d}`, `${shortDate(d)}: ready`, d === next ? ready : [], d));
  } else if (ready.length || input.timing === "as_ready") {
    out.push(
      group("ready", input.timing === "as_ready" ? readyLabel : "Bank details confirmed", ready),
    );
  }
  if (waiting.length) out.push(group("waiting", "Waiting on bank details", waiting));
  if (paid.length) out.push(group("paid", "Paid", paid));
  return out;
}

/** Plain words for the people preparing and approving. */
export function payoutTimingSummary(input: {
  timing: string | null | undefined;
  dates?: readonly string[] | null | undefined;
  note?: string | null | undefined;
  plannedDate?: string | null | undefined;
}): string {
  if (input.timing === "as_ready") return "As each investor's bank details are confirmed";
  if (input.timing === "set_dates") {
    const dates = normalizePayoutDates(input.dates);
    return dates.length ? dates.map(shortDate).join(", ") : "Dates to be chosen";
  }
  if (input.timing === "other") return (input.note ?? "").trim() || "Other";
  return input.plannedDate ? shortDate(input.plannedDate) : "Timing not chosen";
}

/** What an investor reads. The manager's written instruction is never shown to investors. */
export function investorTimingLabel(input: {
  timing: string | null | undefined;
  dates?: readonly string[] | null | undefined;
  today: string;
  plannedDate?: string | null | undefined;
}): string | null {
  if (input.timing === "as_ready") return "Paid once your bank details are confirmed";
  if (input.timing === "set_dates") {
    const today = input.today.slice(0, 10);
    const upcoming = normalizePayoutDates(input.dates).filter((d) => d >= today);
    if (!upcoming.length) return "Timing to be confirmed by your fund";
    return `Planned for ${upcoming.map(shortDate).join(" or ")}`;
  }
  if (input.timing === "other") return "Timing to be confirmed by your fund";
  return input.plannedDate ? `Planned for ${shortDate(input.plannedDate)}` : null;
}

/** Statuses after which the timing is history and can no longer be changed. */
export function payoutTimingLockedReason(status: string): string | null {
  if (status === "completed")
    return "Every payment is recorded, so the timing can no longer change.";
  if (status === "cancelled" || status === "superseded")
    return "This distribution is no longer active.";
  return null;
}
