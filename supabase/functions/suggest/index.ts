// Suggestions (PLAN.md, "Suggestions"; the rules are in shape.ts, tested from
// apps/web/src/suggest.test.ts): Claude reads some of an account's lines and suggests what
// to do with them.
//
//   POST /functions/v1/suggest  from the app, with a session's token:
//     { lines, pads, today, scope, left, said, last }  (shape.ts, `Ask`)
//   answers { note, suggestions, left }: what Claude made of the lines, what it suggests,
//   and how many asks the account has left today.
//     401  not signed in          402  the account's sync has lapsed
//     429  the day's asks are used up
//     503  not set up (no ANTHROPIC_API_KEY), or Claude could not answer just now
//
// The lines come from the device, as an outline, and go to Anthropic to be read; nothing of
// them is kept here, and this function reads and writes no row of `nodes`. What it keeps is
// how many times an account asked on a day (suggest_runs, through suggest_take()). An
// approved suggestion is an edit the app makes itself.
//
// Secrets (supabase secrets set): ANTHROPIC_API_KEY (the Telegram bot's). Optional:
// SUGGEST_MODEL (shape.ts's MODEL without it), SUGGEST_DAILY_CAP.
import Anthropic from 'npm:@anthropic-ai/sdk'
import { createClient } from 'npm:@supabase/supabase-js@2'
import { CAPPED, DAILY_CAP, LAPSED, MODEL, OFF, readAnswer, readAsk, SCHEMA, SYSTEM, userTurn } from './shape.ts'
import { report, watched } from '../_shared/report.ts'

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'authorization, content-type, apikey, x-client-info',
  'Access-Control-Max-Age': '86400',
}
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } })
const env = (k: string) => Deno.env.get(k) ?? ''

const admin = () => createClient(env('SUPABASE_URL'), env('SUPABASE_SERVICE_ROLE_KEY'), { auth: { persistSession: false } })

Deno.serve(watched('suggest', async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS })
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405)
  const bearer = (req.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '')
  const db = admin()
  const { data: who, error } = await db.auth.getUser(bearer)
  if (error || !who?.user) return json({ error: 'Sign in first' }, 401)
  if (!env('ANTHROPIC_API_KEY')) return json({ error: OFF }, 503)

  const ask = readAsk(await req.json().catch(() => null))
  if ('error' in ask) return json(ask, 400)

  // Claude's reading costs whoever runs the service, so it goes with sync: a lapsed account
  // is turned away as capture turns it away, and one account has a day's worth of asks.
  const { data: plan } = await db.rpc('sync_state', { uid: who.user.id })
  if ((plan as { state?: string } | null)?.state === 'lapsed') return json({ error: LAPSED }, 402)
  const cap = Number(env('SUGGEST_DAILY_CAP')) || DAILY_CAP
  const { data: left, error: refused } = await db.rpc('suggest_take', { p_user: who.user.id, p_cap: cap })
  if (refused) throw new Error(`suggest_take: ${refused.code ?? 'failed'}`)
  if (typeof left !== 'number' || left < 0) return json({ error: CAPPED, left: 0 }, 429)

  const client = new Anthropic({ apiKey: env('ANTHROPIC_API_KEY') })
  let message
  try {
    // Thinking is adaptive on this model without being asked for. A refusal by the model's
    // safety check is answered by a fallback model inside the same call.
    message = await client.beta.messages.create({
      model: env('SUGGEST_MODEL') || MODEL,
      max_tokens: 16000,
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      system: [{ type: 'text', text: SYSTEM, cache_control: { type: 'ephemeral' } }],
      output_config: { effort: 'medium', format: { type: 'json_schema', schema: SCHEMA } },
      messages: [{ role: 'user', content: userTurn(ask) }],
    }, { timeout: 120_000 })
  } catch (e) {
    // Said by its kind, never by its words: the request holds the account's lines.
    const kind = e instanceof Anthropic.RateLimitError ? 'rate'
      : e instanceof Anthropic.AuthenticationError ? 'key'
      : e instanceof Anthropic.BadRequestError ? 'request'
      : e instanceof Anthropic.APIError ? `api ${e.status ?? ''}`.trim()
      : 'network'
    await report(new Error(`Suggest: Claude did not answer (${kind})`), 'suggest', 'claude')
    return json({ error: 'Claude could not answer just now. Try again in a moment.', left }, 503)
  }

  // Anything but a finished turn (cut short, refused, out of the schema) is no answer.
  const said = message.stop_reason === 'end_turn'
    ? [...message.content].reverse().find((b) => b.type === 'text')
    : undefined
  const answer = said && said.type === 'text' ? readAnswer(said.text) : null
  if (!answer) {
    await report(new Error(`Suggest: no usable answer (${message.stop_reason ?? 'none'})`), 'suggest', 'answer')
    return json({ error: 'Claude could not answer just now. Try again in a moment.', left }, 503)
  }
  return json({ ...answer, left })
}))
