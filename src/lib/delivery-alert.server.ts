// Server-only. Tells Harmonious admins when a message did not reach its recipient.
const FALLBACK_ADMIN_EMAIL = "operations@harmonious.co";

/** Email operations and every admin. Never throws: alerting must not fail the caller. */
export async function alertAdminsOfDeliveryFailure(input: { eventLabel: string; recipient: string; subjectLine: string; detail: string; occurredAt?: string }) {
  try {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: roleRows } = await supabaseAdmin.from("user_roles").select("user_id").eq("role", "admin");
    const ids = (roleRows ?? []).map((r) => r.user_id);
    const emails = new Set<string>([FALLBACK_ADMIN_EMAIL]);
    if (ids.length > 0) {
      const { data: profileRows } = await supabaseAdmin.from("profiles").select("email").in("user_id", ids);
      for (const row of profileRows ?? []) if (row.email) emails.add(row.email.toLowerCase());
    }
    // Never alert the address that just failed.
    emails.delete(input.recipient.toLowerCase());
    const { sendTemplateEmail } = await import("@/lib/email-templates/send-email");
    for (const to of emails) {
      try {
        await sendTemplateEmail("delivery-alert", to, {
          templateData: { eventLabel: input.eventLabel, recipient: input.recipient, subjectLine: input.subjectLine, occurredAt: input.occurredAt ?? new Date().toISOString(), detail: input.detail, consoleUrl: "https://ops.harmonious.co/admin" },
        });
      } catch (err) {
        console.error("Failed to send one delivery alert", err instanceof Error ? err.message : "unknown error");
      }
    }
  } catch (err) {
    console.error("Failed to send delivery alert", err instanceof Error ? err.message : "unknown error");
  }
}
