/* eslint-disable @typescript-eslint/no-explicit-any -- service-role rows are read untyped here, as in the other fund server modules */
// Server-only: fixed, approved copies of a fund's financial statements and general ledger.
// A copy is read through here only, after checking the reader against the fund's own lists.
// Sharing never grants a login, a permission or fund access, and never files or moves money.
import { allowsFundLevel } from "@/lib/fund-access";
import { fundAccessDb, fundAccessFor } from "@/lib/fund-access.server";
import { auditorReadAccess } from "@/lib/fund-team-read.server";
import { listedAuditorReadAccess } from "@/lib/fund-team-access";
import { capabilitiesFor } from "@/lib/ops-capabilities";
import {
  CODE_MINUTES,
  MAX_CODE_ATTEMPTS,
  OUTSIDE_LINK_DAYS,
  codeCheckError,
  outsideLinkError,
  shareOpenError,
  shareRequestError,
  snapshotForAudience,
  type FinancialSnapshot,
  type ShareAudience,
} from "@/lib/fund-statements-model";

const fail = (m: string): never => {
  throw new Error(m);
};
const nowIso = () => new Date().toISOString();
const today = () => nowIso().slice(0, 10);
const APP_ORIGIN = "https://app.harmonious.co";

async function sha256(text: string) {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
function randomToken() {
  const b = crypto.getRandomValues(new Uint8Array(32));
  return btoa(String.fromCharCode(...b))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}
function randomCode() {
  const n = crypto.getRandomValues(new Uint32Array(1))[0] ?? 0;
  return String(n % 1_000_000).padStart(6, "0");
}

async function event(
  db: any,
  shareId: string,
  name: string,
  actor: string | null,
  detail: Record<string, unknown> = {},
) {
  await db
    .from("financial_share_events")
    .insert({ share_id: shareId, event: name, actor_user_id: actor, detail });
}

type Authority = { staff: boolean; manager: boolean; canPrepare: boolean; canApprove: boolean };

/** Who may prepare (fund team or Harmonious) and who may approve (this fund's manager, or Harmonious with approval rights). */
async function authorityFor(db: any, uid: string, fundId: string): Promise<Authority> {
  const access = await fundAccessFor(db, uid, fundId, "manage");
  let staffApprove = false;
  if (access.staff) {
    const { data: roles, error } = await db.from("user_roles").select("role").eq("user_id", uid);
    if (error) fail("Your approval rights could not be checked. Please try again.");
    staffApprove = capabilitiesFor(((roles ?? []) as any[]).map((r) => String(r.role))).includes(
      "reports:approve",
    );
  }
  return {
    staff: access.staff,
    manager: access.manager,
    canPrepare: allowsFundLevel(access, "manage"),
    canApprove: access.manager || staffApprove,
  };
}

async function shareRow(db: any, shareId: string) {
  const { data, error } = await db
    .from("financial_shares")
    .select("*")
    .eq("id", shareId)
    .maybeSingle();
  if (error) fail("That shared copy could not be read. Please try again.");
  if (!data) fail("That shared copy was not found.");
  return data as any;
}

const whatLabel = (s: { include_statements: boolean; include_ledger: boolean }) =>
  s.include_statements && s.include_ledger
    ? "Financial statements and general ledger"
    : s.include_ledger
      ? "General ledger"
      : "Financial statements";
const fmt = (d: string) =>
  new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });

/** Freeze the fund's statements and/or ledger for a period, exactly as the books stand now. */
export async function prepareFinancialShare(
  uid: string,
  input: {
    fundId: string;
    start: string;
    end: string;
    includeStatements: boolean;
    includeLedger: boolean;
    audiences: ShareAudience[];
    outsideEmails: string[];
    note?: string | null | undefined;
    approveNow?: boolean | undefined;
  },
) {
  const db = await fundAccessDb();
  const who = await authorityFor(db, uid, input.fundId);
  if (!who.canPrepare) fail("Only this fund's team or Harmonious can share its financials.");
  const audiences = [...new Set(input.audiences.filter((a) => a !== "outside"))];
  const outsideEmails = [
    ...new Set(input.outsideEmails.map((e) => e.trim().toLowerCase()).filter(Boolean)),
  ];
  const problem = shareRequestError({ ...input, audiences, outsideEmails, today: today() });
  if (problem) fail(problem);

  const books = await import("@/lib/fund-books.server");
  const [{ data: fund }, figures, ledger] = await Promise.all([
    db.from("offerings").select("name, legal_entity_name").eq("id", input.fundId).maybeSingle(),
    input.includeStatements
      ? books.booksFigures(uid, input.fundId, {
          start: input.start,
          end: input.end,
          taxYear: Number(input.end.slice(0, 4)),
        })
      : Promise.resolve(null),
    input.includeLedger
      ? books.fundLedger(uid, input.fundId, { start: input.start, end: input.end })
      : Promise.resolve(null),
  ]);
  const snapshot: FinancialSnapshot = {
    version: 1,
    fundName: String(fund?.legal_entity_name || fund?.name || "Fund"),
    start: input.start,
    end: input.end,
    preparedAt: nowIso(),
    statements: figures ? figures.view : null,
    ledger: ledger
      ? {
          accounts: ledger.accounts,
          agrees: ledger.agrees,
          differenceCents: ledger.differenceCents,
          register: ledger.register,
        }
      : null,
  };
  const { data: row, error } = await db
    .from("financial_shares")
    .insert({
      offering_id: input.fundId,
      include_statements: input.includeStatements,
      include_ledger: input.includeLedger,
      period_start: input.start,
      period_end: input.end,
      audiences,
      outside_emails: outsideEmails,
      note: input.note?.trim() || null,
      snapshot,
      prepared_by: uid,
    })
    .select("id")
    .single();
  if (error || !row) fail("The copy could not be saved. Please try again.");
  const shareId = String(row.id);
  await event(db, shareId, "prepared", uid, { audiences, outside: outsideEmails.length });
  if (input.approveNow) {
    if (!who.canApprove) return { shareId, status: "pending" as const, sent: 0, notSent: 0 };
    return approveFinancialShare(uid, shareId);
  }
  return { shareId, status: "pending" as const, sent: 0, notSent: 0 };
}

/** One approval, from this fund's manager or a Harmonious person with approval rights. Then the copy goes out. */
export async function approveFinancialShare(uid: string, shareId: string) {
  const db = await fundAccessDb();
  const share = await shareRow(db, shareId);
  const fundId = String(share.offering_id);
  const who = await authorityFor(db, uid, fundId);
  if (!who.canApprove)
    fail(
      "Sharing needs approval from this fund's manager or a Harmonious person with approval rights.",
    );
  if (share.status !== "pending") fail("This copy is no longer waiting for approval.");
  const selfApproved = String(share.prepared_by) === uid;
  const { data: updated, error } = await db
    .from("financial_shares")
    .update({
      status: "approved",
      approved_by: uid,
      approved_at: nowIso(),
      self_approved: selfApproved,
    })
    .eq("id", shareId)
    .eq("status", "pending")
    .select("id");
  if (error) fail("The approval could not be saved. Please try again.");
  if (!(updated ?? []).length) fail("This copy is no longer waiting for approval.");
  await event(db, shareId, "approved", uid, {
    selfApproved,
    as: who.manager ? "fund_manager" : "harmonious",
  });

  // An earlier approved copy of the same things for the same period is replaced, never deleted.
  const { data: earlier } = await db
    .from("financial_shares")
    .select("id")
    .eq("offering_id", fundId)
    .eq("status", "approved")
    .eq("period_start", share.period_start)
    .eq("period_end", share.period_end)
    .eq("include_statements", share.include_statements)
    .eq("include_ledger", share.include_ledger)
    .neq("id", shareId);
  for (const old of (earlier ?? []) as any[]) {
    await db
      .from("financial_shares")
      .update({ status: "replaced" })
      .eq("id", old.id)
      .eq("status", "approved");
    await db
      .from("financial_share_recipients")
      .update({ revoked_at: nowIso() })
      .eq("share_id", old.id)
      .is("revoked_at", null);
    await event(db, String(old.id), "replaced", uid, { by: shareId });
  }

  const audiences = (share.audiences as string[]) ?? [];
  const people: {
    audience: ShareAudience;
    user_id: string | null;
    email: string | null;
    name: string | null;
    token?: string;
  }[] = [];
  const userIds = new Map<string, ShareAudience>();
  if (audiences.includes("manager")) {
    const { data } = await db.from("fund_managers").select("user_id").eq("offering_id", fundId);
    for (const m of (data ?? []) as any[])
      if (m.user_id && !userIds.has(String(m.user_id))) userIds.set(String(m.user_id), "manager");
  }
  if (audiences.includes("auditor")) {
    const { data } = await db
      .from("fund_team_members")
      .select("user_id, removed_at, team_role, permissions")
      .eq("offering_id", fundId)
      .eq("team_role", "auditor")
      .is("removed_at", null);
    // Only auditors who already hold the Banking & books permission; sharing never grants it.
    for (const a of (data ?? []) as any[])
      if (
        a.user_id &&
        listedAuditorReadAccess(a, String(a.user_id)).banking &&
        !userIds.has(String(a.user_id))
      )
        userIds.set(String(a.user_id), "auditor");
  }
  if (audiences.includes("investor")) {
    const { data } = await db
      .from("investor_positions")
      .select("investor_user_id")
      .eq("offering_id", fundId)
      .eq("status", "active")
      .not("investor_user_id", "is", null);
    for (const p of (data ?? []) as any[])
      if (!userIds.has(String(p.investor_user_id)))
        userIds.set(String(p.investor_user_id), "investor");
  }
  const ids = [...userIds.keys()];
  const profiles = new Map<string, any>();
  for (let i = 0; i < ids.length; i += 200) {
    const { data } = await db
      .from("profiles")
      .select("user_id, legal_name, email")
      .in("user_id", ids.slice(i, i + 200));
    for (const p of (data ?? []) as any[]) profiles.set(String(p.user_id), p);
  }
  for (const [userId, audience] of userIds) {
    const p = profiles.get(userId);
    people.push({
      audience,
      user_id: userId,
      email: p?.email ? String(p.email) : null,
      name: p?.legal_name ? String(p.legal_name) : null,
    });
  }
  for (const email of (share.outside_emails as string[]) ?? [])
    people.push({ audience: "outside", user_id: null, email, name: null, token: randomToken() });

  const expires = new Date(Date.now() + OUTSIDE_LINK_DAYS * 86_400_000).toISOString();
  const rows = await Promise.all(
    people.map(async (p) => ({
      share_id: shareId,
      audience: p.audience,
      user_id: p.user_id,
      email: p.email,
      display_name: p.name,
      token_hash: p.token ? await sha256(p.token) : null,
      expires_at: p.token ? expires : null,
    })),
  );
  const saved: any[] = [];
  for (let i = 0; i < rows.length; i += 200) {
    const { data, error: insertError } = await db
      .from("financial_share_recipients")
      .insert(rows.slice(i, i + 200))
      .select("id, email, audience");
    if (insertError)
      fail(
        "The copy was approved, but the people to share with could not be saved. Please try again from Shared copies.",
      );
    saved.push(...((data ?? []) as any[]));
  }

  // Notices carry no figures. A failed email never undoes the approval; it is shown as not notified.
  const { sendTemplateEmail } = await import("@/lib/email-templates/send-email");
  const snapshot = share.snapshot as FinancialSnapshot;
  const what = whatLabel(share);
  let sent = 0;
  let notSent = 0;
  for (const [i, p] of people.entries()) {
    const rec = saved[i];
    if (!rec || !p.email) {
      notSent += 1;
      continue;
    }
    try {
      const result = await sendTemplateEmail("financial-share", p.email, {
        managed: true,
        inboxForAnyUser: true,
        idempotencyKey: `financial-share:${rec.id}`,
        templateData: {
          recipientName: p.name || "there",
          fundName: snapshot.fundName,
          what,
          periodLabel: `${fmt(String(share.period_start))} to ${fmt(String(share.period_end))}`,
          note: share.note ?? undefined,
          ctaUrl: p.token
            ? `${APP_ORIGIN}/financial-link/${p.token}`
            : `${APP_ORIGIN}/financial-copies?copy=${shareId}`,
          ctaLabel: "Open the copy",
          footnote: p.token
            ? `This private link works for ${OUTSIDE_LINK_DAYS} days. You will be emailed a code each time you open it.`
            : "Sign in with this email address to open it.",
        },
      });
      if ((result as any)?.sent === false) {
        notSent += 1;
        continue;
      }
      await db
        .from("financial_share_recipients")
        .update({ notified_at: nowIso() })
        .eq("id", rec.id);
      sent += 1;
    } catch (e) {
      console.error("[financial-share-email]", {
        shareId,
        recipient: rec.id,
        message: (e as Error).message,
      });
      notSent += 1;
    }
  }
  await event(db, shareId, "sent", uid, { recipients: people.length, sent, notSent });
  return { shareId, status: "approved" as const, sent, notSent };
}

/** Cancel before approval, or stop sharing an approved copy. The copy and its history are kept. */
export async function stopFinancialShare(uid: string, shareId: string) {
  const db = await fundAccessDb();
  const share = await shareRow(db, shareId);
  const who = await authorityFor(db, uid, String(share.offering_id));
  if (!who.canPrepare) fail("Only this fund's team or Harmonious can stop sharing.");
  const next =
    share.status === "pending" ? "cancelled" : share.status === "approved" ? "stopped" : null;
  if (!next) return fail("This copy is not being shared.");
  const { data: updated, error } = await db
    .from("financial_shares")
    .update({ status: next, stopped_by: uid, stopped_at: nowIso() })
    .eq("id", shareId)
    .eq("status", share.status)
    .select("id");
  if (error || !(updated ?? []).length) fail("That could not be saved. Please try again.");
  await db
    .from("financial_share_recipients")
    .update({ revoked_at: nowIso() })
    .eq("share_id", shareId)
    .is("revoked_at", null);
  await event(db, shareId, next, uid);
  return { status: next };
}

const meta = (s: any) => ({
  id: String(s.id),
  fundId: String(s.offering_id),
  status: String(s.status),
  what: whatLabel(s),
  includeStatements: Boolean(s.include_statements),
  includeLedger: Boolean(s.include_ledger),
  start: String(s.period_start),
  end: String(s.period_end),
  note: (s.note as string | null) ?? null,
  audiences: (s.audiences as string[]) ?? [],
  outsideCount: ((s.outside_emails as string[]) ?? []).length,
  preparedAt: String(s.prepared_at),
  approvedAt: (s.approved_at as string | null) ?? null,
  selfApproved: Boolean(s.self_approved),
});
const META_COLUMNS =
  "id, offering_id, status, include_statements, include_ledger, period_start, period_end, note, audiences, outside_emails, prepared_at, prepared_by, approved_at, approved_by, self_approved";

/** Shared copies on one fund. The fund team and Harmonious see everything; an auditor sees copies shared with auditors. */
export async function listFinancialShares(uid: string, fundId: string) {
  const db = await fundAccessDb();
  const who = await authorityFor(db, uid, fundId);
  const auditor = who.canPrepare ? false : (await auditorReadAccess(db, uid, fundId)).banking;
  if (!who.canPrepare && !auditor) fail("You do not have access to this fund's shared financials.");
  const { data, error } = await db
    .from("financial_shares")
    .select(META_COLUMNS)
    .eq("offering_id", fundId)
    .order("prepared_at", { ascending: false })
    .limit(100);
  if (error) fail("Shared copies could not be read. Please try again.");
  let shares = (data ?? []) as any[];
  if (!who.canPrepare)
    shares = shares.filter(
      (s) => s.status === "approved" && ((s.audiences as string[]) ?? []).includes("auditor"),
    );
  const ids = shares.map((s) => String(s.id));
  const recipients =
    who.canPrepare && ids.length
      ? (((
          await db
            .from("financial_share_recipients")
            .select(
              "id, share_id, audience, display_name, email, notified_at, first_opened_at, open_count, revoked_at",
            )
            .in("share_id", ids)
            .limit(2000)
        ).data ?? []) as any[])
      : [];
  const names = new Map<string, string>();
  const peopleIds = [
    ...new Set(
      shares
        .flatMap((s) => [s.prepared_by, s.approved_by])
        .filter(Boolean)
        .map(String),
    ),
  ];
  if (who.canPrepare && peopleIds.length) {
    const { data: people } = await db
      .from("profiles")
      .select("user_id, legal_name, email")
      .in("user_id", peopleIds);
    for (const p of (people ?? []) as any[])
      names.set(String(p.user_id), String(p.legal_name || p.email || "A team member"));
  }
  return {
    canPrepare: who.canPrepare,
    canApprove: who.canApprove,
    shares: shares.map((s) => {
      const mine = recipients.filter((r) => String(r.share_id) === String(s.id));
      return {
        ...meta(s),
        preparedBy: names.get(String(s.prepared_by)) ?? null,
        approvedBy: s.approved_by ? (names.get(String(s.approved_by)) ?? null) : null,
        preparedByMe: String(s.prepared_by) === uid,
        recipients: (["manager", "auditor", "investor", "outside"] as ShareAudience[])
          .map((audience) => {
            const list = mine.filter((r) => r.audience === audience);
            return {
              audience,
              total: list.length,
              notified: list.filter((r) => r.notified_at).length,
              opened: list.filter((r) => r.first_opened_at).length,
            };
          })
          .filter((g) => g.total > 0),
        outside: mine
          .filter((r) => r.audience === "outside")
          .map((r) => ({
            email: String(r.email ?? ""),
            opened: Boolean(r.first_opened_at),
            off: Boolean(r.revoked_at),
          })),
      };
    }),
  };
}

async function recordOpen(
  db: any,
  recipientId: string,
  openCount: number,
  firstOpenedAt: string | null,
) {
  await db
    .from("financial_share_recipients")
    .update({
      first_opened_at: firstOpenedAt ?? nowIso(),
      last_opened_at: nowIso(),
      open_count: openCount + 1,
    })
    .eq("id", recipientId);
}

/**
 * Open one copy as a signed-in person. The fund team and Harmonious may read any copy on their fund.
 * Everyone else needs their own recipient entry and must still hold the relationship it was sent for.
 */
export async function openFinancialShare(uid: string, shareId: string) {
  const db = await fundAccessDb();
  const share = await shareRow(db, shareId);
  const fundId = String(share.offering_id);
  const who = await authorityFor(db, uid, fundId);
  let audience: ShareAudience | "staff" | null = who.canPrepare
    ? who.staff
      ? "staff"
      : "manager"
    : null;
  if (audience) {
    // The fund team reads any copy on their fund; a copy sent to them is still marked as opened.
    const { data: own } = await db
      .from("financial_share_recipients")
      .select("id, open_count, first_opened_at")
      .eq("share_id", shareId)
      .eq("user_id", uid)
      .is("revoked_at", null)
      .limit(1);
    const row = ((own ?? []) as any[])[0];
    if (row)
      await recordOpen(
        db,
        String(row.id),
        Number(row.open_count ?? 0),
        (row.first_opened_at as string | null) ?? null,
      );
  }
  if (!audience) {
    const problem = shareOpenError(String(share.status));
    if (problem) fail(problem);
    const { data: rec } = await db
      .from("financial_share_recipients")
      .select("id, audience, open_count, first_opened_at, revoked_at")
      .eq("share_id", shareId)
      .eq("user_id", uid)
      .is("revoked_at", null)
      .limit(1);
    const mine = ((rec ?? []) as any[])[0];
    if (!mine) fail("This copy was not shared with you.");
    if (mine.audience === "auditor") {
      if (!(await auditorReadAccess(db, uid, fundId)).banking)
        fail("You no longer have access to this fund's banking and books.");
    } else if (mine.audience === "investor") {
      const { data: pos, error } = await db
        .from("investor_positions")
        .select("id")
        .eq("offering_id", fundId)
        .eq("investor_user_id", uid)
        .eq("status", "active")
        .limit(1);
      if (error) fail("Your investment could not be checked. Please try again.");
      if (!(pos ?? []).length) fail("This copy is for current investors in the fund.");
    } else {
      // A manager entry whose manager access has since ended.
      fail("You no longer have access to this fund.");
    }
    audience = mine.audience as ShareAudience;
    await recordOpen(
      db,
      String(mine.id),
      Number(mine.open_count ?? 0),
      (mine.first_opened_at as string | null) ?? null,
    );
    await event(db, shareId, "opened", uid, { audience });
  }
  return {
    ...meta(share),
    snapshot: snapshotForAudience(share.snapshot as FinancialSnapshot, audience),
    fullLedger: audience === "staff" || audience === "manager" || audience === "auditor",
  };
}

/** Copies shared with the signed-in person, across their funds. */
export async function myFinancialShares(uid: string) {
  const db = await fundAccessDb();
  const { data: recs, error } = await db
    .from("financial_share_recipients")
    .select("share_id, audience, first_opened_at")
    .eq("user_id", uid)
    .is("revoked_at", null)
    .order("created_at", { ascending: false })
    .limit(200);
  if (error) fail("Shared financials could not be read. Please try again.");
  const ids = [...new Set(((recs ?? []) as any[]).map((r) => String(r.share_id)))];
  if (!ids.length) return { shares: [] };
  const { data: shares } = await db
    .from("financial_shares")
    .select(`${META_COLUMNS}, offerings(name, legal_entity_name)`)
    .in("id", ids)
    .eq("status", "approved")
    .order("approved_at", { ascending: false });
  return {
    shares: ((shares ?? []) as any[]).map((s) => {
      const rec = ((recs ?? []) as any[]).find((r) => String(r.share_id) === String(s.id));
      return {
        ...meta(s),
        fundName: String(s.offerings?.legal_entity_name || s.offerings?.name || "Fund"),
        opened: Boolean(rec?.first_opened_at),
      };
    }),
  };
}

async function outsideRecipient(db: any, token: string) {
  if (!/^[A-Za-z0-9_-]{40,60}$/.test(token)) fail("This link is not valid.");
  const { data, error } = await db
    .from("financial_share_recipients")
    .select("*")
    .eq("token_hash", await sha256(token))
    .eq("audience", "outside")
    .maybeSingle();
  if (error) fail("This link could not be checked. Please try again.");
  if (!data) fail("This link is not valid.");
  const rec = data as any;
  const linkProblem = outsideLinkError({
    revokedAt: rec.revoked_at ?? null,
    expiresAt: rec.expires_at ?? null,
    now: nowIso(),
  });
  if (linkProblem) fail(linkProblem);
  const share = await shareRow(db, String(rec.share_id));
  const shareProblem = shareOpenError(String(share.status));
  if (shareProblem) fail(shareProblem);
  return { rec, share };
}

/** Public: email a one-time code to the address the link was sent to. Returns nothing about the copy. */
export async function requestOutsideCode(token: string) {
  const db = await fundAccessDb();
  const { rec, share } = await outsideRecipient(db, token);
  const code = randomCode();
  const codeExpires = new Date(Date.now() + CODE_MINUTES * 60_000).toISOString();
  await db
    .from("financial_share_recipients")
    .update({
      code_hash: await sha256(`${rec.id}:${code}`),
      code_expires_at: codeExpires,
      code_attempts: 0,
    })
    .eq("id", rec.id);
  const { sendTemplateEmail } = await import("@/lib/email-templates/send-email");
  const result = await sendTemplateEmail("financial-share", String(rec.email), {
    managed: true,
    idempotencyKey: `financial-share-code:${rec.id}:${codeExpires}`,
    templateData: {
      recipientName: "there",
      fundName: (share.snapshot as FinancialSnapshot).fundName,
      what: whatLabel(share),
      code,
    },
  });
  if ((result as any)?.sent === false)
    fail("We could not email a code to this address. Ask the fund to share again.");
  await event(db, String(share.id), "code_sent", null, { recipient: String(rec.id) });
  const [name = "", domain = ""] = String(rec.email).split("@");
  return { sentTo: `${name.slice(0, 1)}***@${domain}` };
}

/** Public: open the investor-safe copy with the link and the emailed code. */
export async function openOutsideShare(token: string, code: string) {
  const db = await fundAccessDb();
  const { rec, share } = await outsideRecipient(db, token);
  const problem = codeCheckError({
    codeExpiresAt: rec.code_expires_at ?? null,
    attempts: Number(rec.code_attempts ?? 0),
    now: nowIso(),
  });
  if (problem) fail(problem);
  if (!rec.code_hash || (await sha256(`${rec.id}:${code.trim()}`)) !== rec.code_hash) {
    await db
      .from("financial_share_recipients")
      .update({ code_attempts: Number(rec.code_attempts ?? 0) + 1 })
      .eq("id", rec.id);
    const left = MAX_CODE_ATTEMPTS - Number(rec.code_attempts ?? 0) - 1;
    fail(
      left > 0
        ? "That code is not right. Check the email and try again."
        : "Too many tries. Ask for a new code.",
    );
  }
  // A code opens the copy once; opening again needs a new code.
  await db
    .from("financial_share_recipients")
    .update({ code_hash: null, code_expires_at: null, code_attempts: 0 })
    .eq("id", rec.id);
  await recordOpen(
    db,
    String(rec.id),
    Number(rec.open_count ?? 0),
    (rec.first_opened_at as string | null) ?? null,
  );
  await event(db, String(share.id), "opened", null, {
    audience: "outside",
    recipient: String(rec.id),
  });
  return {
    ...meta(share),
    snapshot: snapshotForAudience(share.snapshot as FinancialSnapshot, "outside"),
    fullLedger: false,
  };
}
