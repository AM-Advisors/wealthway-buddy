/**
 * The demo link and the email Sales sends with it. Pure: the sender, consent
 * checks and contact history stay with the existing Sales outreach path.
 */
import { MARKETING_ORIGIN } from "@/lib/marketing/site-config";

export const DEMO_PATH = "/demo";
export const DEMO_URL = `${MARKETING_ORIGIN}${DEMO_PATH}`;
export const DEMO_EMAIL_SUBJECT = "A two-minute look at Harmonious";

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] ?? c);
}

export function firstName(fullName: string | null | undefined): string | null {
  const first = (fullName ?? "").trim().split(/\s+/)[0] ?? "";
  return first.length > 0 ? first : null;
}

export function demoEmail(fullName: string | null | undefined): { subject: string; body: string; html: string } {
  const name = firstName(fullName);
  const hello = name ? `Hi ${name},` : "Hi there,";
  const lines = [
    "Here is a short demo of the Harmonious platform for fund managers.",
    "It opens with a short video, and you can click through a demo fund to see setup, investors, documents, approvals and money. Everything in it is fictional, and no sign-in is needed.",
  ];
  const close = "If you would like to see it with your own fund, reply to this email and we will arrange a conversation.";
  const body = [hello, "", lines[0], "", lines[1], "", `Open the demo: ${DEMO_URL}`, "", close, "", "Harmonious"].join("\n");
  const p = (text: string) => `<p style="margin:0 0 14px;color:#221F20;font-size:15px;line-height:24px">${text}</p>`;
  const html = [
    `<div style="font-family:Poppins,Arial,sans-serif;max-width:560px">`,
    p(escapeHtml(hello)),
    ...lines.map((l) => p(escapeHtml(l))),
    `<p style="margin:20px 0"><a href="${DEMO_URL}" style="background-color:#142647;color:#ffffff;border-radius:6px;padding:12px 20px;font-size:14px;text-decoration:none;display:inline-block">Open the demo</a></p>`,
    p(escapeHtml(close)),
    p("Harmonious"),
    `</div>`,
  ].join("");
  return { subject: DEMO_EMAIL_SUBJECT, body, html };
}
