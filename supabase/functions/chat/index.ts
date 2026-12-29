// The chat (PLAN.md, "The chat"; the rules are in shape.ts, tested from
// apps/web/src/chat.test.ts): an account talks with Claude about its lines, and Claude reads
// and changes them through the connector's tools.
//
//   POST /functions/v1/chat  from the app, with a session's token:
//     { said, text, pictures, where }  (shape.ts, `Ask`)
//   answers a stream of server-sent events (shape.ts, `Event`): Claude's words as they are
//   written, what it is reading, each change that took, and how the turn ended.
//     401  not signed in          402  the account's plan has no chat
//     429  the day's messages are used up
//     503  not set up (no ANTHROPIC_API_KEY)
//
// What is said, the pictures and the lines Claude reads go to Anthropic; nothing of them is
// kept here. What is kept is how many messages an account sent on a day (chat_runs, through
// chat_take()). The conversation lives on the device, which sends it again with each message.
//
// The tools are the connector's (../mcp/shape.ts: TOOLS, callTool), run here for the
// signed-in account over all of its pads: the reading and the writes are
// ../_shared/connect.ts's, with the service role, so every query names the user. A new line
// is the capture function's, asked with the session's own token.
//
// Secrets (supabase secrets set): ANTHROPIC_API_KEY (the Telegram bot's). Optional:
// CHAT_MODEL, CHAT_EFFORT, CHAT_DAILY_CAP, CHAT_SECONDS (shape.ts has each default).
import Anthropic from 'npm:@anthropic-ai/sdk'
import { createClient } from 'npm:@supabase/supabase-js@2'
import { nowLine } from '../telegram/shape.ts'
import { slotWords, type Table } from '../telegram/lines.ts'
import { capture, clock, load, write, writes, type Who } from '../_shared/connect.ts'
import { callTool, INSTRUCTIONS, TOOLS, type Context } from '../mcp/shape.ts'
import {
  CAPPED, changes, DAILY_CAP, did, EFFORT, looking, MAX_STEPS, messages, MODEL, NO_ANSWER, NOT_IN_PLAN, OFF, OUT_OF_TIME, readAsk, result, SECONDS, sse, SYSTEM, tools,
  type Event,
} from './shape.ts'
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

const admin = () => createClient(env('SUPABASE_URL'), env('SUPABASE_SERVICE_ROLE_KEY'), { auth: { persistSession: false, autoRefreshToken: false } })

Deno.serve(watched('chat', async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS })
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405)
  const bearer = (req.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '')
  const db = admin()
  const { data: signed, error } = await db.auth.getUser(bearer)
  if (error || !signed?.user) return json({ error: 'Sign in first' }, 401)
  if (!env('ANTHROPIC_API_KEY')) return json({ error: OFF }, 503)

  const ask = readAsk(await req.json().catch(() => null))
  if ('error' in ask) return json(ask, 400)

  // The chat is a tier of its own: sync_state() says whether the account's plan has it
  // (the chat migration). A server from before that migration says nothing, which is a no.
  const { data: plan } = await db.rpc('sync_state', { uid: signed.user.id })
  if ((plan as { chat?: unknown } | null)?.chat !== true) return json({ error: NOT_IN_PLAN }, 402)
  const cap = Number(env('CHAT_DAILY_CAP')) || DAILY_CAP
  const { data: left, error: refused } = await db.rpc('chat_take', { p_user: signed.user.id, p_cap: cap })
  if (refused) throw new Error(`chat_take: ${refused.code ?? 'failed'}`)
  if (typeof left !== 'number' || left < 0) return json({ error: CAPPED, left: 0 }, 429)

  // The connector's tools for this account, all of its pads. The rows are read when a tool
  // first asks and again after anything was written, since a turn is many tool calls.
  const who: Who = { id: '', user: signed.user.id, label: 'chat', pads: null }
  let rows: Promise<Table> | null = null
  let changed = false
  const wrote = <T>(took: T): T => { rows = null; changed = true; return took }
  const ctx: Context = {
    rows: () => (rows ??= load(db, who)),
    inbox: true,
    clock: () => clock(db, who),
    // As the connector's own (mcp/index.ts).
    add: async (input) => {
      const { status, body } = await capture(bearer, input)
      if (status >= 400 || !body?.id) return { error: body?.error ?? 'Could not save the line' }
      wrote(null)
      if (body.duplicate) return { added: body.text, id: body.id, already_there: true }
      return {
        added: body.text, id: body.id, where: body.pad ?? 'Inbox',
        ...(body.slot ? { scheduled: slotWords(body.slot) ?? body.slot } : {}), ...(body.later ? { later_until: body.later } : {}),
        ...(body.doing ? { state: 'doing' } : {}), ...(body.done ? { state: 'done' } : {}),
      }
    },
    write: async (w) => wrote(await write(db, who, w)),
    writes: async (w) => wrote(await writes(db, who, w)),
  }

  const { tz, start } = await ctx.clock()
  const client = new Anthropic({ apiKey: env('ANTHROPIC_API_KEY') })
  const convo: Anthropic.Beta.BetaMessageParam[] = messages(ask, nowLine(new Date(), tz, start))
  const deadline = Date.now() + (Number(env('CHAT_SECONDS')) || SECONDS) * 1000
  const enc = new TextEncoder()

  const body = new ReadableStream<Uint8Array>({
    async start(out) {
      let open = true
      // The person may have closed the chat: the turn still runs to its end, unheard.
      const send = (e: Event) => { if (open) try { out.enqueue(enc.encode(sse(e))) } catch { open = false } }
      try {
        let said = false
        for (let step = 0; ; step++) {
          if (step >= MAX_STEPS || Date.now() > deadline) {
            send({ t: 'say', text: `${said ? '\n\n' : ''}${OUT_OF_TIME}` })
            break
          }
          // Thinking is adaptive on this model without being asked for. A refusal by the
          // model's safety check is answered by a fallback model inside the same call.
          const stream = client.beta.messages.stream({
            model: env('CHAT_MODEL') || MODEL,
            max_tokens: 32000,
            betas: ['server-side-fallback-2026-07-01'],
            fallbacks: 'default',
            system: [{ type: 'text', text: `${SYSTEM}\n\nThe tools:\n${INSTRUCTIONS}`, cache_control: { type: 'ephemeral' } }],
            tools: tools(TOOLS) as Anthropic.Beta.BetaToolUnion[],
            output_config: { effort: (env('CHAT_EFFORT') || EFFORT) as 'high' },
            messages: convo,
          }, { timeout: 300_000 })
          let first = true
          stream.on('text', (delta) => {
            // Words after a round of tools start a new paragraph.
            send({ t: 'say', text: first && said ? `\n\n${delta}` : delta })
            first = false
            said = true
          })
          const message = await stream.finalMessage()
          convo.push({ role: 'assistant', content: message.content as Anthropic.Beta.BetaContentBlockParam[] })
          if (message.stop_reason !== 'tool_use') {
            if (message.stop_reason === 'refusal' || (!said && message.stop_reason !== 'end_turn')) {
              await report(new Error(`Chat: no usable answer (${message.stop_reason ?? 'none'})`), 'chat', 'answer')
              send({ t: 'fail', error: NO_ANSWER, left })
              return
            }
            break
          }
          // One after the other, in the order asked: a later call may count on an earlier one.
          const answers: Anthropic.Beta.BetaToolResultBlockParam[] = []
          for (const block of message.content) {
            if (block.type !== 'tool_use') continue
            const tool = TOOLS.find((t) => t.name === block.name)
            const writing = changes(TOOLS, block.name)
            if (!writing) send({ t: 'look', what: looking(tool, block.input) })
            const value = await callTool(block.name, block.input, ctx).catch(() => ({ error: 'That did not work just now. Try again.' }))
            const read = result(value)
            if (writing && !read.failed) {
              const what = did(tool, value)
              if (what) send({ t: 'did', what })
            }
            answers.push({ type: 'tool_result', tool_use_id: block.id, content: read.text, ...(read.failed ? { is_error: true } : {}) })
          }
          convo.push({ role: 'user', content: answers })
        }
        send({ t: 'end', left, changed })
      } catch (e) {
        // Said by its kind, never by its words: the request holds the account's lines.
        const kind = e instanceof Anthropic.RateLimitError ? 'rate'
          : e instanceof Anthropic.AuthenticationError ? 'key'
          : e instanceof Anthropic.BadRequestError ? 'request'
          : e instanceof Anthropic.APIError ? `api ${e.status ?? ''}`.trim()
          : 'broke'
        await report(new Error(`Chat: the turn stopped (${kind})`), 'chat', 'claude')
        // What was changed before it stopped is still changed: the app is told to look.
        send({ t: 'fail', error: NO_ANSWER, left })
        if (changed) send({ t: 'end', left, changed })
      } finally {
        if (open) try { out.close() } catch { /* already closed */ }
      }
    },
  })
  return new Response(body, { headers: { ...CORS, 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store' } })
}))
