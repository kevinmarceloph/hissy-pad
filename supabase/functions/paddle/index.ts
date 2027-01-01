// Paid sync's two ends on Paddle's side (PLAN.md, "Paid sync"; the rules are in shape.ts,
// tested from apps/web/src/paddle.test.ts).
//
//   POST /functions/v1/paddle, from Paddle (a notification destination), signed:
//     a subscription's event is written to the account's `subscriptions` row. The account
//     is the one the checkout named in custom_data.user_id.
//   POST /functions/v1/paddle, from the app, with a session's token:
//     answers { url }, the account's page on Paddle's customer portal (cancel, card,
//     invoices). 404 for an account that never subscribed.
//   The same with { cancel: true }: the account's subscription is cancelled at Paddle, at
//     once (the app asks before it deletes the account, which takes the row that knows the
//     subscription with it). Answers { cancelled: 'none' | 'already' | 'now' }; 502 when
//     Paddle did not do it, and the app then deletes nothing.
//   A subscription bought in a phone's app is the store's: the portal is 409 with its
//     `source`, and a cancel answers { cancelled: 'store', source } and cancels nothing.
//
// The rows are written with the service role, so every query here names the user.
// Secrets: PADDLE_WEBHOOK_SECRET (the destination's secret key) and PADDLE_API_KEY (a
// sandbox key talks to the sandbox). Without the first, nothing is taken.
import { createClient } from 'npm:@supabase/supabase-js@2'
import { apiFor, asksCancel, asksUpgrade, portalUrl, readEvent, saysCanceled, cycleOf, saysPrice, signed, upgradeBody, upgradeTarget } from './shape.ts'
import { report, watched } from '../_shared/report.ts'

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'authorization, content-type, apikey, x-client-info',
  'Access-Control-Max-Age': '86400',
}
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } })

const admin = () => createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } })

async function fromPaddle(req: Request): Promise<Response> {
  const secret = Deno.env.get('PADDLE_WEBHOOK_SECRET') ?? ''
  // The body as it was sent: the signature is over these bytes, not over parsed JSON.
  const raw = await req.text()
  if (!(await signed(raw, req.headers.get('paddle-signature'), secret, Date.now()))) return json({ error: 'Bad signature' }, 401)
  let body: unknown
  try { body = JSON.parse(raw) } catch { return json({ error: 'Not JSON' }, 400) }
  const event = readEvent(body)
  // Anything else Paddle sends is answered and left: an error would have it sent again.
  if (!event) return json({ took: 'nothing' })
  const { data, error } = await admin().rpc('apply_paddle_subscription', {
    p_user: event.user, p_subscription: event.subscription, p_customer: event.customer, p_price: event.price,
    p_status: event.status, p_period_end: event.periodEnd, p_cancel_at: event.cancelAt, p_occurred_at: event.occurredAt,
  })
  // Not written: Paddle sends it again, with a wait that grows, for three days.
  if (error) throw new Error(`apply_paddle_subscription: ${error.code ?? 'failed'}`)
  if (data === 'other') await report(new Error('A second subscription for an account that has one'), 'paddle', 'other')
  return json({ took: data })
}

// Cancelled at once, not at the period's end: the account is about to be gone, and nothing
// would be left to sync. A refusal is read again, since Paddle refuses to cancel what is
// cancelled already (our row can be an event behind).
async function cancelNow(key: string, subscription: string): Promise<Response> {
  const at = `${apiFor(key)}/subscriptions/${encodeURIComponent(subscription)}`
  const headers = { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' }
  const res = await fetch(`${at}/cancel`, { method: 'POST', headers, body: JSON.stringify({ effective_from: 'immediately' }), signal: AbortSignal.timeout(8000) })
  if (res.ok && saysCanceled(await res.json())) return json({ cancelled: 'now' })
  await res.body?.cancel().catch(() => {})
  const seen = await fetch(at, { headers, signal: AbortSignal.timeout(8000) })
  if (seen.ok && saysCanceled(await seen.json())) return json({ cancelled: 'already' })
  await seen.body?.cancel().catch(() => {})
  await report(new Error(`Paddle cancel: ${res.status}`), 'paddle', 'cancel')
  return json({ error: 'Paddle did not cancel it' }, 502)
}

// A subscription to sync is moved to the plan with the chat: its one item becomes the chat's
// price (PADDLE_CHAT_PRICE_ID, the same id the web build has as VITE_PADDLE_CHAT_PRICE_ID;
// PADDLE_CHAT_YEAR_PRICE_ID for a subscription paid by the year),
// and Paddle charges the difference at once. Only a subscription that is live and paid up:
// the row is written by Paddle's webhook when the change has taken, never from here.
async function upgradeNow(key: string, row: { subscription_id: string; status: string; price_id: string | null }): Promise<Response> {
  const prices = { chat: Deno.env.get('PADDLE_CHAT_PRICE_ID') ?? '', chatYear: Deno.env.get('PADDLE_CHAT_YEAR_PRICE_ID') ?? '' }
  if (!prices.chat) return json({ error: 'That plan is not set up' }, 503)
  if (row.status !== 'active') return json({ error: 'Only a subscription that is paid up can be changed' }, 409)
  if (upgradeTarget(row.price_id, null, prices) === 'already') return json({ upgraded: true })
  const at = `${apiFor(key)}/subscriptions/${encodeURIComponent(row.subscription_id)}`
  const headers = { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' }
  // The subscription keeps its cycle (a yearly one goes to the chat's yearly price,
  // PADDLE_CHAT_YEAR_PRICE_ID), so Paddle is asked which it has.
  const now = await fetch(at, { headers, signal: AbortSignal.timeout(8000) })
  const interval = now.ok ? cycleOf(await now.json()) : null
  if (!now.ok) await now.body?.cancel().catch(() => {})
  const price = upgradeTarget(row.price_id, interval, prices)
  if (price === null || price === 'already') {
    if (!now.ok) await report(new Error(`Paddle subscription: ${now.status}`), 'paddle', 'upgrade')
    return now.ok ? json({ error: 'That plan is not set up' }, 503) : json({ error: 'Paddle did not answer' }, 502)
  }
  const res = await fetch(at, {
    method: 'PATCH',
    headers,
    body: JSON.stringify(upgradeBody(price)),
    signal: AbortSignal.timeout(12000),
  })
  if (res.ok && saysPrice(await res.json(), price)) return json({ upgraded: true })
  await res.body?.cancel().catch(() => {})
  await report(new Error(`Paddle upgrade: ${res.status}`), 'paddle', 'upgrade')
  return json({ error: 'Paddle did not change it' }, 502)
}

async function fromApp(req: Request): Promise<Response> {
  const bearer = (req.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '')
  const db = admin()
  const { data: who, error } = await db.auth.getUser(bearer)
  if (error || !who?.user) return json({ error: 'Sign in first' }, 401)
  const asked = await req.json().catch(() => null)
  const cancel = asksCancel(asked)
  const upgrade = !cancel && asksUpgrade(asked)
  const { data: row, error: unread } = await db.from('subscriptions').select('customer_id, subscription_id, status, price_id, source').eq('user_id', who.user.id).maybeSingle()
  if (unread) throw new Error(`subscriptions: ${unread.code ?? 'failed'}`)
  if (!row) return cancel ? json({ cancelled: 'none' }) : json({ error: 'No subscription' }, 404)
  if (cancel && row.status === 'canceled') return json({ cancelled: 'already' })
  // Bought in a phone's app (functions/revenuecat): the store has it, and only the buyer
  // can cancel it there. The app is told which store, so it can say so before it deletes
  // an account or in place of Manage.
  if (row.source && row.source !== 'paddle') return cancel ? json({ cancelled: 'store', source: row.source }) : json({ error: 'Managed in the store', source: row.source }, 409)
  const key = Deno.env.get('PADDLE_API_KEY') ?? ''
  if (!key) return json({ error: 'Billing is not set up' }, 503)
  if (cancel) return await cancelNow(key, row.subscription_id as string)
  if (upgrade) return await upgradeNow(key, row as { subscription_id: string; status: string; price_id: string | null })
  const res = await fetch(`${apiFor(key)}/customers/${encodeURIComponent(row.customer_id as string)}/portal-sessions`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ subscription_ids: [row.subscription_id] }),
    signal: AbortSignal.timeout(8000),
  })
  const url = res.ok ? portalUrl(await res.json()) : null
  if (!url) {
    await res.body?.cancel()
    await report(new Error(`Paddle portal session: ${res.status}`), 'paddle', 'portal')
    return json({ error: 'Paddle did not answer' }, 502)
  }
  return json({ url })
}

Deno.serve(watched('paddle', async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS })
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405)
  return req.headers.has('paddle-signature') ? await fromPaddle(req) : await fromApp(req)
}))
