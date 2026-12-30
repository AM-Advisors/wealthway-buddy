/** Emails one investor a link to the Sign step of their own investment. No signing or approval is recorded here. */
const CLOSED = ['declined', 'cancelled', 'closed', 'funded']
/** A manager-pressed request still goes to a funded investor: money can arrive before the tax form, proof or signature (earlier investments, transfers). */
const CLOSED_TO_REQUESTS = ['declined', 'cancelled', 'closed']

/** One fixed request per document. Each opens the investor's own step; nothing is signed, approved or certified by sending. */
export const DOCUMENT_REQUESTS = {
  subscription: { title: 'Your Subscription Agreement', step: 'sign', label: 'Open and sign', steps: ['Sign in to Harmonious', 'Finish any earlier steps shown', 'Review and sign the Subscription Agreement'] },
  tax_form: { title: 'Your tax form (W-9 or W-8)', step: 'sign', label: 'Open tax form', steps: ['Sign in to Harmonious', 'Open the Sign step', 'Complete and sign your tax form'] },
  accreditation: { title: 'Your accreditation proof', step: 'verify', label: 'Open accreditation', steps: ['Sign in to Harmonious', 'Open the Verification step', 'Upload proof or ask your CPA or lawyer to send it'] },
  fund_documents: { title: "The fund's documents", step: 'sign', label: 'Open fund documents', steps: ['Sign in to Harmonious', 'Open the Sign step', 'Read and acknowledge each fund document'] },
} as const
export type DocumentRequestKind = keyof typeof DOCUMENT_REQUESTS

export async function sendSubscriptionSignNotice(db: any, actorId: string, input: { fundId: string; onboardingId: string; kind?: DocumentRequestKind | undefined }) {
  const kind: DocumentRequestKind = input.kind ?? 'subscription'
  const spec = DOCUMENT_REQUESTS[kind]
  // Only that fund's managers or Harmonious staff — general fund membership is not enough.
  const { isStaff } = await import('@/lib/fund-tabs.server')
  const staff = await isStaff(actorId)
  if (!staff) {
    const { fundMembershipAllows } = await import('@/lib/fund-access.server')
    const mgr = await fundMembershipAllows(db, actorId, input.fundId, 'manager').catch(() => false)
    if (!mgr) throw new Error("Only this fund's managers or Harmonious can send this.")
  }
  const { data: ob, error } = await db.from('investor_onboardings')
    .select('id, offering_id, investor_user_id, stage, removed_at').eq('id', input.onboardingId).maybeSingle()
  if (error) throw new Error('Investment unavailable.')
  if (!ob || ob.offering_id !== input.fundId || ob.removed_at) throw new Error('Investment not found for this fund.')
  if (CLOSED_TO_REQUESTS.includes(ob.stage)) throw new Error('This investment is no longer open.')
  // Not invited yet: send their personal invite first (same authorized link engine), then the item as its own email.
  let invited = false
  let recipient: string | null = null
  let recipientName: string | undefined
  let invitationUrl: string | undefined
  if (!ob.investor_user_id) {
    const { data: person } = await db.from('investor_onboardings').select('persons(email, legal_first_name)').eq('id', ob.id).maybeSingle()
    recipient = String((person as any)?.persons?.email ?? '').trim().toLowerCase() || null
    recipientName = (person as any)?.persons?.legal_first_name || undefined
    if (!recipient) throw new Error("Add the investor's email first.")
    const links = await import('@/lib/investor-onboarding.server')
    let cur: any = await links.getPersonalLink(actorId, ob.id)
    if (!cur.link) { await links.createPersonalLink(actorId, ob.id); cur = await links.getPersonalLink(actorId, ob.id) }
    if (!cur.link || cur.link.state === 'disabled') throw new Error('This invitation is turned off. Ask Harmonious to replace it.')
    // Sending can renew an expired link or follow a corrected email, so the link is read again afterwards:
    // the second email must carry the link that opens, never the one that was just replaced.
    if (cur.link.state !== 'claimed' || cur.link.expired) {
      const sent = await links.sendPersonalLink(actorId, ob.id); invited = Boolean(sent.emailSent)
      cur = await links.getPersonalLink(actorId, ob.id)
      if (!cur.link || cur.link.expired || cur.link.state === 'disabled') throw new Error('This invitation could not be renewed. Ask Harmonious to replace it.')
    }
    invitationUrl = cur.link.url
  } else {
    const { data: auth, error: authError } = await db.auth.admin.getUserById(ob.investor_user_id)
    if (authError || !auth?.user?.email) throw new Error('Investor email unavailable.')
    recipient = auth.user.email
    recipientName = auth.user.user_metadata?.name || undefined
  }
  const { data: fund } = await db.from('offerings').select('name').eq('id', ob.offering_id).maybeSingle()
  const { data: sender } = await db.auth.admin.getUserById(actorId)
  const day = new Date().toISOString().slice(0, 10)
  if (!recipient) throw new Error('Investor email unavailable.')
  const { sendTemplateEmail } = await import('@/lib/email-templates/send-email')
  const result: any = await sendTemplateEmail('signing-reminder', recipient, {
    managed: true,
    inboxForAnyUser: true,
    // One notice per investment per day, so repeated clicks don't spam the investor.
    idempotencyKey: kind === 'subscription' ? `subscription-sign:${ob.id}:${day}` : `document-request:${kind}:${ob.id}:${day}`,
    templateData: {
      recipientName: recipientName || 'there',
      documentTitle: spec.title,
      fundName: fund?.name ?? 'your fund',
      steps: [...spec.steps],
      requestedBy: sender?.user?.user_metadata?.name || undefined,
      ctaUrl: invitationUrl ?? `https://app.harmonious.co/investment/${ob.id}?step=${spec.step}`,
      ctaLabel: spec.label,
    },
  })
  if (result && result.sent === false) return { sent: false, invited, reason: result.reason ?? 'not_sent' }
  return { sent: true, invited }
}

/**
 * Automatic notice once subscription documents are prepared: the investor is emailed
 * the signing link without anyone pressing Send. Sent once per investment (idempotent),
 * to the investment's recorded email, with an email-bound invitation when no account exists.
 * Never signs, approves or grants access by sending.
 */
export async function autoSendSubscriptionReady(db: any, onboardingId: string, actorId?: string) {
  const { data: ob } = await db.from('investor_onboardings')
    .select('id, offering_id, investor_user_id, stage, removed_at, persons(email, legal_first_name)').eq('id', onboardingId).maybeSingle()
  if (!ob || ob.removed_at || CLOSED.includes(ob.stage)) return { sent: false }
  let recipient: string | undefined
  let recipientName: string | undefined
  let invitationUrl: string | undefined
  if (ob.investor_user_id) {
    const { data: auth } = await db.auth.admin.getUserById(ob.investor_user_id)
    recipient = auth?.user?.email
    recipientName = auth?.user?.user_metadata?.name
  } else {
    recipient = String(ob.persons?.email ?? '').trim().toLowerCase() || undefined
    recipientName = ob.persons?.legal_first_name
    if (!recipient || !actorId) return { sent: false }
    const links = await import('@/lib/investor-onboarding.server')
    // The canonical engine rechecks exact-fund staff/manager authority before creating a link.
    let cur: any = await links.getPersonalLink(actorId, ob.id)
    if (!cur.link) { await links.createPersonalLink(actorId, ob.id); cur = await links.getPersonalLink(actorId, ob.id) }
    if (!cur.link || cur.link.expired || ['disabled', 'expired'].includes(cur.link.state)) return { sent: false }
    invitationUrl = cur.link.url
  }
  if (!recipient) return { sent: false }
  const { data: fund } = await db.from('offerings').select('name').eq('id', ob.offering_id).maybeSingle()
  const spec = DOCUMENT_REQUESTS.subscription
  const { sendTemplateEmail } = await import('@/lib/email-templates/send-email')
  const result: any = await sendTemplateEmail('signing-reminder', recipient, {
    managed: true,
    inboxForAnyUser: true,
    idempotencyKey: `subscription-ready:${ob.id}`,
    templateData: {
      recipientName: recipientName || 'there',
      documentTitle: spec.title,
      fundName: fund?.name ?? 'your fund',
      steps: [invitationUrl ? 'Accept your personal invitation and create your account' : 'Sign in to Harmonious', 'Finish any earlier steps shown', 'Review your Subscription Agreement', 'Sign'],
      ctaUrl: invitationUrl ?? `https://app.harmonious.co/investment/${ob.id}?step=${spec.step}`,
      ctaLabel: invitationUrl ? 'Accept invite and open documents' : spec.label,
    },
  } as any)
  return { sent: !(result && result.sent === false) }
}
