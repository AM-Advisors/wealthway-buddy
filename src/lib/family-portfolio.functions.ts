import { createServerFn } from '@tanstack/react-start';
import { z } from 'zod';
import { requireSupabaseAuth } from './require-auth';
import { RELATIONSHIPS, SHARING } from './family-portfolio';
import { WEALTH_ASSET_CLASSES } from './wealth-services';

const uuid = z.string().uuid();
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const today = () => new Date().toISOString().slice(0, 10);

export const listMyFamilies = createServerFn({ method: 'GET' }).middleware([requireSupabaseAuth])
  .handler(async ({ context }) => (await import('./family-portfolio.server')).myFamilies(context.userId));
export const createWealthFamily = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ name: z.string().trim().min(1).max(120) }).parse(d))
  .handler(async ({ context, data }) => (await import('./family-portfolio.server')).createFamily(context.userId, data.name));
export const addWealthFamilyMember = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ familyId: uuid, name: z.string().trim().min(1).max(160), relationship: z.enum(RELATIONSHIPS), email: z.string().trim().email().max(254).nullable() }).parse(d))
  .handler(async ({ context, data }) => (await import('./family-portfolio.server')).addMember(context.userId, data));
export const respondToFamilyInvitation = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ memberId: uuid, accept: z.boolean() }).parse(d))
  .handler(async ({ context, data }) => (await import('./family-portfolio.server')).respondToInvitation(context.userId, data));
export const setMyFamilySharing = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ familyId: uuid, sharing: z.enum(SHARING), leadMayEdit: z.boolean() }).parse(d))
  .handler(async ({ context, data }) => (await import('./family-portfolio.server')).setMySharing(context.userId, data));
export const removeWealthFamilyMember = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ familyId: uuid, memberId: uuid }).parse(d))
  .handler(async ({ context, data }) => (await import('./family-portfolio.server')).removeMember(context.userId, data));
export const changeWealthFamilyLead = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ familyId: uuid, memberId: uuid }).parse(d))
  .handler(async ({ context, data }) => (await import('./family-portfolio.server')).changeLead(context.userId, data));
export const getWealthFamilyView = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ familyId: uuid }).parse(d))
  .handler(async ({ context, data }) => (await import('./family-portfolio.server')).familyView(context.userId, data.familyId));
export const saveHoldingForFamilyMember = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ familyId: uuid, memberId: uuid, name: z.string().trim().min(1).max(160), assetClass: z.enum(WEALTH_ASSET_CLASSES), currency: z.string().regex(/^[A-Z]{3}$/), valueCents: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER).nullable(), asOf: date.refine(v => v <= today(), 'The value date cannot be in the future.'), sourceNote: z.string().trim().min(3).max(900) }).parse(d))
  .handler(async ({ context, data }) => (await import('./family-portfolio.server')).saveHoldingForMember(context.userId, data));
