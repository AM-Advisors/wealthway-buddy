import { beforeEach, describe, expect, it, vi } from 'vitest'

const state = vi.hoisted(() => ({
  managedSend: vi.fn(async (_p: any, _o: any): Promise<any> => ({ success: true, message_id: 'managed-message' })),
  unsubscribe: vi.fn(async (): Promise<any> => ({ subscribed: true })),
  reserve: vi.fn(async (): Promise<string> => 'reserved'),
  release: vi.fn(async () => undefined),
}))
vi.mock('@lovable.dev/email-js', () => ({ sendLovableEmail: state.managedSend, getEmailUnsubscribe: state.unsubscribe }))
vi.mock('@/lib/client-inbox.server', () => ({ recordClientInboxCopy: async () => null }))
vi.mock('@/lib/email-send-keys.server', () => ({ reserveSendKey: state.reserve, releaseSendKey: state.release }))
import { sendTemplateEmail } from './email-templates/send-email'

const fetchMock = vi.fn()
const ok = () => new Response(JSON.stringify({ messageId: 'brevo-message' }), { status: 201 })
const send = (key: string | undefined = 'event-one') => sendTemplateEmail('investment-approval', 'synthetic@example.com', {
  managed: true, ...(key ? { idempotencyKey: key } : {}), templateData: { action: 'fund', fundName: 'Synthetic Fund', instructionsAvailable: true },
})

beforeEach(() => {
  vi.stubEnv('LOVABLE_API_KEY', 'synthetic-test-key'); vi.stubEnv('BREVO_API_KEY', 'synthetic-connection-key')
  vi.stubGlobal('fetch', fetchMock)
  fetchMock.mockReset(); fetchMock.mockImplementation(async () => ok())
  state.managedSend.mockReset(); state.managedSend.mockResolvedValue({ success: true, message_id: 'managed-message' })
  state.unsubscribe.mockReset(); state.unsubscribe.mockResolvedValue({ subscribed: true })
  state.reserve.mockReset(); state.reserve.mockResolvedValue('reserved')
  state.release.mockReset()
})

describe('notice delivery: Brevo first, built-in sender as fallback', () => {
  it('sends a notice through Brevo and not the built-in sender', async () => {
    expect(await send()).toMatchObject({ sent: true, messageId: 'brevo-message' })
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(state.managedSend).not.toHaveBeenCalled()
  })
  it('falls back to the built-in sender with the same key when Brevo refuses', async () => {
    fetchMock.mockImplementationOnce(async () => new Response('refused', { status: 500 }))
    expect(await send()).toMatchObject({ sent: true, messageId: 'managed-message' })
    expect(state.managedSend).toHaveBeenCalledTimes(1)
    expect(state.managedSend.mock.calls[0]?.[1]?.idempotencyKey).toBe('event-one')
    expect(state.release).not.toHaveBeenCalled()
  })
  it('never sends the same event twice', async () => {
    state.reserve.mockResolvedValueOnce('duplicate')
    expect(await send()).toMatchObject({ sent: true, messageId: null })
    expect(fetchMock).not.toHaveBeenCalled()
    expect(state.managedSend).not.toHaveBeenCalled()
  })
  it('sends nothing to a recipient who opted out', async () => {
    state.unsubscribe.mockResolvedValueOnce({ subscribed: false })
    expect(await send()).toEqual({ sent: false, reason: 'recipient_suppressed' })
    expect(fetchMock).not.toHaveBeenCalled()
    expect(state.managedSend).not.toHaveBeenCalled()
    expect(state.reserve).not.toHaveBeenCalled()
  })
  it('uses only the built-in sender when opt-out state or the once-only record is unavailable', async () => {
    state.unsubscribe.mockRejectedValueOnce(new Error('unavailable'))
    await send()
    state.reserve.mockResolvedValueOnce('unavailable')
    await send()
    expect(fetchMock).not.toHaveBeenCalled()
    expect(state.managedSend).toHaveBeenCalledTimes(2)
  })
  it('releases the reservation when both senders refuse, so a retry can send', async () => {
    fetchMock.mockImplementationOnce(async () => new Response('refused', { status: 500 }))
    state.managedSend.mockResolvedValueOnce({ success: false, status: 'rejected' })
    await expect(send()).rejects.toThrow('could not be sent')
    expect(state.release).toHaveBeenCalledWith('event-one')
  })
})
