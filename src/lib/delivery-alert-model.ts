/** Provider events that mean a message did not reach the inbox. */
export const PROVIDER_FAILURES = ["hard_bounce", "soft_bounce", "blocked", "invalid_email", "spam", "error"];

const LABEL: Record<string, string> = {
  hard_bounce: "Bounced", soft_bounce: "Bounced (temporary)", blocked: "Blocked",
  invalid_email: "Invalid address", spam: "Marked as spam", error: "Not delivered",
};
const DETAIL: Record<string, string> = {
  hard_bounce: "The mailbox rejected this message. Check the email address before sending again.",
  soft_bounce: "The mailbox could not accept this message right now. It may be full or temporarily unavailable.",
  blocked: "This message was blocked before delivery, usually because an earlier message to this address failed.",
  invalid_email: "This email address is not valid. Correct it before sending again.",
  spam: "The recipient marked this message as spam.",
  error: "This message could not be delivered.",
};

/** What to tell the team about a failed delivery; null when the event is not a failure or is an alert about an alert. */
export function providerFailureAlert(event: string, reason?: string | null, tags?: unknown): { eventLabel: string; detail: string } | null {
  if (!PROVIDER_FAILURES.includes(event)) return null;
  if (JSON.stringify(tags ?? "").includes("delivery-alert")) return null;
  const why = typeof reason === "string" && reason.trim() ? ` Reason given: ${reason.trim().slice(0, 200)}` : "";
  return { eventLabel: LABEL[event] ?? "Not delivered", detail: `${DETAIL[event] ?? "This message did not reach the inbox."}${why}` };
}
