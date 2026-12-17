import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth, requireSupabaseAuthUnverified } from "@/lib/require-auth";

export const getEmployees = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => (await import("@/lib/staff-directory.server")).listEmployees(context.userId));

export const getEmployeeActivity = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((d) => z.object({ userId: z.string().uuid() }).parse(d))
  .handler(async ({ context, data }) => (await import("@/lib/staff-directory.server")).employeeActivity(context.userId, data.userId));

export const assignManager = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d) => z.object({ userId: z.string().uuid(), managerId: z.string().uuid().nullable() }).parse(d))
  .handler(async ({ context, data }) => (await import("@/lib/staff-directory.server")).setManager(context.userId, data.userId, data.managerId));

const activityEvent = z.object({ kind: z.enum(["page", "action", "click"]), path: z.string().max(300), label: z.string().max(200).nullable() });

// Signed-in but not yet identity-verified accounts are recorded too (their own clicks only), so onboarding activity is never lost.
export const recordStaffActivity = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuthUnverified])
  .validator((d) => activityEvent.parse(d))
  .handler(async ({ context, data }) => (await import("@/lib/staff-directory.server")).logActivity(context.userId, data.kind, data.path, data.label));

// The browser groups its own page/click events; the verified session still supplies the only user id.
export const recordStaffActivities = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuthUnverified])
  .validator((d) => z.object({ events: z.array(activityEvent).min(1).max(50) }).parse(d))
  .handler(async ({ context, data }) => (await import("@/lib/staff-directory.server")).logActivities(context.userId, data.events));

export const getTeamDashboard = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((d) => z.object({ team: z.enum(["operations", "finance", "compliance", "marketing", "leadership"]) }).parse(d))
  .handler(async ({ context, data }) => (await import("@/lib/staff-directory.server")).teamDashboard(context.userId, data.team));

export const getFinanceOverview = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => (await import("@/lib/staff-directory.server")).financeOverview(context.userId));
