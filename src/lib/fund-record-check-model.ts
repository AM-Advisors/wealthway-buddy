/**
 * Fund record check: one read-only comparison of what is recorded for each investor in a fund.
 * Pure rules only. It reports where records disagree (step shown, money, bank lines, identity,
 * investor type, distribution) and what is still open. It never changes, approves or sends anything.
 */
import { alignedName } from "@/lib/distribution-alignment";

export type CheckInvestment = {
  onboardingId: string;
  name: string;
  profileType: string | null;
  stage: string;
  fundedCents: number;
  requestedCents: number | null;
  commitmentCents: number | null;
  hasLogin: boolean;
  hasEmail: boolean;
  hasSignedPaper: boolean;
  identityApproved: boolean;
  screeningApproved: boolean;
  /** An approved identity check exists under the investor's own login. */
  loginCheckApproved: boolean;
  typeConfirmed: boolean;
  taxIdType: string | null;
  trustRegistered: boolean | null;
  coupleMode: string | null;
  jointOwners: number;
  companyChecks: number;
  /** Total of bank lines matched to this investment, or null when none is matched. */
  bankMatchedCents: number | null;
  todoRefreshedAt: string | null;
  blocks: string[];
  openItems: string[];
  /** This investor's line on the fund's current distribution, when there is one. */
  distribution: { basisCents: number; grossCents: number; name?: string | null; signInNotCarried?: boolean } | null;
  /** The name on this person's approved ID, when one is on file. */
  verifiedName?: string | null;
};

export type CheckGroupKey =
  | "distribution_basis" | "distribution_name" | "distribution_sign_in" | "blocked" | "amount_differs" | "bank_missing" | "bank_differs" | "identity_not_counted"
  | "type_unclear" | "couple_incomplete" | "trust_unanswered" | "company_not_checked" | "step_behind" | "todo_stale"
  | "no_signed_paper" | "no_login" | "no_email";

export type CheckGroup = { key: CheckGroupKey; title: string; explain: string; kind: "misaligned" | "missing"; items: { onboardingId: string; name: string; detail: string }[] };

const usd = (cents: number) => `$${Math.round(cents / 100).toLocaleString("en-US")}`;
const COMPANY_TYPES = new Set(["llc", "corporation", "partnership", "family_office", "foundation", "other_entity"]);
const SETTLED_STAGES = new Set(["funded", "accepted", "closed"]);
export const TODO_STALE_MS = 2 * 24 * 3_600_000;

const GROUPS: { key: CheckGroupKey; title: string; explain: string; kind: "misaligned" | "missing" }[] = [
  { key: "distribution_basis", kind: "misaligned", title: "Distribution amount does not match money received", explain: "The current distribution is calculated on a different amount than this investment shows as received." },
  { key: "distribution_sign_in", kind: "misaligned", title: "Distribution line saved before the investor's sign-in", explain: "The investor now has an account, but the distribution line was recorded without it. Screens read the current account; the saved line can be updated." },
  { key: "distribution_name", kind: "misaligned", title: "Distribution name differs from the approved ID", explain: "The name saved on the current distribution is not the name on this investor's approved ID. Screens show the ID name; the saved name is kept as history." },
  { key: "blocked", kind: "misaligned", title: "Blocked", explain: "An open issue is stopping this investment until a person resolves it." },
  { key: "amount_differs", kind: "misaligned", title: "First amount differs from money received", explain: "The amount first entered is not the amount received. The commitment is the amount that counts." },
  { key: "bank_missing", kind: "misaligned", title: "Money received with no bank line", explain: "Money shows as received but no bank line is attached as proof." },
  { key: "bank_differs", kind: "misaligned", title: "Bank lines add up to a different amount", explain: "The attached bank lines do not add up to the amount shown as received." },
  { key: "identity_not_counted", kind: "misaligned", title: "Completed identity check not counted", explain: "An approved identity check exists under this investor's login but is not reflected on the investor record." },
  { key: "type_unclear", kind: "misaligned", title: "Investor type not confirmed", explain: "Recorded as \"Other entity\". A person should confirm what kind of investor this is." },
  { key: "couple_incomplete", kind: "misaligned", title: "Joint account needs a look", explain: "A joint account with no second person, or a joint account named for one person." },
  { key: "trust_unanswered", kind: "misaligned", title: "Trust questions not answered", explain: "No answer yet on whether the trust uses a personal tax number or its own, or whether it is registered." },
  { key: "company_not_checked", kind: "misaligned", title: "Company with no company check", explain: "No company lookup or company check is on file." },
  { key: "step_behind", kind: "misaligned", title: "Step shown is behind the money", explain: "Money is received but the investment still sits on an earlier step." },
  { key: "todo_stale", kind: "misaligned", title: "To-do list out of date", explain: "The saved to-do list is more than two days old, so screens may disagree." },
  { key: "no_signed_paper", kind: "missing", title: "No signed subscription paper", explain: "No signed subscription agreement is on file." },
  { key: "no_login", kind: "missing", title: "No login yet", explain: "The investor has not created or connected an account." },
  { key: "no_email", kind: "missing", title: "No email address", explain: "No email address is recorded, so nothing can be sent." },
];

function looksLikeOnePerson(name: string) {
  return !/(\s&\s|\band\b|\bor\b|\/|jtwros|joint)/i.test(name);
}

/** Every finding for one investment, as [group, detail] pairs. */
export function findingsFor(i: CheckInvestment, nowMs: number): [CheckGroupKey, string][] {
  const out: [CheckGroupKey, string][] = [];
  const funded = i.fundedCents > 0;
  if (i.distribution && i.distribution.basisCents !== i.fundedCents) out.push(["distribution_basis", `Distribution uses ${usd(i.distribution.basisCents)} (pays ${usd(i.distribution.grossCents)}); money received is ${usd(i.fundedCents)}.`]);
  if (i.distribution?.name) {
    const shown = alignedName(i.distribution.name, i.verifiedName, i.profileType);
    if (shown.accountName) out.push(["distribution_name", `Distribution says "${shown.accountName}"; approved ID says "${shown.name}".`]);
  }
  if (i.distribution?.signInNotCarried) out.push(["distribution_sign_in", "The investment has a sign-in that the saved distribution line does not carry."]);
  for (const b of i.blocks) out.push(["blocked", b]);
  if (funded && i.requestedCents !== null && i.requestedCents !== i.fundedCents) {
    out.push(["amount_differs", `First amount ${usd(i.requestedCents)}, commitment ${i.commitmentCents === null ? "not recorded" : usd(i.commitmentCents)}, received ${usd(i.fundedCents)}.`]);
  }
  if (funded && i.bankMatchedCents === null) out.push(["bank_missing", `${usd(i.fundedCents)} received, no bank line attached.`]);
  if (funded && i.bankMatchedCents !== null && i.bankMatchedCents !== i.fundedCents) out.push(["bank_differs", `Bank lines total ${usd(i.bankMatchedCents)}; received shows ${usd(i.fundedCents)}.`]);
  if (i.loginCheckApproved && !i.identityApproved) out.push(["identity_not_counted", "Approved check on the login; investor record still shows identity as not done."]);
  if (i.profileType === "other_entity" && !i.typeConfirmed) out.push(["type_unclear", "Recorded as Other entity."]);
  if (i.profileType === "joint") {
    if (looksLikeOnePerson(i.name)) out.push(["couple_incomplete", "Recorded as a joint account but named for one person."]);
    else if (i.jointOwners === 0) out.push(["couple_incomplete", "The second person has not been added."]);
  }
  if (i.profileType === "trust" && (!i.taxIdType || (i.taxIdType === "ein" && i.trustRegistered === null))) out.push(["trust_unanswered", !i.taxIdType ? "No answer on personal tax number or its own." : "No answer on whether the trust is registered."]);
  if (i.profileType && COMPANY_TYPES.has(i.profileType) && i.companyChecks === 0) out.push(["company_not_checked", "No company lookup on file."]);
  if (funded && !SETTLED_STAGES.has(i.stage)) out.push(["step_behind", `${usd(i.fundedCents)} received; step shown is "${i.stage.replace(/_/g, " ")}".`]);
  const refreshed = i.todoRefreshedAt ? Date.parse(i.todoRefreshedAt) : NaN;
  if (!Number.isFinite(refreshed) || nowMs - refreshed > TODO_STALE_MS) out.push(["todo_stale", Number.isFinite(refreshed) ? `Last refreshed ${new Date(refreshed).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}.` : "Never saved."]);
  if (!i.hasSignedPaper) out.push(["no_signed_paper", funded ? "Money received with no signed paper on file." : "No signed paper and no money received."]);
  if (!i.hasLogin) out.push(["no_login", i.hasEmail ? "Not signed in yet." : "No email to invite."]);
  if (!i.hasEmail) out.push(["no_email", "Add an email address."]);
  return out;
}

export function fundRecordCheck(investments: CheckInvestment[], nowMs: number) {
  const byGroup = new Map<CheckGroupKey, CheckGroup>(GROUPS.map((g) => [g.key, { ...g, items: [] }]));
  const flagged = new Set<string>();
  const open = new Map<string, number>();
  for (const i of investments) {
    for (const [key, detail] of findingsFor(i, nowMs)) {
      byGroup.get(key)!.items.push({ onboardingId: i.onboardingId, name: i.name, detail });
      if (byGroup.get(key)!.kind === "misaligned") flagged.add(i.onboardingId);
    }
    for (const label of new Set(i.openItems)) open.set(label, (open.get(label) ?? 0) + 1);
  }
  const groups = [...byGroup.values()].filter((g) => g.items.length).map((g) => ({ ...g, items: g.items.sort((a, b) => a.name.localeCompare(b.name)) }));
  const fundedRows = investments.filter((i) => i.fundedCents > 0);
  return {
    summary: {
      investments: investments.length,
      funded: fundedRows.length,
      fundedCents: fundedRows.reduce((s, i) => s + i.fundedCents, 0),
      withFindings: flagged.size,
      nothingLeft: investments.filter((i) => !i.openItems.length && !i.blocks.length).length,
      distributionBasisCents: investments.some((i) => i.distribution) ? investments.reduce((s, i) => s + (i.distribution?.basisCents ?? 0), 0) : null,
    },
    groups,
    openItems: [...open.entries()].map(([label, count]) => ({ label, count })).sort((a, b) => b.count - a.count || a.label.localeCompare(b.label)),
  };
}

function csvCell(v: string) { return /[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v; }
/** A spreadsheet of every finding. Names and plain wording only: no tax, bank or identity numbers. */
export function recordCheckCsv(groups: CheckGroup[]) {
  const lines = [["Finding", "Investor", "Detail"].join(",")];
  for (const g of groups) for (const i of g.items) lines.push([g.title, i.name, i.detail].map(csvCell).join(","));
  return lines.join("\n");
}

/**
 * Step wording for staff and manager screens. An investment whose money is already received but
 * whose stored step is still an early one reads as one consistent status. Display only: the stored
 * step, admission and countersignature rules are untouched.
 */
export const RECEIVED_FINISHING_LABEL = "Money received, finishing details";
const EARLY_STAGES = new Set(["started", "profile_selected", "verification", "eligibility", "tax", "subscription", "signature", "approved_to_fund", "awaiting_funds"]);
export function receivedStageLabel(stage: string | null | undefined, fundingStatus: string | null | undefined, fundedCents: number | null | undefined): string | null {
  if (!stage || !EARLY_STAGES.has(stage)) return null;
  return fundingStatus === "funded" && Number(fundedCents ?? 0) > 0 ? RECEIVED_FINISHING_LABEL : null;
}
