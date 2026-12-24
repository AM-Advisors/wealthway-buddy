import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/lib/require-auth";
import { INTAKE_DOCUMENT_KINDS } from "@/lib/asset-intake";

const srv = () => import("@/lib/asset-intake.server");
const uuid = z.string().uuid();
const fund = z.object({ fundId: uuid });
const text = (max: number) => z.string().max(max);
const file = z.object({ fileName: z.string().min(1).max(200), base64: z.string().min(1).max(28_000_000), kind: z.enum(INTAKE_DOCUMENT_KINDS) });
const form = z.object({ assetName: text(200), issuerName: text(200), assetClass: text(40), instrument: text(100), acquisitionDate: text(10), cost: text(30), quantity: text(30), ownershipPct: text(12) });

export const readAssetAgreementFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(fund.extend({ fileName: z.string().min(1).max(200), base64: z.string().min(1).max(28_000_000) }).parse)
  .handler(async ({ data, context }) => (await srv()).readAssetAgreement(context.userId, data));

export const saveAssetWithAgreementFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(fund.extend({ existingAssetId: uuid.nullable(), form, note: z.string().trim().max(2000).nullable(), files: z.array(file).max(5), plannedId: uuid.nullable(), proposedId: uuid.nullable() }).parse)
  .handler(async ({ data, context }) => (await srv()).saveAssetWithAgreement(context.userId, data));

export const assetConnectionsFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(fund.parse)
  .handler(async ({ data, context }) => (await srv()).assetConnections(context.userId, data.fundId));

export const assetBankActivityFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(fund.extend({ assetId: uuid }).parse)
  .handler(async ({ data, context }) => (await srv()).assetBankActivity(context.userId, data.fundId, data.assetId));
