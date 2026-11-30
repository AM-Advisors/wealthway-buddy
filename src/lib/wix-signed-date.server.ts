import { generateResponse, GatewayError, PaymentRequiredError, RateLimitError } from "@lovable.dev/ai-gateway";
import { normalizeSignedDate } from "@/lib/wix-investor-import-model";

const MODEL = "openai/gpt-6.1-sol";
const SCHEMA = { type: "object", additionalProperties: false, required: ["subscriber_signed_date"],
  properties: { subscriber_signed_date: { type: ["string", "null"], description: "YYYY-MM-DD, or null when no subscriber signature date is printed" } } };

/** Reads the date the subscriber/investor signed, from the signature block of a signed PDF. Null when unreadable. */
export async function readSubscriberSignedDate(bytes: Uint8Array, fileName: string): Promise<string | null> {
  let bin = ""; for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  try {
    const res = await generateResponse({
      model: MODEL, reasoning: { effort: "low" },
      instructions: "You read signed subscription agreements. Return only the date the SUBSCRIBER (investor) signed, as printed beside the subscriber's signature (usually a 'Date:' line in the subscriber signature block or e-signature certificate). Ignore the fund/manager countersignature date, effective dates and template dates. If no subscriber signature date is printed, return null. Never guess.",
      input: [{ role: "user", content: [
        { type: "input_file", filename: "document.pdf", file_data: `data:application/pdf;base64,${btoa(bin)}` },
        { type: "input_text", text: `File name: ${fileName.slice(0, 120)}. Return the subscriber's signed date as JSON.` }] }],
      text: { format: { type: "json_schema", name: "subscriber_signed_date", strict: true, schema: SCHEMA } },
    });
    let text = "";
    for (const item of res?.output ?? []) { if (item?.type !== "message") continue; for (const c of item.content ?? []) if (c?.type === "output_text") text += c.text ?? ""; }
    return text.trim() ? normalizeSignedDate(JSON.parse(text).subscriber_signed_date) : null;
  } catch (e) {
    if (e instanceof PaymentRequiredError || e instanceof RateLimitError || e instanceof GatewayError) console.error("[wix-signed-date]", (e as GatewayError).code, (e as GatewayError).ids);
    else console.error("[wix-signed-date]", (e as Error).message);
    return null;
  }
}
