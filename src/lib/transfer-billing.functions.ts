import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "./require-auth";
import { STAFF_ROLES } from "./staff-roles";
export const transferTemplateBillingFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).inputValidator(z.object({}).parse).handler(async ({ context }) => {
  const roles = await context.supabase.from("user_roles").select("role").eq("user_id", context.userId);
  if (roles.error || !roles.data?.some(r => STAFF_ROLES.includes(r.role))) throw new Error("Template billing review is for authorized Harmonious staff.");
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server"); const db = supabaseAdmin as any;
  const r = await db.from("membership_transfers").select("id,offering_id,template_fee_payer,template_fee_cents,decided_at").eq("status", "completed").eq("paperwork_source", "template").order("decided_at", { ascending: false }).order("id").limit(101);
  if (r.error || (r.data ?? []).length > 100) throw new Error("Template fees need a billing history review before this list can be shown.");
  const transfers = (r.data ?? []) as any[]; if (!transfers.length) return { fees: [] };
  const funds = await db.from("offerings").select("id,name,client_id").in("id", [...new Set(transfers.map(t => t.offering_id))]);
  const billed = await db.from("invoice_lines").select("source_ref").in("source_ref", transfers.map(t => `transfer_template:${t.id}`));
  if (funds.error || billed.error) throw new Error("Template billing review could not be loaded.");
  return { fees: transfers.filter(t => !(billed.data ?? []).some((b: any) => b.source_ref === `transfer_template:${t.id}`)).map(t => { const f = (funds.data ?? []).find((f: any) => f.id === t.offering_id); return { id: String(t.id), fundId: String(t.offering_id), fundName: String(f?.name ?? "Fund"), cents: Number(t.template_fee_cents), payer: String(t.template_fee_payer), date: String(t.decided_at).slice(0, 10), clientId: f?.client_id ? String(f.client_id) : null }; }) };
});