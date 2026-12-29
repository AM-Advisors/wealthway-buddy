/** Display facts only: a connected login is not verification, admission or new authority. */
export function personalInvestorAccount(input: { investorUserId: string | null; invitationId: string | null; entrySource: string | null }) {
  const hasAccount = Boolean(input.investorUserId);
  return { hasAccount, joinedViaFundLink: hasAccount && !input.invitationId && input.entrySource === "investor" };
}

/** Account connection badge shown alongside invitation status when the investor has a linked login. */
export function personalAccountLabel(account?: { hasAccount: boolean; joinedViaFundLink: boolean } | null) {
  if (!account?.hasAccount) return null;
  return account.joinedViaFundLink ? "Joined via fund link" : "Account connected";
}

/** Who may do what with an investor's personal link. Replacing/disabling stays Harmonious-only via existing staff tools. */
export function personalLinkStatus(link: { state: string; lastSentAt: string | null } | null) {
  if (!link) return { label: "Not invited", usable: false };
  if (link.state === "disabled") return { label: "Link disabled", usable: false };
  if (link.state === "expired") return { label: "Link expired", usable: false };
  if (link.state === "claimed") return { label: "Invite accepted", usable: true };
  return { label: link.lastSentAt ? "Invite sent" : "Link ready, not emailed", usable: true };
}

export function personalLinkPermissions(input: { isInvestor: boolean; hasLink: boolean; linkActive: boolean; linkClaimed?: boolean; hasEmail: boolean }) {
  return {
    canCreate: !input.isInvestor && !input.hasLink && input.hasEmail,
    canSend: !input.isInvestor && input.hasLink && (input.linkActive || Boolean(input.linkClaimed)) && input.hasEmail,
    canReplace: false,
  };
}

export type InvitationDelivery = { label: string; tone: "good" | "bad" | "neutral"; detail: string | null; recipient: string | null; sentAt: string | null };

/** Badge for an emailed invitation: what the email provider reported, never "delivered" without a report. */
export function personalLinkBadge(link: { state: string; lastSentAt: string | null } | null, delivery?: InvitationDelivery | null): { label: string; tone: "good" | "bad" | "neutral" } {
  const status = personalLinkStatus(link);
  if (status.label !== "Invite sent" || !delivery) return { label: status.label, tone: "neutral" };
  if (delivery.label === "No delivery report yet") return { label: "Sent, delivery not confirmed", tone: "neutral" };
  return { label: delivery.label, tone: delivery.tone };
}

/** An open invitation follows the investor's current email; an accepted or connected one keeps the address it used. */
export function invitationNeedsCurrentEmail(input: { invitationEmail: string | null; personEmail: string | null; accepted: boolean; connected: boolean }) {
  const current = String(input.personEmail ?? "").trim().toLowerCase();
  if (!current || input.accepted || input.connected) return false;
  return current !== String(input.invitationEmail ?? "").trim().toLowerCase();
}

/**
 * Whether a resend must renew the link first. An expired link is renewed whether or not it was already
 * accepted, so an emailed link always opens; a turned-off invitation is never renewed here. Renewal changes
 * only the link and its expiry: the recipient, acceptance and connected account stay as recorded.
 */
export function personalLinkRenewal(inv: { status: string | null; expiresAt: string | null; acceptedAt: string | null }, nowIso: string): { accepted: boolean; status: string } | null {
  const status = String(inv.status ?? "");
  if (["revoked", "disabled", "declined", "cancelled"].includes(status)) return null;
  if (!inv.expiresAt || new Date(inv.expiresAt).getTime() > new Date(nowIso).getTime()) return null;
  const accepted = Boolean(inv.acceptedAt);
  return { accepted, status: accepted ? (status === "expired" || status === "pending" || !status ? "accepted" : status) : "pending" };
}
