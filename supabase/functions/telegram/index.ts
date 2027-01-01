// The Telegram bot: ask about your lines in a chat, and Claude answers from them.
//
//   POST /functions/v1/telegram      Telegram's webhook for the bot
//   X-Telegram-Bot-Api-Secret-Token  the secret the webhook was set with: the only caller
//
// What it does:
//   - A text message in a private chat is a question (or /start, /help, /new, /link, /unlink).
//     Anything else is left alone.
//   - A chat linked to an account (the app's Settings makes a link that opens the chat
//     with /start <code>) asks about that account's pad. Any other chat asks about the
//     demo pad (demo.ts), a made-up account whose rows this function keeps current.
//   - The answering is a Managed Agents session per chat (agent.ts is the agent): the
//     question goes in, the agent calls tools, and each call is answered here from the
//     account's rows (lines.ts). The agent has no other tool and none that writes.
//   - Telegram is answered at once and the work goes on after: a slow answer would have
//     Telegram send the update again. A repeat, a second question while one is being
//     answered and a chat over its day's cap are all turned away in one step
//     (telegram_take, the migration).
//
// The rows are read with the service role, so every query here names the user.
// Secrets (supabase secrets set): TELEGRAM_BOT_TOKEN, TELEGRAM_WEBHOOK_SECRET,
// ANTHROPIC_API_KEY, TELEGRAM_AGENT_ID, TELEGRAM_ENVIRONMENT_ID (both printed by
// scripts/telegram.mjs agent), TELEGRAM_DEMO_USER (printed by scripts/telegram.mjs demo).
import Anthropic from 'npm:@anthropic-ai/sdk'
import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2'
import { ranksBetween } from '../../../packages/core/src/rank.ts'
import { tokenHash } from '../capture/shape.ts'
import { DEMO_MARKER, demoId, demoRows } from './demo.ts'
import { runTool, table, type Line, type Table } from './lines.ts'
import { chunks, command, nowLine, readStart, readUpdate, TEXT, todayIn } from './shape.ts'
import { report, watched } from '../_shared/report.ts'

const env = (k: string) => Deno.env.get(k) ?? ''
const TZ = env('TELEGRAM_TZ') || 'Asia/Manila'
const CAP_LINKED = 200  // questions a day for a chat on its own account
const CAP_DEMO = 20     // and for one on the demo pad
const MAX_ROWS = 20_000
const ANSWER_MS = 120_000

const ok = () => new Response('ok')

async function telegram(method: string, body: Record<string, unknown>): Promise<void> {
  const res = await fetch(`${env('TELEGRAM_API') || 'https://api.telegram.org'}/bot${env('TELEGRAM_BOT_TOKEN')}/${method}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  })
  if (!res.ok) console.error('telegram', method, res.status, await res.text())
  else await res.body?.cancel()
}

// Plain text on purpose: no parse mode, so nothing a line holds can break the message.
async function say(chat: number, text: string): Promise<void> {
  for (const part of chunks(text)) {
    await telegram('sendMessage', { chat_id: chat, text: part, link_preview_options: { is_disabled: true } })
  }
}

// Every row of the account that is not deleted.
async function load(admin: SupabaseClient, user: string): Promise<Table> {
  const rows: Line[] = []
  for (let from = 0; from < MAX_ROWS; from += 1000) {
    const { data, error } = await admin.from('nodes')
      .select('id, parent_id, rank, text, done, done_at, doing, cancelled, header, divider, pad, listed, slot, icon, color, pinned, out_until, repeat_rule, later_until, repeat_plan, home, trashed, deleted_at')
      .eq('user_id', user).order('id').range(from, from + 999)
    if (error) throw error
    // The day and the rule are in later_until and repeat_plan since 2026-12-09; the tools still
    // read them by their old names.
    rows.push(...(data as (Line & { later_until: string | null; repeat_plan: string | null })[]).map((r) => ({ ...r, out_until: r.later_until ?? r.out_until, repeat_rule: r.repeat_plan ?? r.repeat_rule })))
    if (data.length < 1000) break
  }
  return table(rows)
}

// Hours' day start for the account (state/hours keeps it as 'day.start'): a day of the
// tools, and "today", start then, as in the apps.
async function dayStart(admin: SupabaseClient, user: string): Promise<number> {
  const { data } = await admin.from('hour_settings').select('value').eq('user_id', user).eq('key', 'day.start').maybeSingle()
  return readStart(data?.value)
}

// The demo pad is written for a day. On another day it is written again.
async function ensureDemo(admin: SupabaseClient, user: string, now: Date): Promise<void> {
  const today = todayIn(now, TZ)
  const { data } = await admin.from('nodes').select('slot').eq('user_id', user).eq('id', await demoId(user, DEMO_MARKER)).maybeSingle()
  if (data?.slot === today) return
  // The ids are made from this account and each line's key, so this writes over.
  const { error } = await admin.from('nodes').upsert(await demoRows(user, today, now, ranksBetween))
  if (error) throw error
}

// One question through the chat's session. The answer is the agent's words.
async function ask(client: Anthropic, sessionId: string, text: string, tools: (name: string, input: unknown) => Promise<unknown>): Promise<string> {
  const stream = await client.beta.sessions.events.stream(sessionId)
  await client.beta.sessions.events.send(sessionId, {
    events: [{ type: 'user.message', content: [{ type: 'text', text }] }],
  })
  let answer = ''
  const until = Date.now() + ANSWER_MS
  for await (const event of stream) {
    if (event.type === 'agent.message') {
      // What it says before a tool call is not the answer: keep the last thing said.
      const said = event.content.map((b) => (b.type === 'text' ? b.text : '')).join('').trim()
      if (said) answer = said
    } else if (event.type === 'agent.custom_tool_use') {
      let result: unknown
      try { result = await tools(event.name, event.input) } catch (e) {
        console.error('tool failed', event.name, e)
        result = { error: 'The lookup failed' }
      }
      await client.beta.sessions.events.send(sessionId, {
        events: [{ type: 'user.custom_tool_result', custom_tool_use_id: event.id, content: [{ type: 'text', text: JSON.stringify(result) }] }],
      })
    } else if (event.type === 'session.status_terminated') {
      throw new Error('session terminated')
    } else if (event.type === 'session.status_idle') {
      if (event.stop_reason.type === 'requires_action') continue // a tool call: answered above
      if (event.stop_reason.type !== 'end_turn') throw new Error(`session stopped: ${event.stop_reason.type}`)
      break
    }
    if (Date.now() > until) {
      await client.beta.sessions.events.send(sessionId, { events: [{ type: 'user.interrupt' }] })
      throw new Error('answer took too long')
    }
  }
  return answer
}

async function answer(admin: SupabaseClient, chat: number, user: string, demo: boolean, sessionId: string | null, text: string): Promise<void> {
  const typing = () => telegram('sendChatAction', { chat_id: chat, action: 'typing' })
  await typing()
  const tick = setInterval(typing, 4500) // Telegram shows "typing" for five seconds
  try {
    const now = new Date()
    if (demo) await ensureDemo(admin, user, now)
    const start = demo ? 0 : await dayStart(admin, user)
    const today = todayIn(now, TZ, start)
    // The rows are read once a question, on the first tool call.
    let rows: Promise<Table> | null = null
    const tools = async (name: string, input: unknown) => runTool(await (rows ??= load(admin, user)), name, input, TZ, start, today)

    const client = new Anthropic({ apiKey: env('ANTHROPIC_API_KEY') })
    const begin = async () => {
      const s = await client.beta.sessions.create({
        agent: env('TELEGRAM_AGENT_ID'), environment_id: env('TELEGRAM_ENVIRONMENT_ID'),
        title: demo ? 'Telegram: demo pad' : 'Telegram: linked chat',
      })
      await admin.from('telegram_chats').update({ session_id: s.id }).eq('chat_id', chat)
      return s.id
    }
    const question = `${nowLine(now, TZ, start)}\n${text}`
    let said: string
    try {
      said = await ask(client, sessionId ?? await begin(), question, tools)
    } catch (e) {
      if (!sessionId) throw e
      // An old session can be gone or stuck. Once more, on a new one.
      console.error('session failed, starting another', e)
      said = await ask(client, await begin(), question, tools)
    }
    await say(chat, said || TEXT.nothing)
  } catch (e) {
    console.error('answer failed', e)
    await report(e, 'telegram', 'answer')
    await say(chat, TEXT.failed)
  } finally {
    clearInterval(tick)
    await admin.from('telegram_chats').update({ busy_until: null }).eq('chat_id', chat)
  }
}

Deno.serve(watched('telegram', async (req) => {
  if (req.method !== 'POST') return new Response('POST only', { status: 405 })
  const secret = env('TELEGRAM_WEBHOOK_SECRET')
  if (!secret || !env('TELEGRAM_BOT_TOKEN')) return new Response('Not set up', { status: 503 })
  if (req.headers.get('X-Telegram-Bot-Api-Secret-Token') !== secret) return new Response('Not Telegram', { status: 401 })

  const msg = readUpdate(await req.json().catch(() => null))
  if (!msg) return ok()
  const cmd = command(msg.text)

  const admin = createClient(env('SUPABASE_URL'), env('SUPABASE_SERVICE_ROLE_KEY'), {
    auth: { persistSession: false, autoRefreshToken: false },
  })
  try {
    // Whose chat it is decides the cap, so it is read before the message is taken.
    const { data: had } = await admin.from('telegram_chats').select('user_id').eq('chat_id', msg.chat).maybeSingle()
    const cap = had?.user_id ? CAP_LINKED : CAP_DEMO
    const { data, error } = await admin.rpc('telegram_take', { p_chat: msg.chat, p_update: msg.update, p_ask: cmd.kind === 'ask', p_cap: cap })
    if (error) throw error
    const took = (data as { state: string; user_id: string | null; session_id: string | null }[])[0]
    if (!took || took.state === 'dup') return ok()
    const linked = took.user_id

    if (cmd.kind === 'start' && cmd.code) {
      // A code is used by deleting it: the row that comes back is the account.
      const { data: code } = await admin.from('telegram_link_codes').delete()
        .eq('code_hash', await tokenHash(cmd.code)).gt('expires_at', new Date().toISOString()).select('user_id')
      const user = code?.[0]?.user_id as string | undefined
      if (!user) await say(msg.chat, TEXT.badCode)
      else {
        // A new conversation with it: what the demo pad answered is not this account's.
        await admin.from('telegram_chats').update({ user_id: user, session_id: null, linked_at: new Date().toISOString() }).eq('chat_id', msg.chat)
        await say(msg.chat, TEXT.linked)
      }
    } else if (cmd.kind === 'start') await say(msg.chat, linked ? TEXT.welcomeLinked : TEXT.welcomeDemo)
    else if (cmd.kind === 'help') await say(msg.chat, TEXT.help)
    else if (cmd.kind === 'link') await say(msg.chat, linked ? TEXT.linkedAlready : TEXT.link)
    else if (cmd.kind === 'new') {
      await admin.from('telegram_chats').update({ session_id: null }).eq('chat_id', msg.chat)
      await say(msg.chat, TEXT.fresh)
    } else if (cmd.kind === 'unlink') {
      if (!linked) await say(msg.chat, TEXT.notLinked)
      else {
        await admin.from('telegram_chats').update({ user_id: null, session_id: null, linked_at: null }).eq('chat_id', msg.chat)
        await say(msg.chat, TEXT.unlinked)
      }
    } else if (took.state === 'busy') await say(msg.chat, TEXT.busy)
    else if (took.state === 'over') await say(msg.chat, TEXT.over)
    else {
      const user = linked ?? env('TELEGRAM_DEMO_USER')
      if (!user || !env('ANTHROPIC_API_KEY') || !env('TELEGRAM_AGENT_ID') || !env('TELEGRAM_ENVIRONMENT_ID')) {
        await admin.from('telegram_chats').update({ busy_until: null }).eq('chat_id', msg.chat)
        await say(msg.chat, TEXT.off)
      } else {
        const work = answer(admin, msg.chat, user, !linked, took.session_id, cmd.text)
        // Telegram gets its answer now; the question's answer follows.
        const rt = (globalThis as { EdgeRuntime?: { waitUntil(p: Promise<unknown>): void } }).EdgeRuntime
        if (rt) rt.waitUntil(work)
        else await work
      }
    }
  } catch (e) {
    console.error('telegram failed', e)
    await report(e, 'telegram')
  }
  // Always 200: anything else and Telegram sends the update again.
  return ok()
}))
