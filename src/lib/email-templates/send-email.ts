import * as React from 'react'
import { render } from '@react-email/render'
import { TEMPLATES } from './registry'
import { releaseSendKey, reserveSendKey } from '@/lib/email-send-keys.server'

// Server-only: reads LOVABLE_API_KEY and BREVO_API_KEY. Never import from client components.

const BREVO_GATEWAY_URL = 'https://connector-gateway.lovable.dev/brevo'

// Configuration baked in at scaffold time
const SITE_NAME = "Harmonious"
// FROM_DOMAIN is the domain shown in the From: header. It must be a sender
// domain verified in the Brevo account, or sends will be rejected.
const FROM_DOMAIN = "harmonious.co"

export type SendTemplateEmailResult =
  | { sent: true; messageId?: string | null; inboxMessageId?: string | null }
  | { sent: false; reason: 'recipient_suppressed' }

export interface SendTemplateEmailOptions {
  /** Event-bound notices: once per idempotencyKey, opt-outs honored; Brevo first, built-in sender as fallback. */
  managed?: boolean
  templateData?: Record<string, any>
  /** Dedupes retries of the same logical send; defaults to a random UUID (no dedupe). */
  idempotencyKey?: string
  replyTo?: string
  /** Optional CC recipient(s) (e.g. operations@harmonious.co on client reminders). */
  cc?: string | string[]
  /** Files to attach (bytes). */
  attachments?: { filename: string; content: Uint8Array }[]
  /** Also copy into the portal inbox of investors (not only client contacts). */
  inboxForAnyUser?: boolean
  auditTarget?: { kind: string; id: string; actorId: string; label?: string; recipientEmail?: string }
}

interface Rendered { templateName: string; recipient: string; subject: string; html: string; text: string }

const MANAGED_SENDER_DOMAIN = 'notify.harmonious.co'

/** Where a notice goes: Brevo, the built-in sender, or nowhere (opted out / already sent). */
async function brevoFirstRoute(recipient: string, apiKey: string, templateName: string, idempotencyKey: string | undefined): Promise<'brevo' | 'managed' | 'opted_out' | 'duplicate'> {
  try {
    const { getEmailUnsubscribe } = await import('@lovable.dev/email-js')
    const state = await getEmailUnsubscribe({ recipient, domain: MANAGED_SENDER_DOMAIN }, { apiKey })
    if (!state.subscribed) return 'opted_out'
  } catch {
    // Opt-out state unknown: the built-in sender enforces it itself.
    return 'managed'
  }
  if (!idempotencyKey) return 'brevo'
  const reservation = await reserveSendKey(idempotencyKey, templateName)
  if (reservation === 'duplicate') return 'duplicate'
  return reservation === 'reserved' ? 'brevo' : 'managed'
}

async function sendViaBrevo(c: Rendered, options: SendTemplateEmailOptions, apiKey: string, brevoKey: string): Promise<string | null> {
  const response = await fetch(`${BREVO_GATEWAY_URL}/smtp/email`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
      'X-Connection-Api-Key': brevoKey,
    },
    body: JSON.stringify({
      sender: { name: SITE_NAME, email: `noreply@${FROM_DOMAIN}` },
      to: [{ email: c.recipient }],
      ...(options.cc ? { cc: (Array.isArray(options.cc) ? options.cc : [options.cc]).map((email) => ({ email })) } : {}),
      subject: c.subject,
      htmlContent: c.html,
      textContent: c.text,
      tags: [c.templateName],
      ...(options.replyTo ? { replyTo: { email: options.replyTo } } : {}),
      ...(options.attachments?.length ? { attachment: options.attachments.map((a) => ({ name: a.filename, content: Buffer.from(a.content).toString('base64') })) } : {}),
      headers: { 'X-Idempotency-Key': options.idempotencyKey || crypto.randomUUID() },
    }),
  })
  if (!response.ok) {
    const errorBody = await response.text()
    console.error(`[send-email] Brevo send failed [${response.status}]: ${errorBody}`)
    throw new Error(`Brevo send failed [${response.status}]: ${errorBody}`)
  }
  const payload = await response.json() as { messageId?: string }
  return payload.messageId ?? null
}

async function sendViaManaged(c: Rendered, options: SendTemplateEmailOptions, apiKey: string): Promise<string | null | 'suppressed'> {
  const { sendLovableEmail } = await import('@lovable.dev/email-js')
  const result = await sendLovableEmail({
    to: c.recipient,
    from: `"${SITE_NAME}" <noreply@harmonious.co>`,
    sender_domain: MANAGED_SENDER_DOMAIN,
    subject: c.subject, html: c.html, text: c.text, label: c.templateName, purpose: 'transactional', idempotency_key: options.idempotencyKey || crypto.randomUUID(),
    ...(options.replyTo ? { reply_to: options.replyTo } : {}),
  }, { apiKey, ...(options.idempotencyKey ? { idempotencyKey: options.idempotencyKey } : {}) }).catch((error: unknown) => {
    if (error && typeof error === 'object' && 'code' in error && error.code === 'recipient_suppressed') {
      return { success: false, status: 'recipient_suppressed', message_id: undefined }
    }
    throw error
  })
  if (result.status === 'recipient_suppressed' || result.status === 'suppressed') return 'suppressed'
  if (!result.success) throw new Error('The approval email could not be sent.')
  return result.message_id ?? null
}

/**
 * Renders a registered template and sends it through Brevo (via the
 * connector gateway). Any failure throws with the provider's status and
 * message so callers can branch on it.
 */
export async function sendTemplateEmail(
  templateName: string,
  to: string,
  options: SendTemplateEmailOptions = {}
): Promise<SendTemplateEmailResult> {
  const apiKey = process.env['LOVABLE_API_KEY']
  if (!apiKey) {
    throw new Error('LOVABLE_API_KEY is not configured')
  }
  const brevoKey = process.env['BREVO_API_KEY']
  if (!brevoKey && !options.managed) {
    throw new Error('BREVO_API_KEY is not configured')
  }

  const template = TEMPLATES[templateName]
  if (!template) {
    throw new Error(
      `Template '${templateName}' not found. Available: ${Object.keys(TEMPLATES).join(', ')}`
    )
  }

  // Template-level `to` takes precedence - notification templates always
  // send to their fixed address.
  const recipient = template.to || to
  if (!recipient) {
    throw new Error('Recipient is required (the template defines no fixed recipient)')
  }

  const templateData = options.templateData ?? {}
  const element = React.createElement(template.component, templateData)
  const html = await render(element)
  const text = await render(element, { plainText: true })
  const subject =
    typeof template.subject === 'function'
      ? template.subject(templateData)
      : template.subject

  const content: Rendered = { templateName, recipient, subject, html, text }
  let messageId: string | null = null
  if (options.managed) {
    // Notices leave through Brevo first: some corporate mail filters refuse the
    // built-in sender. The built-in sender remains the fallback, and the route
    // whenever its opt-out list or the once-only ledger cannot be consulted.
    const route = brevoKey ? await brevoFirstRoute(recipient, apiKey, templateName, options.idempotencyKey) : 'managed'
    if (route === 'opted_out') return { sent: false, reason: 'recipient_suppressed' }
    if (route === 'duplicate') return { sent: true, messageId: null, inboxMessageId: null }
    let viaBrevo: string | null | undefined
    if (route === 'brevo' && brevoKey) {
      try {
        viaBrevo = await sendViaBrevo(content, options, apiKey, brevoKey)
      } catch {
        console.error('[send-email] Brevo refused a notice; using the built-in sender', templateName)
      }
    }
    if (viaBrevo !== undefined) {
      messageId = viaBrevo
    } else {
      let managed: Awaited<ReturnType<typeof sendViaManaged>>
      try {
        managed = await sendViaManaged(content, options, apiKey)
      } catch (error) {
        if (route === 'brevo' && options.idempotencyKey) await releaseSendKey(options.idempotencyKey)
        throw error
      }
      if (managed === 'suppressed') {
        if (route === 'brevo' && options.idempotencyKey) await releaseSendKey(options.idempotencyKey)
        return { sent: false, reason: 'recipient_suppressed' }
      }
      messageId = managed
    }
  } else {
    if (!brevoKey) throw new Error('BREVO_API_KEY is not configured')
    try {
      messageId = await sendViaBrevo(content, options, apiKey, brevoKey)
    } catch (error) {
      if (options.auditTarget) {
        const { recordUserEmail } = await import('@/lib/user-email-audit.server')
        await recordUserEmail(options.auditTarget, { sent: false })
      }
      throw error
    }
  }
  if (options.auditTarget) {
    const { recordUserEmail } = await import('@/lib/user-email-audit.server')
    await recordUserEmail(options.auditTarget, { sent: true, messageId })
  }

  // Mirror the email into the recipient's portal inbox when they are a client
  // contact. Best-effort only - the email has already gone out.
  let inboxMessageId: string | null = null
  try {
    const { recordClientInboxCopy } = await import('@/lib/client-inbox.server')
    inboxMessageId = await recordClientInboxCopy({
      recipientEmail: recipient,
      template: templateName,
      subject,
      html,
      text,
      dedupeKey: options.idempotencyKey,
      anyUser: options.inboxForAnyUser,
    })
  } catch (error) {
    console.error('[send-email] inbox copy failed', templateName, error)
  }

  return { sent: true, messageId, inboxMessageId }
}
