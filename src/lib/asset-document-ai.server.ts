// Server-only AI call for one already-authorized asset document. Nothing is stored here.
import { GatewayError, PaymentRequiredError, PermissionDeniedError, RateLimitError, streamResponse } from "@lovable.dev/ai-gateway";
import { ASSET_DOCUMENT_AI_TEXT_LIMIT, ASSET_DOCUMENT_READER_INSTRUCTIONS, ASSET_DOCUMENT_READER_SCHEMA, normalizeAssetDocumentReading, type AssetDocumentReading } from "@/lib/asset-document-reader";
import { ASSET_INTAKE_INSTRUCTIONS, ASSET_INTAKE_SCHEMA, normalizeAssetIntake, type IntakeReading } from "@/lib/asset-intake";
import { officeTextParts, wordXmlToText } from "@/lib/office-text";

const MODEL = "openai/gpt-6.1-sol";
const DOCX = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
const XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
const PPTX = "application/vnd.openxmlformats-officedocument.presentationml.presentation";

function arrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}
function base64(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}

export async function assetDocumentTextForReading(bytes: Uint8Array, contentType: string, fileName: string): Promise<{ text: string; truncated: boolean }> {
  let text = "";
  if (contentType === DOCX) {
    const JSZip = (await import("jszip")).default;
    const zip = await JSZip.loadAsync(arrayBuffer(bytes));
    const document = zip.file("word/document.xml");
    if (!document) throw new Error("This Word file has no readable document text.");
    text = wordXmlToText(await document.async("string"));
  } else if ([XLSX, PPTX].includes(contentType)) {
    text = (await officeTextParts(arrayBuffer(bytes), contentType, fileName)).join("\n\n");
  } else {
    text = new TextDecoder().decode(bytes);
  }
  if (!text.trim()) throw new Error("This file has no readable text. Open the original or add a clearer copy.");
  return { text: text.slice(0, ASSET_DOCUMENT_AI_TEXT_LIMIT), truncated: text.length > ASSET_DOCUMENT_AI_TEXT_LIMIT };
}

class ReaderRefusal extends Error {}

/** One strict-JSON reading of the supplied bytes, held in memory only. Authorization happens in the caller. */
async function readJson(input: { bytes: Uint8Array; contentType: string; fileName: string; instructions: string; schema: unknown; schemaName: string; context: string }): Promise<{ json: unknown; truncated: boolean }> {
  const direct = input.contentType === "application/pdf" || input.contentType.startsWith("image/");
  const converted = direct ? null : await assetDocumentTextForReading(input.bytes, input.contentType, input.fileName);
  const encoded = direct ? base64(input.bytes) : null;
  const file = input.contentType === "application/pdf"
    ? { type: "input_file" as const, filename: "asset-document.pdf", file_data: `data:application/pdf;base64,${encoded ?? ""}` }
    : direct
      ? { type: "input_image" as const, image_url: `data:${input.contentType};base64,${encoded ?? ""}`, detail: "high" as const }
      : { type: "input_text" as const, text: `Document text:\n${converted?.text ?? ""}` };
  const context = `${input.context}${converted?.truncated ? `\nOnly the first ${ASSET_DOCUMENT_AI_TEXT_LIMIT} text characters were supplied. State in reviewPoints that the reading is partial.` : ""}\nReturn the reading as JSON.`;
  try {
    const stream = await streamResponse({
      model: MODEL,
      reasoning: { effort: "low" },
      instructions: input.instructions,
      input: [{ role: "user", content: [file, { type: "input_text", text: context }] }],
      text: { format: { type: "json_schema", name: input.schemaName, strict: true, schema: input.schema as Record<string, unknown> } },
    });
    let text = "";
    let done = "";
    let completed = false;
    for await (const event of stream) {
      if (event.type === "response.output_text.delta") text += event.delta;
      else if (event.type === "response.output_text.done") done = event.text;
      else if (event.type === "response.completed") completed = true;
      else if (event.type === "response.refusal.done") throw new ReaderRefusal(event.refusal);
      else if (event.type === "response.incomplete") {
        if (event.response.incomplete_details?.reason === "content_filter") throw new ReaderRefusal("Content filter");
        throw new Error("The reading was incomplete. Open the original or try a clearer copy.");
      }
    }
    if (!completed) throw new Error("The reading did not finish. Please try again.");
    const output = done || text;
    if (!output.trim()) throw new Error("The document reader returned nothing. Open the original instead.");
    return { json: JSON.parse(output), truncated: converted?.truncated ?? false };
  } catch (error) {
    if (error instanceof ReaderRefusal) throw new Error("This document can't be read automatically. Open the original instead.");
    if (error instanceof PaymentRequiredError) throw new Error("Document reading is paused because AI credits have run out.");
    if (error instanceof RateLimitError) throw new Error("Document reading is busy. Wait a minute and try again.");
    if (error instanceof PermissionDeniedError) throw new Error("Document reading isn't enabled for this workspace.");
    if (error instanceof GatewayError) {
      if (error.remote?.code === "content_filter") throw new Error("This document can't be read automatically. Open the original instead.");
      console.error("[asset-document-reader]", error.code, error.httpStatus, error.ids);
      throw new Error("The document couldn't be read right now. Open the original or try again later.");
    }
    if (error instanceof SyntaxError) throw new Error("The reading couldn't be understood. Open the original or try again.");
    throw error;
  }
}

/** Reads the supplied bytes in memory. Authorization and storage download happen in the caller. */
export async function readAssetDocumentWithAi(input: {
  bytes: Uint8Array;
  contentType: string;
  fileName: string;
  documentTitle: string;
  documentKind: string;
  assetName: string;
}): Promise<AssetDocumentReading> {
  const { json, truncated } = await readJson({
    bytes: input.bytes, contentType: input.contentType, fileName: input.fileName,
    instructions: ASSET_DOCUMENT_READER_INSTRUCTIONS, schema: ASSET_DOCUMENT_READER_SCHEMA, schemaName: "asset_document_reading",
    context: `Asset: ${input.assetName.slice(0, 200)}\nDocument title: ${input.documentTitle.slice(0, 200)}\nRecorded document type: ${input.documentKind.slice(0, 100)}\nFile name: ${input.fileName.slice(0, 200)}`,
  });
  return normalizeAssetDocumentReading(json, input.documentKind, truncated);
}

/** Suggested asset details from one agreement. Nothing is saved; a person reviews every answer. */
export async function readAssetIntakeWithAi(input: { bytes: Uint8Array; contentType: string; fileName: string; fundName: string }): Promise<IntakeReading> {
  const { json, truncated } = await readJson({
    bytes: input.bytes, contentType: input.contentType, fileName: input.fileName,
    instructions: ASSET_INTAKE_INSTRUCTIONS, schema: ASSET_INTAKE_SCHEMA, schemaName: "asset_intake_reading",
    context: `The fund reading this document: ${input.fundName.slice(0, 200)}\nFile name: ${input.fileName.slice(0, 200)}`,
  });
  return normalizeAssetIntake(json, truncated);
}
