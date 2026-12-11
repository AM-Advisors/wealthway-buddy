/**
 * Fund Setup AI reader (server). Reads one fund document in memory with AI, returns
 * normalized suggestions, and applies a person's explicit decision through the existing
 * setup savers only. Staff or that fund's own setup editors; every decision is logged.
 */
import { generateResponse, GatewayError, PaymentRequiredError, RateLimitError } from "@lovable.dev/ai-gateway";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { DOC_READ_MAX_BYTES, DOC_READ_TYPES } from "@/lib/investor-doc-extract-model";
import { FUND_EXTRACT_INSTRUCTIONS, FUND_EXTRACT_SCHEMA, fundField, fundSetupComparisonDetails, normalizeFieldValue, normalizeFundReading, type FundDocReading, type FundFieldKey } from "@/lib/fund-doc-extract-model";
import { parseAddressParts } from "@/lib/address";

const MODEL = "openai/gpt-6.1-sol";
const db = () => supabaseAdmin as any;

export async function assertFundAccess(userId: string, offeringId: string) {
  const { setupActor } = await import("@/lib/fund-setup.server");
  const actor = await setupActor(userId);
  const { fundAccessAllows, fundAccessDb } = await import("@/lib/fund-access.server");
  if (!(await fundAccessAllows(await fundAccessDb(), userId, offeringId, "manager"))) await (await import("./fund-routine-access.server")).assertRoutineFund(db(), userId, offeringId);
  return actor;
}

export async function readFundSetupDocument(userId: string, input: { offeringId: string; fileName: string; contentType: string; base64: string }): Promise<FundDocReading> {
  await assertFundAccess(userId, input.offeringId);
  return readFundDocumentInMemory(input);
}

/** Reads one fund document in memory; callers authorize first. Nothing is stored. */
export async function readFundDocumentInMemory(input: { fileName: string; contentType: string; base64: string }): Promise<FundDocReading> {
  const type = input.contentType === "text/plain" || (DOC_READ_TYPES as readonly string[]).includes(input.contentType) ? input.contentType : null;
  if (!type) throw new Error("Upload a PDF, Word file or photo (PNG, JPG or WEBP).");
  if (Math.floor((input.base64.length * 3) / 4) > DOC_READ_MAX_BYTES) throw new Error("That part is over 10 MB. Upload a smaller copy.");
  const file = type === "text/plain"
    ? { type: "input_text" as const, text: `Document text (from a Word file, no page numbers; use null for page):\n${new TextDecoder().decode(Uint8Array.from(atob(input.base64), (c) => c.charCodeAt(0))).slice(0, 400_000)}` }
    : type === "application/pdf"
    ? { type: "input_file" as const, filename: "document.pdf", file_data: `data:application/pdf;base64,${input.base64}` }
    : { type: "input_image" as const, image_url: `data:${type};base64,${input.base64}`, detail: "high" as const };
  try {
    const res = await generateResponse({
      model: MODEL,
      reasoning: { effort: "low" },
      instructions: FUND_EXTRACT_INSTRUCTIONS,
      input: [{ role: "user", content: [file, { type: "input_text", text: `File name: ${input.fileName.slice(0, 120)}. Return the fund setup details as JSON.` }] }],
      text: { format: { type: "json_schema", name: "fund_setup_details", strict: true, schema: FUND_EXTRACT_SCHEMA as unknown as Record<string, unknown> } },
    });
    if (res?.status === "failed" || res?.status === "incomplete") throw new Error("The document couldn't be read. Try a clearer copy.");
    let text = "";
    for (const item of res?.output ?? []) {
      if (item?.type !== "message") continue;
      for (const c of item.content ?? []) {
        if (c?.type === "refusal") throw new Error("This document couldn't be read automatically. Enter the details by hand.");
        if (c?.type === "output_text") text += c.text ?? "";
      }
    }
    if (!text.trim()) throw new Error("The document couldn't be read. Try a clearer copy.");
    return normalizeFundReading(JSON.parse(text));
  } catch (e) {
    if (e instanceof PaymentRequiredError) throw new Error("Document reading is paused because AI credits have run out.");
    if (e instanceof RateLimitError) throw new Error("Document reading is busy. Wait a minute and try this file again.");
    if (e instanceof GatewayError) {
      console.error("[fund-doc-extract]", e.code, e.httpStatus, e.ids);
      throw new Error(`The document couldn't be read right now [${e.httpStatus ?? e.code}].`);
    }
    if (e instanceof SyntaxError) throw new Error("The document couldn't be read. Try a clearer copy.");
    throw e;
  }
}

const OFFERING_COL: Partial<Record<FundFieldKey, string>> = {
  legalName: "legal_entity_name", gpName: "gp_entity_name", signatoryTitle: "signatory_title", entityType: "entity_type", jurisdiction: "state_formed",
  formationDate: "date_formed", registeredAgent: "registered_agent", principalAddress: "principal_address", arbitrationCity: "arbitration_city",
  arbitrationState: "arbitration_state", targetRaiseCents: "target_raise_cents", maxOfferingCents: "max_offering_cents", minInvestmentCents: "min_investment_cents",
};
const SETUP_COL: Partial<Record<FundFieldKey, string>> = { fiscalYearEnd: "fiscal_year_end", fundTermMonths: "fund_term_months", investmentPeriodMonths: "investment_period_months" };

async function currentEconomics(setupId: string | null) {
  if (!setupId) return { terms: null as any, classes: [] as any[] };
  const { data } = await db().from("fund_economics_versions").select("status, terms, classes, version").eq("setup_id", setupId).order("version", { ascending: false });
  const rows = (data ?? []) as any[];
  const cur = rows.find((v) => v.status === "draft") ?? rows.find((v) => v.status === "approved") ?? null;
  return { terms: cur?.terms ?? null, classes: (cur?.classes ?? []) as any[] };
}

/** Current stored values in the same normalized form the reader produces. */
export async function fundSetupAiCurrentValues(userId: string, offeringId: string, sb?: any) {
  await assertFundAccess(userId, offeringId);
  const [{ data: o }, { data: s }] = await Promise.all([
    db().from("offerings").select("*").eq("id", offeringId).maybeSingle(),
    db().from("fund_setups").select("id, fiscal_year_end, fund_term_months, investment_period_months").eq("offering_id", offeringId).maybeSingle(),
  ]);
  if (!o) throw new Error("Fund not found.");
  const { terms } = await currentEconomics(s?.id ?? null);
  const out: Partial<Record<FundFieldKey, string | null>> = {};
  const str = (v: unknown) => (v == null || v === "" ? null : String(v));
  for (const [k, col] of Object.entries(OFFERING_COL)) out[k as FundFieldKey] = str(o[col!]);
  for (const [k, col] of Object.entries(SETUP_COL)) out[k as FundFieldKey] = str(s?.[col!]);
  Object.assign(out, Object.fromEntries(Object.entries(parseAddressParts(o.principal_address)).map(([k, v]) => [k, str(v)])));
  if (sb) {
    // Caller-scoped RPCs keep tax and banking visibility under their existing authorization.
    const [entity, wire] = await Promise.all([
      sb.rpc("get_offering_entity_details", { p_offering_id: offeringId }).maybeSingle(),
      sb.rpc("get_wire_instructions", { p_offering_id: offeringId }).maybeSingle(),
    ]);
    if (entity.error || wire.error) throw new Error("Current tax or banking details couldn't be loaded. Try again.");
    Object.assign(out, fundSetupComparisonDetails(entity.data?.ein ?? null, wire.data?.details ?? {}));
  }
  // Signatory and client: compared by name so approvals refuse when someone else changed them meanwhile.
  const [{ data: sig }, { data: cl }] = await Promise.all([
    db().from("fund_signatories").select("persons(legal_first_name, legal_last_name, preferred_name), client_contacts(full_name)").eq("offering_id", offeringId).eq("status", "active").eq("is_primary", true).maybeSingle(),
    o.client_id ? db().from("clients").select("legal_name, name").eq("id", o.client_id).maybeSingle() : Promise.resolve({ data: null }),
  ]);
  const sp: any = (sig as any)?.persons;
  out.signatoryName = str((sig as any)?.client_contacts?.full_name ?? (sp ? [sp.legal_first_name, sp.legal_last_name].filter(Boolean).join(" ") || sp.preferred_name : null));
  out.clientName = str((cl as any)?.legal_name ?? (cl as any)?.name);
  out.managementFeePercent = str(terms?.managementFee?.ratePercent);
  out.carryPercent = str(terms?.carry?.ratePercent);
  out.preferredReturnPercent = str(terms?.preferredReturnPercent);
  out.distributionFrequency = str(terms?.distributionFrequency);
  out.orgExpenseTreatment = str(terms?.orgExpenseTreatment);
  const { data: ids } = await db().from("fund_sec_identifiers").select("cik").eq("offering_id", offeringId).maybeSingle();
  out.cik = str(ids?.cik);
  out.firstSaleDate = str(o.first_sale_on);
  return { values: out, hasMultipleClasses: !!o.has_multiple_classes };
}

async function logDecision(userId: string, offeringId: string, detail: Record<string, unknown>) {
  const { data: s } = await db().from("fund_setups").select("id").eq("offering_id", offeringId).maybeSingle();
  if (!s?.id) return;
  await db().from("fund_setup_events").insert({ setup_id: s.id, subject_table: "offerings", subject_id: offeringId, event: "ai_document_suggestion_decided", actor_user_id: userId, detail });
}

/**
 * Applies (approve/update) or records (deny) one AI suggestion. Refuses when the stored value
 * changed since the reader compared it. Saves only through the existing canonical savers, so
 * their own authorization, routine-access and approval rules still apply; fees stay a draft.
 */
export async function applyFundSetupSuggestion(userId: string, input: {
  offeringId: string; field: string; action: "approve" | "update" | "deny"; value: string | null; expectedCurrent: string | null; sources: Array<{ fileName: string; page: number | null }>;
  related?: { email?: string | null | undefined; title?: string | null | undefined } | undefined;
}, sb?: any) {
  const f = fundField(input.field);
  if (!f) throw new Error("Unknown setup detail.");
  if (f.target === "reference" && input.action !== "deny") throw new Error(`${f.label} is shown for reference. Enter it on its own setup step.`);
  const sources = input.sources.slice(0, 10).map((s) => ({ fileName: String(s.fileName).slice(0, 200), page: s.page ?? null }));
  if (input.action === "deny") {
    await assertFundAccess(userId, input.offeringId);
    await logDecision(userId, input.offeringId, { field: f.key, action: "deny", sources });
    return { ok: true };
  }
  const value = normalizeFieldValue(f.kind, input.value);
  if (value == null) throw new Error(`Enter a valid ${f.label.toLowerCase()}.`);
  if (f.target === "secure") {
    // Fund EIN: stored only through the encrypted entity-details saver, and only when none is recorded yet.
    await assertFundAccess(userId, input.offeringId);
    if (!sb) throw new Error("Sign in again to save this.");
    if (value.length !== 9) throw new Error("An EIN has 9 digits.");
    const { data: cur } = await sb.rpc("get_offering_entity_details", { p_offering_id: input.offeringId }).maybeSingle();
    if (cur?.has_ein && String(cur?.ein ?? "").replace(/\D/g, "")) throw new Error("This fund already has an EIN. Change it on the Tax step.");
    const { error } = await sb.rpc("save_offering_entity_details", { p_offering_id: input.offeringId, p_has_ein: true, p_ein: `${value.slice(0, 2)}-${value.slice(2)}`, p_ss4: cur?.ss4 ?? {} });
    if (error) throw new Error("The EIN couldn't be saved.");
    await (await import("@/lib/fund-setup.server")).syncFundFacts(input.offeringId);
    await logDecision(userId, input.offeringId, { field: f.key, action: input.action, value: `ending ${value.slice(-4)}`, sources });
    return { ok: true };
  }
  const { values } = await fundSetupAiCurrentValues(userId, input.offeringId);
  const now = values[f.key as FundFieldKey] ?? null;
  if ((now ?? null) !== (input.expectedCurrent ?? null)) throw new Error(`${f.label} was changed by someone else. Read the documents again to compare.`);

  const engine = await import("@/lib/fund-setup-canonical.server");
  if (f.target === "signatory") {
    // Adds the fund's signatory through the same contact + person resolution as the client's fund request.
    if (now != null) throw new Error("This fund already has a signatory. Change it on the Signatories step.");
    const email = signatoryEmailFor(input.related?.email);
    const { addRequestedSignatory } = await import("@/lib/fund-signatories.server");
    const r = await addRequestedSignatory(userId, input.offeringId, { fullName: value, email, title: input.related?.title ?? null });
    if (!r.added) throw new Error(r.note ?? "The signatory couldn't be added. Add them on the Signatories step.");
  } else if (f.target === "client") {
    // Linking a fund to a client decides who can see it, so only Harmonious staff do it, and never over an existing link.
    const actor = await assertFundAccess(userId, input.offeringId);
    if (!actor.isStaff) throw new Error("Only Harmonious staff can link a fund to a client.");
    const { data: o } = await db().from("offerings").select("client_id").eq("id", input.offeringId).maybeSingle();
    if (o?.client_id) throw new Error("This fund is already linked to a client.");
    const { data: matches } = await db().from("clients").select("id").ilike("legal_name", value.replace(/[%_]/g, "\\$&")).limit(2);
    if ((matches ?? []).length > 1) throw new Error("More than one client has this name. Link the fund on its Setup page instead.");
    let clientId = (matches?.[0] as any)?.id as string | undefined;
    if (!clientId) {
      const { data: c, error } = await db().from("clients").insert({ name: value, legal_name: value, status: "active" } as any).select("id").single();
      if (error || !c) throw new Error("Couldn't add the client.");
      clientId = c.id as string;
    }
    const { error } = await db().from("offerings").update({ client_id: clientId } as any).eq("id", input.offeringId).is("client_id", null);
    if (error) throw new Error("Couldn't link the fund to the client.");
    const contact = signatoryEmailFor(input.related?.email);
    if (contact) {
      const { data: has } = await db().from("client_contacts").select("id").eq("client_id", clientId).ilike("email", contact).limit(1);
      if (!(has ?? []).length) await db().from("client_contacts").insert({ client_id: clientId, full_name: contact, email: contact, designations: [], status: "active", created_by: userId, added_for_offering_id: input.offeringId } as any);
    }
  } else if (f.target === "legal_name") {
    await engine.changeLegalName(userId, { offeringId: input.offeringId, legalName: value, reason: `From fund documents: ${sources.map((s) => s.fileName).join(", ")}`.slice(0, 500) });
  } else if (f.target === "offering") {
    const map: Record<string, string> = { gpName: "gpName", signatoryTitle: "signatoryTitle", entityType: "entityType", jurisdiction: "jurisdiction", formationDate: "formationDate", registeredAgent: "registeredAgent", principalAddress: "principalAddress", arbitrationCity: "arbitrationCity", arbitrationState: "arbitrationState", targetRaiseCents: "targetRaiseCents", maxOfferingCents: "maxOfferingCents", minInvestmentCents: "minInvestmentCents" };
    const v = f.kind === "cents" ? Number(value) : value;
    await engine.saveFundSetupFields(userId, { offeringId: input.offeringId, fields: { [map[f.key] as string]: v } });
  } else if (f.target === "address") {
    // Reuse the form's partial-address merge, keeping all untouched components.
    await (await import("@/lib/fund-manager-submissions.server")).applySection(sb, userId, {
      offering_id: input.offeringId, section: "fund_details", payload: { [f.key]: value },
    });
  } else if (f.target === "setup") {
    const v = f.kind === "months" ? Number(value) : value;
    await engine.saveFundSetupFields(userId, { offeringId: input.offeringId, fields: {}, setupFields: { [f.key]: v } as any });
  } else if (f.target === "economics") {
    const { data: s } = await db().from("fund_setups").select("id").eq("offering_id", input.offeringId).maybeSingle();
    const { terms, classes } = await currentEconomics(s?.id ?? null);
    const t: any = { managementFee: null, carry: null, ...(terms ?? {}) };
    const na = (k: string) => (t.notApplicable ?? []).filter((x: string) => x !== k);
    if (f.key === "managementFeePercent") { t.managementFee = { ...(t.managementFee ?? {}), ratePercent: Number(value) }; t.managementFee.basis ||= "committed_capital"; t.managementFee.frequency ||= "one_time"; t.notApplicable = na("managementFee"); }
    if (f.key === "carryPercent") { t.carry = { ...(t.carry ?? {}), ratePercent: Number(value) }; t.notApplicable = na("carry"); }
    if (f.key === "preferredReturnPercent") { t.preferredReturnPercent = Number(value); t.notApplicable = na("preferredReturn"); }
    if (f.key === "distributionFrequency") { t.distributionFrequency = value.slice(0, 100); t.notApplicable = na("distributionFrequency"); }
    if (f.key === "orgExpenseTreatment") { t.orgExpenseTreatment = value.slice(0, 500); t.notApplicable = na("orgExpense"); }
    await engine.saveFundEconomics(userId, { offeringId: input.offeringId, terms: t, classes, changeReason: `${f.label} from fund documents (AI reading, confirmed by a person)` });
  } else if (f.target === "regulatory") {
    // Fills a blank SEC fact only; a recorded CIK or first-sale date changes under Compliance with its reason.
    if (now != null) throw new Error(`${f.label} is already recorded. Change it under Compliance.`);
    const at = new Date().toISOString();
    if (f.key === "cik") {
      const { error } = await db().from("fund_sec_identifiers").upsert({ offering_id: input.offeringId, cik: value, updated_by: userId, updated_at: at } as any);
      if (error) throw new Error("Couldn't save the CIK.");
      await db().from("fund_sec_identifier_events").insert({ offering_id: input.offeringId, actor: userId, action: "saved_cik", reason: "From fund documents (AI reading, confirmed by a person)", old_cik: null, new_cik: value } as any);
    } else if (f.key === "firstSaleDate") {
      const { error } = await db().from("offerings").update({ first_sale_on: value } as any).eq("id", input.offeringId).is("first_sale_on", null);
      if (error) throw new Error("Couldn't save the date of first sale.");
    }
  }
  await logDecision(userId, input.offeringId, { field: f.key, action: input.action, previous: now, value, sources });
  try { await (await import("@/lib/fund-setup-extras.server")).autoCompleteAfterSave({ offeringId: input.offeringId }); } catch { /* best effort */ }
  return { ok: true, value };
}

/** Emails read from documents: a valid address that is never a Harmonious staff address (staff never join fund teams). */
export function signatoryEmailFor(raw: string | null | undefined): string | null {
  const e = String(raw ?? "").trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) return null;
  if (e.endsWith("@harmonious.co")) throw new Error("Harmonious staff can't be added as a fund's signatory or client contact.");
  return e;
}

/** Records that a file could not be read (name, size, type, reason only; never its contents). */
export async function logUnreadableDocument(userId: string, input: { offeringId: string; fileName: string; size: number; type: string; reason: string }) {
  await assertFundAccess(userId, input.offeringId);
  const { data: setup } = await db().from("fund_setups").select("id").eq("offering_id", input.offeringId).maybeSingle();
  if (!setup?.id) return { ok: true };
  await db().from("fund_setup_events").insert({ setup_id: setup.id, subject_table: "offerings", subject_id: input.offeringId, event: "ai_document_unreadable", actor_user_id: userId,
    detail: { fileName: input.fileName.slice(0, 200), size: input.size, type: input.type.slice(0, 120), reason: input.reason.slice(0, 300) } });
  return { ok: true };
}
