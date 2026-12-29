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
  /** The set date chosen by or for this investor, if any. */
  choice?: string | null | undefined;
};

export type PayoutGroup = {
  key: string;
  label: string;
  /** ISO date for a set-date group. */
  date?: string;
  /** Shown once above the groups that share a date. */
  heading?: string;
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
    const unpaid = owed.filter((l) => !l.paid);
    // A chosen date the fund has since removed needs a fresh choice.
    const orphaned = unpaid.filter((l) => l.choice && !dates.includes(l.choice));
    const live = unpaid.filter((l) => !orphaned.includes(l));
    // A chosen date holds until it passes; after that the investor moves to the next date.
    const planned = (l: PayoutLine) =>
      l.choice ? upcoming.find((d) => d >= l.choice!) : undefined;
    const overdue = live.filter((l) => l.bankReady && !(l.choice ? planned(l) : next));
    if (overdue.length)
      out.push(group("ready_overdue", "Ready, all set dates have passed", overdue));
    for (const d of upcoming) {
      const here = live.filter((l) => planned(l) === d);
      const parts: [string, string, PayoutLine[]][] = [
        [
          "chosen_ready",
          "Chose this date, ready",
          here.filter((l) => l.choice === d && l.bankReady),
        ],
        [
          "chosen_waiting",
          "Chose this date, waiting on bank details",
          here.filter((l) => l.choice === d && !l.bankReady),
        ],
        ["moved", "Moved from an earlier date", here.filter((l) => l.choice !== d)],
        [
          "default_ready",
          "No choice yet, ready",
          d === next ? live.filter((l) => !l.choice && l.bankReady) : [],
        ],
      ];
      const filled = parts.filter(([, , ls]) => ls.length > 0);
      if (filled.length === 0) {
        out.push({ ...group(`date:${d}:empty`, "No investors yet", [], d), heading: shortDate(d) });
      }
      for (const [k, label, ls] of filled) {
        out.push({ ...group(`date:${d}:${k}`, label, ls, d), heading: shortDate(d) });
      }
    }
    if (orphaned.length) out.push(group("needs_new_date", "Needs a new date", orphaned));
    const noDate = live.filter((l) => !l.bankReady && !planned(l));
    if (noDate.length) out.push(group("waiting", "Waiting on bank details", noDate));
    if (paid.length) out.push(group("paid", "Paid", paid));
    return out;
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
  /** The date chosen by or for this investor. */
  choice?: string | null | undefined;
}): string | null {
  if (input.timing === "as_ready") return "Paid once your bank details are confirmed";
  if (input.timing === "set_dates") {
    const today = input.today.slice(0, 10);
    const all = normalizePayoutDates(input.dates);
    const upcoming = all.filter((d) => d >= today);
    if (input.choice) {
      if (!all.includes(input.choice))
        return "Your date is no longer offered. Choose a new payment date";
      const moved = upcoming.find((d) => d >= input.choice!);
      if (moved === input.choice) return `Your payment date: ${shortDate(moved)}`;
      if (moved) return `Moved to ${shortDate(moved)}, your earlier date passed`;
    }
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

/** Dates an investor may still pick: the fund's own dates, from tomorrow on. */
export function investorDateOptions(input: {
  timing: string | null | undefined;
  dates?: readonly string[] | null | undefined;
  investorsChoose: boolean;
  today: string;
  paid: boolean;
}): string[] {
  if (input.timing !== "set_dates" || !input.investorsChoose || input.paid) return [];
  const today = input.today.slice(0, 10);
  return normalizePayoutDates(input.dates).filter((d) => d > today);
}

/** Dates a fund manager or Harmonious may assign to an unpaid investor: today or later. */
export function teamDateOptions(input: {
  timing: string | null | undefined;
  dates?: readonly string[] | null | undefined;
  today: string;
  paid: boolean;
}): string[] {
  if (input.timing !== "set_dates" || input.paid) return [];
  const today = input.today.slice(0, 10);
  return normalizePayoutDates(input.dates).filter((d) => d >= today);
}

/** Merge one new date into a distribution's set dates without duplicates. */
export function addPayoutDate(
  existing: readonly string[] | null | undefined,
  nextDate: string,
): { dates: string[]; error: string | null } {
  const trimmed = nextDate.trim();
  if (!validDate(trimmed)) return { dates: normalizePayoutDates(existing), error: "Pick a valid date." };
  const current = normalizePayoutDates(existing);
  if (current.includes(trimmed)) return { dates: current, error: "That date is already on this distribution." };
  if (current.length >= MAX_PAYOUT_DATES) {
    return { dates: current, error: `Pick no more than ${MAX_PAYOUT_DATES} payment dates.` };
  }
  return { dates: normalizePayoutDates([...current, trimmed]), error: null };
}

/**
 * Whether a payment date may be chosen for one investor. Choosing a date is a plan
 * only: it never approves or makes a payment.
 */
export function payoutDateChoiceError(input: {
  timing: string | null | undefined;
  dates?: readonly string[] | null | undefined;
  investorsChoose: boolean;
  /** True when the investor is choosing for themselves; false for the fund team. */
  byInvestor: boolean;
  date: string;
  currentChoice?: string | null | undefined;
  today: string;
  paid: boolean;
}): string | null {
  if (input.timing !== "set_dates") return "This distribution is not paid on set dates.";
  if (input.byInvestor && !input.investorsChoose)
    return "Your fund sets the payment date for this distribution.";
  if (input.paid) return "This payment is already recorded, so its date can no longer change.";
  const today = input.today.slice(0, 10);
  if (!normalizePayoutDates(input.dates).includes(input.date))
    return "Pick one of the fund's payment dates.";
  if (input.date < today) return "That date has already passed.";
  if (input.byInvestor) {
    if (input.date === today)
      return "Today's payments are already being prepared. Pick a later date.";
    // An investor may change their date until the day before it.
    if (input.currentChoice === today && normalizePayoutDates(input.dates).includes(today))
      return "Your payment date is today, so it can no longer be changed here.";
  }
  return null;
}

export const formatPayoutDate = shortDate;
