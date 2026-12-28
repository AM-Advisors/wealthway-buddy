// Once-only ledger for notices sent through the alternate provider, which has no
// idempotency of its own. Service-role only; holds keys, never addresses or content.

export type SendKeyReservation = 'reserved' | 'duplicate' | 'unavailable'

/** Reserve a send key before sending. 'unavailable' means the ledger could not be used. */
export async function reserveSendKey(key: string, template: string): Promise<SendKeyReservation> {
  try {
    const { supabaseAdmin } = await import('@/integrations/supabase/client.server')
    const { error } = await (supabaseAdmin as any).from('email_send_keys').insert({ send_key: key, template })
    if (!error) return 'reserved'
    if (error.code === '23505') return 'duplicate'
    console.error('[send-email] send key ledger unavailable', error.code)
    return 'unavailable'
  } catch {
    return 'unavailable'
  }
}

/** Release a reservation after every provider refused, so a later retry can send. */
export async function releaseSendKey(key: string): Promise<void> {
  try {
    const { supabaseAdmin } = await import('@/integrations/supabase/client.server')
    await (supabaseAdmin as any).from('email_send_keys').delete().eq('send_key', key)
  } catch {
    console.error('[send-email] send key release failed')
  }
}
