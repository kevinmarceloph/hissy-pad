// The MCP connector: an AI app (Claude, ChatGPT, Cursor, anything that speaks MCP) reads
// the account's lines as context, can add a line to the Inbox or to a pad it reads, with a
// time, and can cross lines out, mark them as doing or archive them when asked to
// (mark_done, mark_doing, archive_lines: Kevin, 2026-12-23), cancel them, move them to
// another pad or under another line, and change a line's words (mark_cancelled, move_lines,
// edit_line: Kevin, 2026-12-24).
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
// Reading the rows and writing them is in ../_shared/connect.ts, which the API
// (functions/api) uses too. A token in the address is in this project's request logs, which
// only the project's owner reads; the header keeps it out of them.
import { createClient } from 'npm:@supabase/supabase-js@2'
import { slotWords, type Table } from '../telegram/lines.ts'
import { capture, clock, load, whoIs, write, writes } from '../_shared/connect.ts'
import { bearerOf, handle, INBOX } from './shape.ts'
import { watched } from '../_shared/report.ts'

const env = (k: string) => Deno.env.get(k) ?? ''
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
    clock: () => clock(admin, who),
    add: async (input) => {
      const { status, body } = await capture(bearer, input)
      if (status >= 400 || !body?.id) return { error: body?.error ?? 'Could not save the line' }
      // A link caught before and still open is left where it is, as it is.
      if (body.duplicate) return { added: body.text, id: body.id, already_there: true }
      return {
        added: body.text, id: body.id, where: body.pad ?? 'Inbox',
        ...(body.slot ? { scheduled: slotWords(body.slot) ?? body.slot } : {}), ...(body.later ? { later_until: body.later } : {}),
        ...(body.doing ? { state: 'doing' } : {}), ...(body.done ? { state: 'done' } : {}),
      }
    },
    write: (w) => write(admin, who, w),
    writes: (w) => writes(admin, who, w),
  })
  if (answer === null) return new Response(null, { status: 202, headers: CORS })
  return json(answer)
}))
