import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { requireSupabaseAuth } from "@/lib/require-auth";
import { INVESTOR_REMINDER_CHOICES, SUMMARY_FREQUENCIES } from "@/lib/manager-board-model";

const item = z.object({ fundId: z.string().uuid(), onboardingId: z.string().uuid(), itemKey: z.string().min(1).max(80).regex(/^[a-z_]+$/) });

/** Where every investor in one fund stands, for that fund's manager, team or Harmonious. */
export const managerBoardFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(z.object({ fundId: z.string().uuid() }).parse)
  .handler(async ({ data, context }) => (await import("@/lib/manager-board.server")).managerBoard(context.userId, data.fundId));

/** One reminder about one open item, at most once every 7 days. */
export const sendItemReminderFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(item.parse)
  .handler(async ({ data, context }) => (await import("@/lib/manager-board.server")).sendItemReminder(context.userId, data.fundId, data.onboardingId, data.itemKey, "manager"));

export const askHarmoniousAboutItemFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(item.extend({ note: z.string().max(2000) }).parse)
  .handler(async ({ data, context }) => (await import("@/lib/manager-board.server")).askHarmoniousAboutItem(context.userId, data.fundId, data.onboardingId, data.itemKey, data.note));

export const saveAttentionSettingsFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(z.object({ fundId: z.string().uuid(), needsYou: z.boolean(), stalled: z.boolean(), summary: z.enum(SUMMARY_FREQUENCIES), investorReminders: z.enum(INVESTOR_REMINDER_CHOICES) }).parse)
  .handler(async ({ data, context }) => {
    const { fundId, ...settings } = data;
    return (await import("@/lib/manager-board.server")).saveAttentionSettings(context.userId, fundId, settings);
  });
