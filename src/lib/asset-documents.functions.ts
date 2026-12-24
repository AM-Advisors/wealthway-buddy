import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/lib/require-auth";
import { ASSET_DOCUMENT_KINDS } from "@/lib/asset-documents";
import { PORTFOLIO_ASSET_CLASSES } from "@/lib/valuation-model";

const srv = () => import("@/lib/asset-documents.server");
const uuid = z.string().uuid();
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const fund = z.object({ fundId: uuid });

export const assetDetailFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(fund.extend({ assetId: uuid }).parse)
  .handler(async ({ data, context }) =>
    (await srv()).assetDetail(context.userId, data.fundId, data.assetId),
  );

export const assetDocumentCountsFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(fund.parse)
  .handler(async ({ data, context }) =>
    (await srv()).assetDocumentCounts(context.userId, data.fundId),
  );

export const uploadAssetDocumentFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(
    fund.extend({
      assetId: uuid,
      kind: z.enum(ASSET_DOCUMENT_KINDS),
      title: z.string().trim().max(200).nullable(),
      documentDate: date.nullable(),
      periodLabel: z.string().trim().max(60).nullable(),
      fileName: z.string().min(1).max(200),
      base64: z.string().min(1).max(28_000_000),
      replacesId: uuid.nullable(),
    }).parse,
  )
  .handler(async ({ data, context }) => (await srv()).uploadAssetDocument(context.userId, data));

export const addAssetDocumentLinkFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(
    fund.extend({
      assetId: uuid,
      kind: z.enum(ASSET_DOCUMENT_KINDS),
      title: z.string().trim().max(200).nullable(),
      documentDate: date.nullable(),
      periodLabel: z.string().trim().max(60).nullable(),
      url: z.string().trim().min(1).max(2000),
      replacesId: uuid.nullable(),
    }).parse,
  )
  .handler(async ({ data, context }) => (await srv()).addAssetDocumentLink(context.userId, data));

export const withdrawAssetDocumentLinkFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(fund.extend({ documentId: uuid, reason: z.string().trim().min(5).max(500) }).parse)
  .handler(async ({ data, context }) => (await srv()).withdrawAssetDocumentLink(context.userId, data));

export const openAssetDocumentLinkFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(fund.extend({ documentId: uuid }).parse)
  .handler(async ({ data, context }) => (await srv()).openAssetDocumentLink(context.userId, data));

export const withdrawAssetDocumentFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(fund.extend({ documentId: uuid, reason: z.string().trim().min(5).max(500) }).parse)
  .handler(async ({ data, context }) => (await srv()).withdrawAssetDocument(context.userId, data));

export const openAssetDocumentFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(fund.extend({ documentId: uuid }).parse)
  .handler(async ({ data, context }) => (await srv()).openAssetDocument(context.userId, data));

export const readAssetDocumentFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(fund.extend({ documentId: uuid }).parse)
  .handler(async ({ data, context }) => (await srv()).readAssetDocument(context.userId, data));

export const openValueDocumentFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(fund.extend({ evidenceId: uuid }).parse)
  .handler(async ({ data, context }) => (await srv()).openValueDocument(context.userId, data));

export const updateFundAssetFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(
    fund.extend({
      assetId: uuid,
      assetName: z.string().trim().min(1).max(200),
      issuerName: z.string().trim().min(1).max(200),
      assetClass: z.enum(PORTFOLIO_ASSET_CLASSES),
      instrument: z.string().trim().max(100).nullable(),
      acquisitionDate: date.nullable(),
      quantity: z.number().min(0).nullable(),
      ownershipPct: z.number().min(0).max(100).nullable(),
      costBasisCents: z.number().int().min(0).max(1e13),
      note: z.string().trim().max(2000).nullable(),
    }).parse,
  )
  .handler(async ({ data, context }) => (await srv()).updateAsset(context.userId, data));

export const assetShelfFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(fund.parse)
  .handler(async ({ data, context }) => (await srv()).assetShelf(context.userId, data.fundId));
