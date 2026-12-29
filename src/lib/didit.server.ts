import { createHmac, timingSafeEqual } from "crypto";

export const DIDIT_MAX_SKEW_SECONDS = 300;

/**
 * Canonical JSON: object keys sorted lexicographically, no extra whitespace,
 * Unicode characters preserved (never escaped to \uXXXX).
 */
export function canonicalJson(value: unknown): string {
  if (typeof value === "number") {
    // Didit serialises whole-valued floats as ints (e.g. 36.0 -> 36).
    if (!Number.isInteger(value) && value % 1 === 0) value = Math.trunc(value);
    return JSON.stringify(value);
  }
  if (value === null || typeof value !== "object") return JSON.stringify(value) ?? "null";
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonicalJson(v)}`).join(",")}}`;
}

function hmacHex(secret: string, payload: string): string {
  return createHmac("sha256", secret).update(payload, "utf8").digest("hex");
}

function safeEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a.trim().toLowerCase().replace(/^sha256=/, ""), "utf8");
  const bufB = Buffer.from(b.trim().toLowerCase(), "utf8");
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}

export type SignatureVariant = "v2" | "raw" | "simple";

export interface VerifyInput {
  secret: string;
  rawBody: string;
  timestampHeader: string | null;
  signatureV2: string | null;
  signature: string | null;
  signatureSimple: string | null;
  now?: number;
}

export type VerifyResult =
  | { ok: true; variant: SignatureVariant; body: Record<string, any> }
  | { ok: false; reason: string; debug?: Record<string, { got: string; want: string }> };

export function verifyDiditWebhook(input: VerifyInput): VerifyResult {
  const { secret, rawBody } = input;
  if (!secret) return { ok: false, reason: "missing_secret" };

  const timestamp = Number(input.timestampHeader);
  if (!input.timestampHeader || !Number.isFinite(timestamp)) {
    return { ok: false, reason: "missing_timestamp" };
  }
  const now = input.now ?? Math.floor(Date.now() / 1000);
  if (Math.abs(now - timestamp) > DIDIT_MAX_SKEW_SECONDS) {
    return { ok: false, reason: "stale_timestamp" };
  }

  let body: Record<string, any>;
  try {
    body = JSON.parse(rawBody);
  } catch {
    return { ok: false, reason: "invalid_json" };
  }
  if (!body || typeof body !== "object") return { ok: false, reason: "invalid_json" };

  if (input.signatureV2 && safeEqual(input.signatureV2, hmacHex(secret, canonicalJson(body)))) {
    return { ok: true, variant: "v2", body };
  }
  if (input.signature && safeEqual(input.signature, hmacHex(secret, rawBody))) {
    return { ok: true, variant: "raw", body };
  }
  if (input.signatureSimple) {
    // Didit signs "{body.timestamp}:{session_id}:{status}:{webhook_type}".
    const simple = `${body["timestamp"] ?? input.timestampHeader}:${body["session_id"] ?? ""}:${body["status"] ?? ""}:${body["webhook_type"] ?? ""}`;
    if (safeEqual(input.signatureSimple, hmacHex(secret, simple))) {
      return { ok: true, variant: "simple", body };
    }
  }
  return {
    ok: false,
    reason: "bad_signature",
    debug: {
      v2: { got: (input.signatureV2 ?? "").slice(0, 12), want: hmacHex(secret, canonicalJson(body)).slice(0, 12) },
      raw: { got: (input.signature ?? "").slice(0, 12), want: hmacHex(secret, rawBody).slice(0, 12) },
      simple: {
        got: (input.signatureSimple ?? "").slice(0, 12),
        want: hmacHex(secret, `${body["timestamp"] ?? input.timestampHeader}:${body["session_id"] ?? ""}:${body["status"] ?? ""}:${body["webhook_type"] ?? ""}`).slice(0, 12),
      },
    },
  };
}

export type CheckStatus = "not_started" | "pending" | "review" | "approved" | "declined";

export interface StatusMapping {
  kyc: CheckStatus;
  expired: boolean;
  completed: boolean;
}

export function mapDiditStatus(status: string | undefined): StatusMapping | null {
  switch (status) {
    case "Approved":
      return { kyc: "approved", expired: false, completed: true };
    case "Declined":
      return { kyc: "declined", expired: false, completed: true };
    case "In Review":
      return { kyc: "review", expired: false, completed: false };
    case "In Progress":
    case "Not Started":
    case "Resubmitted":
      return { kyc: "pending", expired: false, completed: false };
    case "Abandoned":
    case "Expired":
    case "KYC Expired":
      return { kyc: "pending", expired: true, completed: false };
    default:
      return null;
  }
}

/** Collects warnings from every per-feature array in a V3 decision object. */
export function collectDecisionWarnings(decision: any): string[] {
  if (!decision || typeof decision !== "object") return [];
  const out: string[] = [];
  for (const value of Object.values(decision)) {
    if (!Array.isArray(value)) continue;
    for (const item of value) {
      const warnings = item?.warnings;
      if (!Array.isArray(warnings)) continue;
      for (const w of warnings) {
        const text = typeof w === "string" ? w : (w?.short_description ?? w?.risk ?? w?.log_type);
        if (text) out.push(String(text));
      }
    }
  }
  return out;
}

/** Reduces the AML screenings in a decision to a single check status. */
export function amlStatusFromDecision(decision: any): { status: CheckStatus; matches: any[] } | null {
  const screenings = decision?.aml_screenings;
  if (!Array.isArray(screenings) || screenings.length === 0) return null;
  const matches = screenings.flatMap((s: any) => (Array.isArray(s?.hits) ? s.hits : []));
  const statuses = screenings.map((s: any) => String(s?.status ?? "").toLowerCase());
  let status: CheckStatus = "approved";
  if (statuses.some((s) => s === "declined" || s === "failed")) status = "declined";
  else if (statuses.some((s) => s === "in review" || s === "review" || s === "warning")) status = "review";
  else if (statuses.some((s) => s === "in progress" || s === "pending")) status = "pending";
  return { status, matches };
}

/** Where a finished check is read from: the address for people first, then the one company checks answer on. */
export function decisionUrls(sessionId: string): string[] {
  const id = encodeURIComponent(sessionId);
  return [`https://verification.didit.me/v2/session/${id}/decision/`, `https://verification.didit.me/v3/session/${id}/decision/`];
}

/**
 * Fetches a session's decision from Didit. Used when a webhook arrives for a
 * session we have not recorded locally (e.g. started outside the portal), so we
 * can recover the vendor_data / investor email and match the application.
 */
export async function fetchDiditSessionDecision(
  sessionId: string,
): Promise<Record<string, any> | null> {
  const apiKey = process.env["DIDIT_API_KEY"];
  if (!apiKey || !sessionId) return null;
  try {
    let lastStatus = 0;
    for (const url of decisionUrls(sessionId)) {
      const res = await fetch(url, { headers: { "x-api-key": apiKey, accept: "application/json" }, signal: AbortSignal.timeout(8000) });
      if (res.ok) return (await res.json()) as Record<string, any>;
      lastStatus = res.status;
      // Company checks answer "not found" on the first address; anything else is a real failure.
      if (res.status !== 404) break;
    }
    console.error("[didit] decision fetch failed", sessionId, lastStatus);
    return null;
  } catch (e) {
    console.error("[didit] decision fetch error", e instanceof Error ? e.message : String(e));
    return null;
  }
}

/** Best-effort write-back after an authorized Harmonious reviewer decides a check. */
export async function pushDiditSessionStatus(
  sessionId: string,
  status: "Approved" | "Declined",
  note?: string | null,
): Promise<boolean> {
  const apiKey = process.env["DIDIT_API_KEY"]?.trim();
  if (!apiKey || !sessionId) return false;
  try {
    const res = await fetch(
      `https://verification.didit.me/v3/session/${encodeURIComponent(sessionId)}/update-status/`,
      {
        method: "PATCH",
        headers: { "content-type": "application/json", "x-api-key": apiKey },
        body: JSON.stringify({ new_status: status, comment: note?.trim() || "Decided in Harmonious" }),
        signal: AbortSignal.timeout(8000),
      },
    );
    if (!res.ok) {
      console.error("[didit] status write-back failed", res.status);
      return false;
    }
    return true;
  } catch (e) {
    console.error("[didit] status write-back error", e instanceof Error ? e.message : String(e));
    return false;
  }
}

/** Pulls any email addresses found in a Didit payload/decision object. */
export function collectEmails(value: unknown, depth = 0): string[] {
  if (depth > 6 || value == null) return [];
  if (typeof value === "string") {
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim()) ? [value.trim().toLowerCase()] : [];
  }
  if (Array.isArray(value)) return value.flatMap((v) => collectEmails(v, depth + 1));
  if (typeof value === "object") {
    return Object.values(value as Record<string, unknown>).flatMap((v) =>
      collectEmails(v, depth + 1),
    );
  }
  return [];
}
