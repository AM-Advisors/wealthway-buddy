/** Reads one bank letter in memory with AI and returns suggested banking fields. Nothing is stored or saved. */
import { generateResponse, GatewayError, PaymentRequiredError, RateLimitError } from "@lovable.dev/ai-gateway";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { DOC_READ_MAX_BYTES, DOC_READ_TYPES } from "@/lib/investor-doc-extract-model";
import { BANK_LETTER_INSTRUCTIONS, BANK_LETTER_SCHEMA, normalizeBankLetter, type BankLetterReading } from "@/lib/bank-letter-extract-model";

const MODEL = "openai/gpt-6.1-sol";

export async function readBankLetter(userId: string, input: { offeringId: string; fileName: string; contentType: string; base64: string }): Promise<BankLetterReading> {
  const { fundAccessAllows, fundAccessDb } = await import("@/lib/fund-access.server");
  if (!(await fundAccessAllows(await fundAccessDb(), userId, input.offeringId, "manager"))) await (await import("./fund-routine-access.server")).assertRoutineFund(supabaseAdmin as any, userId, input.offeringId);
  const type = (DOC_READ_TYPES as readonly string[]).includes(input.contentType) ? input.contentType : null;
  if (!type) throw new Error("Upload a PDF or a photo (PNG, JPG or WEBP).");
  if (Math.floor((input.base64.length * 3) / 4) > DOC_READ_MAX_BYTES) throw new Error("That file is over 10 MB. Upload a smaller copy.");
  const file = type === "application/pdf"
    ? { type: "input_file" as const, filename: "letter.pdf", file_data: `data:application/pdf;base64,${input.base64}` }
    : { type: "input_image" as const, image_url: `data:${type};base64,${input.base64}`, detail: "high" as const };
  try {
    const res = await generateResponse({
      model: MODEL,
      reasoning: { effort: "low" },
      instructions: BANK_LETTER_INSTRUCTIONS,
      input: [{ role: "user", content: [file, { type: "input_text", text: "Return the wire details as JSON." }] }],
      text: { format: { type: "json_schema", name: "bank_letter", strict: true, schema: BANK_LETTER_SCHEMA as unknown as Record<string, unknown> } },
    });
    if (res?.status === "failed" || res?.status === "incomplete") throw new Error("The letter couldn't be read. Enter the details by hand.");
    let text = "";
    for (const item of res?.output ?? []) {
      if (item?.type !== "message") continue;
      for (const c of item.content ?? []) {
        if (c?.type === "refusal") throw new Error("The letter couldn't be read. Enter the details by hand.");
        if (c?.type === "output_text") text += c.text ?? "";
      }
    }
    return normalizeBankLetter(JSON.parse(text));
  } catch (e) {
    if (e instanceof PaymentRequiredError) throw new Error("Letter reading is paused because AI credits have run out.");
    if (e instanceof RateLimitError) throw new Error("Letter reading is busy. Wait a minute and try again.");
    if (e instanceof GatewayError) { console.error("[bank-letter-extract]", e.code, e.httpStatus, e.ids); throw new Error("The letter couldn't be read right now."); }
    if (e instanceof SyntaxError) throw new Error("The letter couldn't be read. Enter the details by hand.");
    throw e;
  }
}
