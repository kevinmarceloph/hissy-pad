// Paid sync bought in the phone's apps (PLAN.md, "In-app purchase"; the rules are in
// shape.ts, tested from apps/web/src/revenuecat.test.ts).
//
//   POST /functions/v1/revenuecat, from RevenueCat (a webhook of its project), with the
//   Authorization header typed in its dashboard: a subscription's event is written to the
//   account's `subscriptions` row through apply_store_subscription(). The account is the
//   one the app signed in to RevenueCat as.
//
// The rows are written with the service role, so the query here names the user.
// Secrets: REVENUECAT_WEBHOOK_AUTH (the header's value; without it nothing is taken) and
// REVENUECAT_SANDBOX ('true' only on a stack used for testing: a purchase that cost
// nothing then counts).
import { createClient } from 'npm:@supabase/supabase-js@2'
import { allowed, readEvent } from './shape.ts'
import { report, watched } from '../_shared/report.ts'

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

const admin = () => createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } })

Deno.serve(watched('revenuecat', async (req) => {
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405)
  if (!allowed(req.headers.get('authorization'), Deno.env.get('REVENUECAT_WEBHOOK_AUTH') ?? '')) return json({ error: 'Not RevenueCat' }, 401)
  const body = await req.json().catch(() => null)
  const event = readEvent(body, Date.now(), Deno.env.get('REVENUECAT_SANDBOX') === 'true')
  // Anything there is no use for is answered and left: an error would have it sent again.
  if (typeof event === 'string') {
    if (event === 'nobody') await report(new Error('A purchase with no account on it'), 'revenuecat', 'nobody')
    return json({ took: event === 'other' ? 'nothing' : event })
  }
  const { data, error } = await admin().rpc('apply_store_subscription', {
    p_user: event.user, p_source: event.source, p_subscription: event.subscription, p_product: event.product,
    p_status: event.status, p_period_end: event.periodEnd, p_cancel_at: event.cancelAt, p_occurred_at: event.occurredAt,
  })
  // Not written: RevenueCat sends it again, with a wait that grows.
  if (error) throw new Error(`apply_store_subscription: ${error.code ?? 'failed'}`)
  if (data === 'other') await report(new Error('A second subscription for an account that has one'), 'revenuecat', 'other')
  return json({ took: data })
}))
