import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
// Money, banking and account changes need a fully cleared identity check (not "limited" review access).
import { requireFullyVerifiedAuth as requireSupabaseAuth } from "@/lib/require-auth";
import { ALL_WIRE_FIELDS as WIRE_FIELDS } from "@/lib/wire-scope";
import { diffRecords, summarizeChanges } from "@/lib/offering-audit";

const wireSchema = z.object({
  offering_id: z.string().uuid(),
  bank_name: z.string().trim().max(160).default(""),
  bank_address: z.string().trim().max(240).default(""),
  beneficiary_address: z.string().trim().max(240).default(""),
  account_name: z.string().trim().max(160).default(""),
  account_number: z.string().trim().max(64).default(""),
  routing_number: z.string().trim().max(64).default(""),
  swift: z.string().trim().max(32).default(""),
  memo: z.string().trim().max(240).default(""),
  wire_scope: z.preprocess((v) => (v ? v : undefined), z.enum(["domestic", "international", "both"]).default("domestic")),
  intl_bank_name: z.string().trim().max(160).default(""),
  intl_account_name: z.string().trim().max(160).default(""),
  intl_account_number: z.string().trim().max(64).default(""),
  intermediary_bank: z.string().trim().max(160).default(""),
  intermediary_swift: z.string().trim().max(32).default(""),
  intermediary_routing: z.string().trim().max(64).default(""),
  intermediary_account: z.string().trim().max(64).default(""),
  intl_memo: z.string().trim().max(240).default(""),
  accepts_wire: z.enum(["yes", ""]).default(""),
  accepts_ach: z.enum(["yes", ""]).default(""),
});

async function managedOfferingIds(supabase: any, userId: string) {
  const { data: roles } = await supabase
    .from("user_roles")
    .select("role")
    .eq("user_id", userId);
  const isAdmin = (roles ?? []).some((r: any) => r.role === "admin");
  if (isAdmin) return { isAdmin, offeringIds: null as string[] | null };

  const { exactManagerFundIds, fundAccessDb } = await import("@/lib/fund-access.server");
  return { isAdmin, offeringIds: await exactManagerFundIds(await fundAccessDb(), userId) };
}

export const listManagedWireInstructions = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { isAdmin, offeringIds } = await managedOfferingIds(context.supabase, context.userId);
    if (!isAdmin && (offeringIds ?? []).length === 0) {
      return { canEdit: false, isAdmin, funds: [] as any[] };
    }

    let query = context.supabase
      .from("offerings")
      .select("id, name, slug, reg_type, min_investment_cents, is_open")
      .order("name", { ascending: true });
    if (!isAdmin) query = query.in("id", offeringIds ?? []);

    const { data: offerings, error } = await query;
    if (error) throw new Error(error.message);

    const { data: wireRows } = await context.supabase.rpc("list_wire_instructions");
    const wireByOffering = new Map<string, { details: Record<string, string>; updated_at: string | null }>(
      (wireRows ?? []).map((w: any) => [
        w.offering_id as string,
        { details: (w.details ?? {}) as Record<string, string>, updated_at: w.updated_at ?? null },
      ]),
    );

    return {
      canEdit: true,
      isAdmin,
      funds: (offerings ?? []).map((o: any) => ({
        ...o,
        wire_instructions: wireByOffering.get(o.id)?.details ?? {},
        wire_updated_at: wireByOffering.get(o.id)?.updated_at ?? null,
      })),
    };
  });

const maskAccount = (value: string) => {
  const digits = value.replace(/\s+/g, "");
  if (!digits) return "";
  return digits.length <= 4 ? digits : `••••${digits.slice(-4)}`;
};

export const getFundWireInstructions = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) => z.object({ offering_id: z.string().uuid() }).parse(data))
  .handler(async ({ context, data }) => {
    const { isAdmin, offeringIds } = await managedOfferingIds(context.supabase, context.userId);
    if (!isAdmin && !(offeringIds ?? []).includes(data.offering_id)) {
      throw new Error("Wire instructions are available to Harmonious staff and managers of this fund.");
    }

    const { data: row, error } = await context.supabase
      .rpc("get_wire_instructions", { p_offering_id: data.offering_id })
      .maybeSingle();
    if (error) throw new Error(error.message);

    const details = ((row as any)?.details ?? {}) as Record<string, string>;
    const masked = { ...details, account_number: maskAccount(String(details["account_number"] ?? "")) };
    const hasAny = Object.values(masked).some((v) => String(v ?? "").trim() !== "");
    return { details: masked, updated_at: (row as any)?.updated_at ?? null, hasAny };
  });

export const saveManagedWireInstructions = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) => wireSchema.parse(data))
  .handler(async ({ context, data }) => {
    const { isAdmin } = await managedOfferingIds(context.supabase, context.userId);
    // Banking is entered by Harmonious in Fund Setup (versioned, maker-checker).
    // Fund Managers see a masked summary only and cannot write bank details.
    if (!isAdmin) {
      throw new Error("Bank details are entered and verified by Harmonious. Contact your Harmonious team to change them.");
    }

    const next = Object.fromEntries(
      WIRE_FIELDS.map((field) => [field, String((data as any)[field] ?? "").trim()]),
    ) as Record<string, string>;

    const { data: existing } = await context.supabase
      .rpc("get_wire_instructions", { p_offering_id: data.offering_id })
      .maybeSingle();
    const previous = ((existing as any)?.details ?? {}) as Record<string, unknown>;

    const details = Object.fromEntries(Object.entries(next).filter(([, v]) => v !== ""));

    const { error } = await context.supabase.rpc("save_wire_instructions", {
      p_offering_id: data.offering_id,
      p_details: details as any,
    });
    if (error) throw new Error(error.message);
    await (await import("@/lib/fund-setup.server")).syncFundFacts(data.offering_id);
    // One step: the authorized person saving the bank details is the approval; the new version is active for investors at once.
    {
      const p3 = await import("@/lib/fund-setup-phase3.server");
      const latest = (await p3.bankVersions(context.supabase, data.offering_id)).sort((a, b) => b.version - a.version)[0];
      if (latest && latest.status === "pending_verification") {
        await p3.reviewBankVersion(context.supabase, context.userId, { offeringId: data.offering_id, version: latest.version, decision: "verify", method: "Entered by an authorized person" });
      }
    }

    const changes = diffRecords(previous, next, [...WIRE_FIELDS]);
    if (changes.length > 0) {
      try {
        const { data: profile } = await context.supabase
          .from("profiles")
          .select("legal_name, email")
          .eq("user_id", context.userId)
          .maybeSingle();
        await context.supabase.from("offering_audit_events").insert({
          offering_id: data.offering_id,
          event_type: "wire_updated",
          changes,
          summary: summarizeChanges("wire_updated", changes),
          actor_id: context.userId,
          actor_name: (profile as any)?.legal_name ?? null,
          actor_email:
            (profile as any)?.email ?? ((context.claims as any)?.email as string | undefined) ?? null,
        });
      } catch (err) {
        console.error("wire audit insert failed", err);
      }
    }

    return { ok: true, changed: changes.length };
  });
