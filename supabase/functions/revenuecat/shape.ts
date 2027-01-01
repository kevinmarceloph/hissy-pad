// The RevenueCat function's rules, with no Deno API and no import, so the web's tests can
// run them (apps/web/src/revenuecat.test.ts). index.ts beside this does the writing.
//
// RevenueCat is where the phone's apps buy sync (PLAN.md, "In-app purchase"): the App
// Store and Play tell RevenueCat, and RevenueCat tells this function with a webhook. An
// event is turned into what the `subscriptions` row holds, in the words Paddle's events
// already gave it, so sync_state() reads one kind of row whoever was paid.

// RevenueCat sends the webhook with the Authorization header set in its dashboard, as it
// was typed there. Compared whole, whatever differs first.
export function allowed(header: string | null, secret: string): boolean {
  if (!header || !secret) return false
  const a = header.replace(/^Bearer\s+/i, '')
  const b = secret.replace(/^Bearer\s+/i, '')
  if (a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return diff === 0
}

export const SOURCES = ['app_store', 'play_store', 'test_store'] as const
export type Source = (typeof SOURCES)[number]
export type Status = 'active' | 'trialing' | 'past_due' | 'canceled'

// What an event says, as apply_store_subscription takes it.
export interface StoreEvent {
  user: string
  source: Source
  subscription: string // the source and the store's first transaction: one per subscription, whatever renews it
  product: string | null
  status: Status
  periodEnd: string | null
  cancelAt: string | null
  occurredAt: string
}

// Why an event was not taken: 'other' is an event there is no use for (answered and left),
// 'sandbox' a purchase that cost nothing (a tester's, TestFlight's, the Test Store's),
// 'nobody' one with no account of ours on it.
export type Skipped = 'other' | 'sandbox' | 'nobody'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const str = (v: unknown): string | null => (typeof v === 'string' && v !== '' ? v : null)
const ms = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : null)
const iso = (v: number | null): string | null => (v === null ? null : new Date(v).toISOString())
// deno-lint-ignore no-explicit-any
const obj = (v: unknown): Record<string, any> | null => (v !== null && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, any>) : null)

const STORES: Record<string, Source> = { APP_STORE: 'app_store', MAC_APP_STORE: 'app_store', PLAY_STORE: 'play_store', TEST_STORE: 'test_store' }

// The account: the apps sign in to RevenueCat with the account's id (state/purchases.ts),
// so it is the event's app_user_id, or one of its other names when a purchase was made
// before the sign-in reached RevenueCat.
function account(e: Record<string, unknown>): string | null {
  const names = [e.app_user_id, e.original_app_user_id, ...(Array.isArray(e.aliases) ? e.aliases : [])]
  const found = names.find((n): n is string => typeof n === 'string' && UUID.test(n))
  return found ? found.toLowerCase() : null
}

// An event as a row, or why not. `sandbox`: whether purchases that cost nothing count
// (REVENUECAT_SANDBOX on a stack used for testing; never on the live one, where a tester's
// free purchase would be a paid account).
export function readEvent(body: unknown, nowMs: number, sandbox = false): StoreEvent | Skipped {
  const e = obj(obj(body)?.event)
  if (!e) return 'other'
  const type = str(e.type)
  const source = STORES[str(e.store) ?? '']
  const at = ms(e.event_timestamp_ms)
  if (!type || !source || at === null) return 'other'
  const ends = ms(e.expiration_at_ms)
  const trial = e.period_type === 'TRIAL'
  let status: Status
  let periodEnd = ends
  let cancelAt: number | null = null
  switch (type) {
    case 'INITIAL_PURCHASE':
    case 'RENEWAL':
    case 'UNCANCELLATION':
    case 'SUBSCRIPTION_EXTENDED':
    case 'REFUND_REVERSED':
      status = trial ? 'trialing' : 'active'
      break
    // Asked to stop, or paused (Play): paid for until the period's end, and EXPIRATION
    // comes then. A refund ends it at once: its end is already behind the event.
    case 'CANCELLATION':
    case 'SUBSCRIPTION_PAUSED':
      if (ends !== null && ends <= Math.max(at, nowMs)) { status = 'canceled'; periodEnd = null }
      else { status = trial ? 'trialing' : 'active'; cancelAt = ends }
      break
    // A payment failed and the store is trying again; the grace period, when the store
    // gives one, is how long the account keeps what it had.
    case 'BILLING_ISSUE':
      status = 'past_due'
      periodEnd = ms(e.grace_period_expiration_at_ms) ?? ends
      break
    case 'EXPIRATION':
      status = 'canceled'
      periodEnd = null
      break
    // PRODUCT_CHANGE says a change was asked for; the RENEWAL that follows carries it.
    // TRANSFER moves purchases between RevenueCat's users, which the project is set not to
    // do. TEST is the dashboard's button.
    default:
      return 'other'
  }
  if (!sandbox && (source === 'test_store' || e.environment !== 'PRODUCTION')) return 'sandbox'
  const user = account(e)
  const first = str(e.original_transaction_id) ?? str(e.transaction_id)
  if (!user || !first) return 'nobody'
  return { user, source, subscription: `${source}:${first}`, product: str(e.product_id), status, periodEnd: iso(periodEnd), cancelAt: iso(cancelAt), occurredAt: iso(at)! }
}
