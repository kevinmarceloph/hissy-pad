// Paid sync's two ends on Paddle's side (PLAN.md, "Paid sync"; the rules are in shape.ts,
// tested from apps/web/src/paddle.test.ts).
//
//   POST /functions/v1/paddle, from Paddle (a notification destination), signed:
//     a subscription's event is written to the account's `subscriptions` row. The account
//     is the one the checkout named in custom_data.user_id.
//   POST /functions/v1/paddle, from the app, with a session's token:
//     answers { url }, the account's page on Paddle's customer portal (cancel, card,
//     invoices). 404 for an account that never subscribed.
//
// The rows are written with the service role, so every query here names the user.
// Secrets: PADDLE_WEBHOOK_SECRET (the destination's secret key) and PADDLE_API_KEY (a
// sandbox key talks to the sandbox). Without the first, nothing is taken.
import { createClient } from 'npm:@supabase/supabase-js@2'
import { apiFor, portalUrl, readEvent, signed } from './shape.ts'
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

async function fromApp(req: Request): Promise<Response> {
  const bearer = (req.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '')
  const db = admin()
  const { data: who, error } = await db.auth.getUser(bearer)
  if (error || !who?.user) return json({ error: 'Sign in first' }, 401)
  const { data: row } = await db.from('subscriptions').select('customer_id, subscription_id').eq('user_id', who.user.id).maybeSingle()
  if (!row) return json({ error: 'No subscription' }, 404)
  const key = Deno.env.get('PADDLE_API_KEY') ?? ''
  if (!key) return json({ error: 'Billing is not set up' }, 503)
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
