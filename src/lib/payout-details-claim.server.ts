import { supabaseAdmin } from "@/integrations/supabase/client.server";

const db = () => supabaseAdmin as any;

/**
 * Bank details a manager or Harmonious entered before the investor had an account
 * move to the investor's account when they create one. Status and verification are untouched.
 */
export async function attachPayoutDetailsToAccount(userId: string, profileIds: Array<string | null | undefined>) {
  const ids = [...new Set(profileIds.filter(Boolean).map(String))];
  if (!ids.length) return;
  await db().from("investor_payment_instructions").update({ investor_user_id: userId }).in("investment_profile_id", ids).is("investor_user_id", null);
  await db().from("payment_instruction_changes").update({ investor_user_id: userId }).in("investment_profile_id", ids).is("investor_user_id", null);
}
