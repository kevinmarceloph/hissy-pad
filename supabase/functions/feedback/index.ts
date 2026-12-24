// Feedback's email (PLAN.md, "Feedback"; the rules are in shape.ts, tested from
// apps/web/src/feedback-mail.test.ts).
//
//   POST /functions/v1/feedback  { id }, from the app, with a session's token:
//     the account's feedback of that id (already kept by send_feedback()) is emailed to
//     whoever runs the service, once. Answers { mailed: true }, or { mailed: false } when
//     it was mailed before or mail is not set up. 502 when the mail service refused it:
//     the feedback is in the table either way, and the admin page lists it.
//
// The row is read with the service role, so every query here names the user.
// Secrets: RESEND_API_KEY, FEEDBACK_FROM (a sender of a domain Resend has verified, like
// "HissyPad <feedback@hissypad.com>") and FEEDBACK_TO (where it goes). Without all three
// nothing is mailed.
import { createClient } from 'npm:@supabase/supabase-js@2'
import { MAIL_API, mail, readAsk, type Row } from './shape.ts'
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

Deno.serve(watched('feedback', async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS })
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405)
  const bearer = (req.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '')
  const db = admin()
  const { data: who, error } = await db.auth.getUser(bearer)
  if (error || !who?.user) return json({ error: 'Sign in first' }, 401)
  const id = readAsk(await req.json().catch(() => null))
  if (!id) return json({ error: 'Which feedback?' }, 400)

  const key = Deno.env.get('RESEND_API_KEY') ?? ''
  const from = Deno.env.get('FEEDBACK_FROM') ?? ''
  const to = Deno.env.get('FEEDBACK_TO') ?? ''
  if (!key || !from || !to) return json({ mailed: false })

  // Claimed first, so the same feedback asked for twice is one email.
  const { data: row, error: unread } = await db.from('feedback')
    .update({ mailed_at: new Date().toISOString() })
    .eq('id', id).eq('user_id', who.user.id).is('mailed_at', null)
    .select('message, app, created_at').maybeSingle()
  if (unread) throw new Error(`feedback: ${unread.code ?? 'failed'}`)
  if (!row) return json({ mailed: false })

  const res = await fetch(MAIL_API, {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(mail(row as Row, who.user.email ?? null, from, to)),
    signal: AbortSignal.timeout(8000),
  }).catch(() => null)
  await res?.body?.cancel().catch(() => {})
  if (!res?.ok) {
    // Given back, so asking again can mail it.
    await db.from('feedback').update({ mailed_at: null }).eq('id', id).eq('user_id', who.user.id)
    await report(new Error(`Feedback mail: ${res?.status ?? 'no answer'}`), 'feedback', 'mail')
    return json({ error: 'The mail was not sent' }, 502)
  }
  return json({ mailed: true })
}))
