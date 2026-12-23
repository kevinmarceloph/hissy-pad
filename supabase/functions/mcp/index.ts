// The MCP connector: an AI app (Claude, ChatGPT, Cursor, anything that speaks MCP) reads
// the account's lines as context, can add a line to the Inbox or to a pad it reads, with a
// time, and can cross lines out, mark them as doing or archive them when asked to
// (mark_done, mark_doing, archive_lines: Kevin, 2026-12-23).
//
//   POST /functions/v1/mcp               Authorization: Bearer <a connect token (hp_...)>
//   POST /functions/v1/mcp/<the token>   for an app that takes an address and no header
//
// One JSON-RPC 2.0 message a request (MCP's Streamable HTTP, with no session and no
// stream): initialize, tools/list, tools/call. The rules are in shape.ts, tested from
// apps/web/src/mcp.test.ts; the lookups are the Telegram bot's (../telegram/lines.ts).
//
// Who is asking: a connect token, made in Settings > Connect an AI
// (create_connect_token, the connect_tokens migration). Only its hash is kept, it names
// the pads it may read (or all of them), and it can be revoked on its own. A capture
// token is turned away: it adds lines and reads nothing. A session's token is not taken
// either, so nothing that holds a session can be pointed here by mistake.
//
// The rows are read with the service role, so every query here names the user. A token in
// the address is in this project's request logs, which only the project's owner reads; the
// header keeps it out of them.
import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2'
import { tokenHash } from '../capture/shape.ts'
import { readStart, todayIn } from '../telegram/shape.ts'
import { slotWords, type Line, type Table } from '../telegram/lines.ts'
import { bearerOf, handle, INBOX, scoped, table } from './shape.ts'
import { watched } from '../_shared/report.ts'

const env = (k: string) => Deno.env.get(k) ?? ''
const TZ = env('TELEGRAM_TZ') || 'Asia/Manila' // the bot's: an account has no time zone of its own yet
const MAX_ROWS = 20_000
const MAX_BODY = 100_000

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'authorization, content-type, accept, mcp-protocol-version, mcp-session-id',
  'Access-Control-Max-Age': '86400',
}
const json = (body: unknown, status = 200, more: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json', ...more } })
const refuse = (status: number, message: string, more: Record<string, string> = {}) =>
  json({ jsonrpc: '2.0', id: null, error: { code: -32000, message } }, status, more)

interface Who { id: string; user: string; pads: string[] | null }

async function whoIs(admin: SupabaseClient, bearer: string): Promise<Who | null> {
  const { data } = await admin.from('capture_tokens').select('id, user_id, pads')
    .eq('token_hash', await tokenHash(bearer)).eq('scope', 'connect').is('revoked_at', null).maybeSingle()
  if (!data) return null
  await admin.from('capture_tokens').update({ last_used_at: new Date().toISOString() }).eq('id', data.id)
  return { id: data.id as string, user: data.user_id as string, pads: (data.pads as string[] | null) ?? null }
}

// Every row of the account that is not deleted, as the bot loads them, then only what the
// token may read.
async function load(admin: SupabaseClient, who: Who): Promise<Table> {
  const rows: Line[] = []
  for (let from = 0; from < MAX_ROWS; from += 1000) {
    const { data, error } = await admin.from('nodes')
      .select('id, parent_id, rank, text, done, done_at, doing, cancelled, header, divider, pad, slot, icon, color, pinned, later_until, repeat_plan, trashed, deleted_at')
      .eq('user_id', who.user).order('id').range(from, from + 999)
    if (error) throw error
    // The tools read the day and the rule by their old names (see the bot's load).
    rows.push(...(data as (Line & { later_until: string | null; repeat_plan: string | null })[]).map((r) => ({ ...r, out_until: r.later_until, repeat_rule: r.repeat_plan })))
    if (data.length < 1000) break
  }
  return table(scoped(rows, who.pads))
}

Deno.serve(watched('mcp', async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS })
  // No stream to listen on and no session to end.
  if (req.method !== 'POST') return refuse(405, 'POST only', { Allow: 'POST, OPTIONS' })

  const bearer = bearerOf(req.headers.get('Authorization'), new URL(req.url).pathname)
  const unknown = { 'WWW-Authenticate': 'Bearer realm="HissyPad"' }
  if (!bearer) return refuse(401, 'Send a connect token from HissyPad\'s Settings > Connect an AI', unknown)
  const admin = createClient(env('SUPABASE_URL'), env('SUPABASE_SERVICE_ROLE_KEY'), {
    auth: { persistSession: false, autoRefreshToken: false },
  })
  const who = await whoIs(admin, bearer)
  if (!who) return refuse(401, 'That token is not a live connect token. Make one in HissyPad\'s Settings > Connect an AI', unknown)

  const raw = await req.text()
  if (raw.length > MAX_BODY) return refuse(413, 'Too long')
  let msg: unknown
  try { msg = JSON.parse(raw) } catch { return json({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Not JSON' } }, 400) }

  // Read once a request, and only when a tool asks.
  let rows: Promise<Table> | null = null
  const answer = await handle(msg, {
    rows: () => (rows ??= load(admin, who)),
    inbox: !who.pads || who.pads.includes(INBOX),
    clock: async () => {
      const { data } = await admin.from('hour_settings').select('value').eq('user_id', who.user).eq('key', 'day.start').maybeSingle()
      const start = readStart(data?.value)
      return { tz: TZ, start, today: todayIn(new Date(), TZ, start) }
    },
    // The capture function does the adding, with this same token: one place writes a line.
    add: async (input) => {
      const res = await fetch(`${env('SUPABASE_URL')}/functions/v1/capture`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${bearer}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(input),
      })
      const body = await res.json().catch(() => null) as { id?: string; text?: string; duplicate?: boolean; error?: string; pad?: string; slot?: string; later?: string; doing?: boolean; done?: boolean } | null
      if (!res.ok || !body?.id) return { error: body?.error ?? 'Could not save the line' }
      // A link caught before and still open is left where it is, as it is.
      if (body.duplicate) return { added: body.text, id: body.id, already_there: true }
      return {
        added: body.text, id: body.id, where: body.pad ?? 'Inbox',
        ...(body.slot ? { scheduled: slotWords(body.slot) ?? body.slot } : {}), ...(body.later ? { later_until: body.later } : {}),
        ...(body.doing ? { state: 'doing' } : {}), ...(body.done ? { state: 'done' } : {}),
      }
    },
    // The one write this function makes itself: a patch of done, of doing or of the
    // archive's columns, on rows shape.ts took from what the token reads. A change from outside is a
    // write to the account, as a device's is, so a lapsed account is refused as capture
    // refuses it. The server's trigger keeps a row a device stamped later, so what comes
    // back with this stamp is what took.
    write: async ({ ids, patch }) => {
      const { data: plan } = await admin.rpc('sync_state', { uid: who.user })
      if ((plan as { state?: string } | null)?.state === 'lapsed') return { error: 'Sync is paused: the free days are over. Subscribe in Settings > Sync.' }
      const stamp = Date.parse(patch.updated_at as string)
      const took: string[] = []
      for (let from = 0; from < ids.length; from += 100) {
        const { data, error } = await admin.from('nodes').update(patch)
          .eq('user_id', who.user).in('id', ids.slice(from, from + 100)).select('id, updated_at')
        if (error) throw error
        for (const r of data ?? []) if (Date.parse(r.updated_at as string) === stamp) took.push(r.id as string)
      }
      return took
    },
  })
  if (answer === null) return new Response(null, { status: 202, headers: CORS })
  return json(answer)
}))
