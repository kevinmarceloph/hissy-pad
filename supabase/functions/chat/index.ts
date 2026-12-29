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
// The account's settings for the chat (chat_settings) are read and saved here too: its
// guidelines, which Claude is told with every message and may rewrite when asked, and which
// pads Claude reads (each read, asked for first, or never). A request with `settings` is
// about those and is no message.
//
// Secrets (supabase secrets set): ANTHROPIC_API_KEY (the Telegram bot's). Optional:
// CHAT_MODEL, CHAT_EFFORT, CHAT_DAILY_CAP, CHAT_SECONDS (shape.ts has each default).
import Anthropic from 'npm:@anthropic-ai/sdk'
import { createClient } from 'npm:@supabase/supabase-js@2'
import { nowLine } from '../telegram/shape.ts'
import { context, type Who } from '../_shared/connect.ts'
import { callTool, INBOX, INSTRUCTIONS, TOOLS, type Context } from '../mcp/shape.ts'
import {
  ASK_TO_READ_PAD, ASKED, CAPPED, changes, cleanGuidelines, cleanSettings, closedPad, DAILY_CAP, did, EFFORT, GUIDELINES_SAVED, looking, MAX_GUIDELINES, MAX_STEPS, messages, MODEL,
  NO_ANSWER, NOT_IN_PLAN, OFF, OUT_OF_TIME, OWN_TOOLS, reach, readAsk, readSettingsAsk, result, SECONDS, sse, standing, SYSTEM, tools, UPDATE_GUIDELINES,
  type Event, type Reach, type Settings,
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

  const sent: unknown = await req.json().catch(() => null)
  const user = signed.user.id

  // The chat is a tier of its own: sync_state() says whether the account's plan has it
  // (the chat migration). A server from before that migration says nothing, which is a no.
  const { data: plan } = await db.rpc('sync_state', { uid: user })
  const inPlan = (plan as { chat?: unknown } | null)?.chat === true

  // What the account set for the chat (chat_settings): read and saved here, for the
  // signed-in account alone, since no client touches the table.
  const settings = async (): Promise<Settings> => {
    const { data, error: failed } = await db.from('chat_settings').select('guidelines, pads').eq('user_id', user).maybeSingle()
    if (failed) throw new Error(`chat_settings: ${failed.code ?? 'failed'}`)
    return cleanSettings(data)
  }
  const save = async (change: Partial<Settings>): Promise<Settings> => {
    const next = { ...(await settings()), ...change }
    const { error: failed } = await db.from('chat_settings').upsert({ user_id: user, guidelines: next.guidelines, pads: next.pads, updated_at: new Date().toISOString() }, { onConflict: 'user_id' })
    if (failed) throw new Error(`chat_settings: ${failed.code ?? 'failed'}`)
    return next
  }
  const about = readSettingsAsk(sent)
  if (about) {
    if ('error' in about) return json(about, 400)
    if (!inPlan) return json({ error: NOT_IN_PLAN }, 402)
    return json('read' in about ? await settings() : await save(about.save))
  }

  const ask = readAsk(sent)
  if ('error' in ask) return json(ask, 400)
  if (!inPlan) return json({ error: NOT_IN_PLAN }, 402)
  const cap = Number(env('CHAT_DAILY_CAP')) || DAILY_CAP
  const { data: left, error: refused } = await db.rpc('chat_take', { p_user: user, p_cap: cap })
  if (refused) throw new Error(`chat_take: ${refused.code ?? 'failed'}`)
  if (typeof left !== 'number' || left < 0) return json({ error: CAPPED, left: 0 }, 429)

  // The connector's tools for this account, over the pads the person lets Claude read
  // (reach() in shape.ts): a pad kept from it is not in the rows at all, as for a connection
  // that names its pads. The context is the connector's own (context() in
  // _shared/connect.ts), so every tool the connector has works here; it is the account's
  // own chat, so it may make a pad and write to Hours whatever it reads. It reads the rows
  // once, so it is made again after a change, with the pads as they are then.
  const set = await settings()
  let guidelines = set.guidelines
  const modes = set.pads
  let changed = false
  let guided = false
  const around = async (): Promise<{ ctx: Context; open: Reach }> => {
    const { data, error: failed } = await db.from('nodes').select('id, text').eq('user_id', user).eq('pad', true).is('parent_id', null)
    if (failed) throw new Error(`pads: ${failed.code ?? 'failed'}`)
    const open = reach((data ?? []).map((r) => ({ id: r.id as string, name: (r.text as string).split('\n')[0]!.trim() })), modes, ask.granted, INBOX)
    const who: Who = { id: '', user, label: 'chat', pads: open.open }
    return { ctx: { ...context(db, who, bearer), whole: true }, open }
  }
  let { ctx, open: reached } = await around()
  const all = [...TOOLS, ...OWN_TOOLS]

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
            // The account's own part goes after the cached prompt, so a change to it costs little.
            system: [{ type: 'text', text: `${SYSTEM}\n\nThe tools:\n${INSTRUCTIONS}`, cache_control: { type: 'ephemeral' } }, { type: 'text', text: standing(guidelines, reached) }],
            tools: tools(all) as Anthropic.Beta.BetaToolUnion[],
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
            const input = (typeof block.input === 'object' && block.input !== null ? block.input : {}) as Record<string, unknown>
            // The chat's own two tools (shape.ts, OWN_TOOLS).
            if (block.name === UPDATE_GUIDELINES) {
              const text = typeof input.text === 'string' ? input.text.trim() : ''
              const over = text.length > MAX_GUIDELINES
              if (!over) {
                guidelines = (await save({ guidelines: cleanGuidelines(text) })).guidelines
                guided = true
                send({ t: 'did', what: GUIDELINES_SAVED })
              }
              const read = result(over ? { error: `Guidelines can be ${MAX_GUIDELINES} characters at most` } : { saved: true })
              answers.push({ type: 'tool_result', tool_use_id: block.id, content: read.text, ...(read.failed ? { is_error: true } : {}) })
              continue
            }
            if (block.name === ASK_TO_READ_PAD) {
              const pad = closedPad(reached, input.pad)
              if (pad) send({ t: 'ask', key: pad.key, name: pad.name })
              const read = result(pad ? { asked: ASKED } : { error: 'That is not a pad the person keeps for asking' })
              answers.push({ type: 'tool_result', tool_use_id: block.id, content: read.text, ...(read.failed ? { is_error: true } : {}) })
              continue
            }
            const tool = TOOLS.find((t) => t.name === block.name)
            const writing = changes(TOOLS, block.name)
            if (!writing) send({ t: 'look', what: looking(tool, block.input) })
            const value = await callTool(block.name, block.input, ctx).catch(() => ({ error: 'That did not work just now. Try again.' }))
            const read = result(value)
            if (writing) { changed = true; ({ ctx, open: reached } = await around()) }
            if (writing && !read.failed) {
              const what = did(tool, value)
              if (what) send({ t: 'did', what })
            }
            answers.push({ type: 'tool_result', tool_use_id: block.id, content: read.text, ...(read.failed ? { is_error: true } : {}) })
          }
          convo.push({ role: 'user', content: answers })
        }
        send({ t: 'end', left, changed, ...(guided ? { guided } : {}) })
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
        if (changed) send({ t: 'end', left, changed, ...(guided ? { guided } : {}) })
      } finally {
        if (open) try { out.close() } catch { /* already closed */ }
      }
    },
  })
  return new Response(body, { headers: { ...CORS, 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store' } })
}))
