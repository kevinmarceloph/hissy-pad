// The Paddle function's rules, with no Deno API and no import, so the web's tests can run
// them (apps/web/src/paddle.test.ts). index.ts beside this does the reading and writing.

// Paddle signs each webhook: the header is `ts=<seconds>;h1=<hex>`, and h1 is the
// HMAC-SHA256 of `<ts>:<the body as it was sent>` under the destination's secret key.
export function readSignature(header: string | null): { ts: string; h1: string[] } | null {
  if (!header) return null
  let ts = ''
  const h1: string[] = []
  for (const part of header.split(';')) {
    const at = part.indexOf('=')
    if (at < 0) continue
    const key = part.slice(0, at).trim()
    const value = part.slice(at + 1).trim()
    if (key === 'ts') ts = value
    else if (key === 'h1') h1.push(value.toLowerCase())
  }
  return /^\d{1,12}$/.test(ts) && h1.length > 0 && h1.every((h) => /^[0-9a-f]{64}$/.test(h)) ? { ts, h1 } : null
}

const hex = (bytes: ArrayBuffer) => Array.from(new Uint8Array(bytes), (b) => b.toString(16).padStart(2, '0')).join('')

// Compared whole, whatever differs first.
function same(a: string, b: string): boolean {
  if (a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return diff === 0
}

// How old a signature may be, in seconds: a webhook caught and sent again later is refused.
export const SIGNATURE_AGE = 300

export async function signed(body: string, header: string | null, secret: string, nowMs: number): Promise<boolean> {
  const sig = readSignature(header)
  if (!sig || !secret) return false
  if (Math.abs(nowMs / 1000 - Number(sig.ts)) > SIGNATURE_AGE) return false
  const enc = new TextEncoder()
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  const want = hex(await crypto.subtle.sign('HMAC', key, enc.encode(`${sig.ts}:${body}`)))
  return sig.h1.some((h) => same(h, want))
}

export const STATUSES = ['active', 'trialing', 'past_due', 'paused', 'canceled'] as const
export type Status = (typeof STATUSES)[number]

// What a subscription event says, as apply_paddle_subscription takes it.
export interface SubscriptionEvent {
  user: string
  subscription: string
  customer: string
  price: string | null
  status: Status
  periodEnd: string | null
  cancelAt: string | null
  occurredAt: string
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const str = (v: unknown): string | null => (typeof v === 'string' && v !== '' ? v : null)
const when = (v: unknown): string | null => (typeof v === 'string' && !Number.isNaN(Date.parse(v)) ? v : null)
// deno-lint-ignore no-explicit-any
const obj = (v: unknown): Record<string, any> | null => (v !== null && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, any>) : null)

// Null for anything that is not a subscription's event with an account on it: the
// checkout puts the account's id in custom_data.user_id (state/billing.ts), and Paddle
// keeps it on the subscription.
export function readEvent(body: unknown): SubscriptionEvent | null {
  const event = obj(body)
  if (!event || typeof event.event_type !== 'string' || !event.event_type.startsWith('subscription.')) return null
  const data = obj(event.data)
  const occurredAt = when(event.occurred_at)
  if (!data || !occurredAt) return null
  const user = str(obj(data.custom_data)?.user_id)
  const subscription = str(data.id)
  const customer = str(data.customer_id)
  const status = STATUSES.find((s) => s === data.status)
  if (!user || !UUID.test(user) || !subscription || !customer || !status) return null
  const items = Array.isArray(data.items) ? data.items : []
  const change = obj(data.scheduled_change)
  return {
    user: user.toLowerCase(),
    subscription,
    customer,
    price: str(obj(obj(items[0])?.price)?.id),
    status,
    periodEnd: status === 'canceled' ? null : when(obj(data.current_billing_period)?.ends_at),
    cancelAt: change?.action === 'cancel' ? when(change.effective_at) : null,
    occurredAt,
  }
}

// Paddle's API for a key: a sandbox key (pdl_sdbx_…) talks to the sandbox.
export const apiFor = (key: string) => (key.startsWith('pdl_sdbx_') ? 'https://sandbox-api.paddle.com' : 'https://api.paddle.com')

// The customer portal's address out of Paddle's answer, and only one of Paddle's own.
export function portalUrl(answer: unknown): string | null {
  const url = str(obj(obj(obj(obj(answer)?.data)?.urls)?.general)?.overview)
  if (!url) return null
  try {
    const u = new URL(url)
    return u.protocol === 'https:' && /(^|\.)paddle\.com$/.test(u.hostname) ? url : null
  } catch {
    return null
  }
}

// The app asks for the account's subscription to be cancelled (before the account is
// deleted): { cancel: true }. Anything else is the portal's link.
export const asksCancel = (body: unknown): boolean => obj(body)?.cancel === true

// Whether Paddle's answer (a subscription, from a cancel or a read) says it is cancelled.
export const saysCanceled = (answer: unknown): boolean => str(obj(obj(answer)?.data)?.status) === 'canceled'


// The app asks for the account's subscription to be moved to the plan with the chat
// (PLAN.md, "The chat"): { upgrade: true }.
export const asksUpgrade = (body: unknown): boolean => obj(body)?.upgrade === true

// What Paddle is asked for that: the subscription's one item becomes the chat's price, and
// the difference for the rest of the period is charged at once, so the chat is paid for
// from the moment it is there.
export const upgradeBody = (price: string) => ({ items: [{ price_id: price, quantity: 1 }], proration_billing_mode: 'prorated_immediately' })

// Which price a subscription is moved up to (Kevin, 2027-01-01: each plan can be paid by
// the year). `chat` and `chatYear` are the chat's monthly and yearly prices, `interval` what
// Paddle says the subscription's own cycle is: a yearly one goes to the yearly price and
// never to the monthly one, so nobody's cycle is changed by adding the chat. 'already' when
// it is on one of the two, null when the price it needs is not set up or the cycle is unread.
export function upgradeTarget(on: string | null, interval: string | null, prices: { chat: string; chatYear: string }): string | 'already' | null {
  if (on !== null && (on === prices.chat || on === prices.chatYear)) return 'already'
  const to = interval === 'month' ? prices.chat : interval === 'year' ? prices.chatYear : ''
  return to === '' ? null : to
}

// A subscription's cycle out of Paddle's answer: 'month' or 'year' for one billed every
// one of those, null for anything else.
export function cycleOf(answer: unknown): 'month' | 'year' | null {
  const cycle = obj(obj(obj(answer)?.data)?.billing_cycle)
  return cycle?.frequency === 1 && (cycle.interval === 'month' || cycle.interval === 'year') ? cycle.interval : null
}

// Whether Paddle's answer (a subscription) says it is on this price now.
export function saysPrice(answer: unknown, price: string): boolean {
  const items = obj(obj(answer)?.data)?.items
  return Array.isArray(items) && items.length === 1 && str(obj(obj(items[0])?.price)?.id) === price
}
