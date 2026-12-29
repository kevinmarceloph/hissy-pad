// The HissyPad API: another site or a script reads the pads a person picked for it, adds a
// line to the Inbox, and crosses out, archives or
// moves a line. docs/API.md is how to use it.
//
//   GET    /functions/v1/api/v1/pads              Authorization: Bearer <a connect token>
//   GET    /functions/v1/api/v1/pads/<id>/lines
//   GET    /functions/v1/api/v1/lines?ids=…  ?q=…
//   POST   /functions/v1/api/v1/lines
//   GET    /functions/v1/api/v1/lines/<id>
//   PATCH  /functions/v1/api/v1/lines/<id>
//   GET    /functions/v1/api/v1/connection        DELETE ends it
//   GET    /functions/v1/api/v1/tools             every tool of the MCP connector
//   POST   /functions/v1/api/v1/tools/<name>      calls one, with its input as the body
//
// Who is asking: a connect token, the MCP connector's (functions/mcp), with the same reach.
// A site gets one from the connect page (apps/web/connect.html), where the person picks the
// pads. It is taken from the header alone, never from the address. Any origin may ask: there
// are no cookies, so a page without a token has nothing to send.
//
// The rules are in shape.ts, tested from apps/web/src/api.test.ts.
import { createClient } from 'npm:@supabase/supabase-js@2'
import { capture, clock, context, whoIs, write } from '../_shared/connect.ts'
import { bearerOf } from '../mcp/shape.ts'
import { answer } from './shape.ts'
import { watched } from '../_shared/report.ts'

const env = (k: string) => Deno.env.get(k) ?? ''
const MAX_BODY = 100_000

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, PATCH, DELETE, OPTIONS',
  'Access-Control-Allow-Headers': 'authorization, content-type, accept',
  'Access-Control-Max-Age': '86400',
}
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } })

Deno.serve(watched('api', async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS })
  const bearer = bearerOf(req.headers.get('Authorization'), '')
  if (!bearer) return json({ error: 'Send a connect token: Authorization: Bearer hp_...' }, 401)
  const admin = createClient(env('SUPABASE_URL'), env('SUPABASE_SERVICE_ROLE_KEY'), {
    auth: { persistSession: false, autoRefreshToken: false },
  })
  const who = await whoIs(admin, bearer)
  if (!who) return json({ error: 'That connection has ended or never was. Connect again.' }, 401)

  const url = new URL(req.url)
  const tools = context(admin, who, bearer) // the rows are read once, for the tools and the rest
  const { status, body } = await answer({
    method: req.method,
    path: url.pathname,
    query: url.searchParams,
    body: async () => {
      const raw = await req.text()
      if (raw.length > MAX_BODY) return null
      try { return JSON.parse(raw) } catch { return null }
    },
  }, {
    who,
    rows: tools.rows,
    tools,
    clock: () => clock(admin, who),
    add: async (input) => {
      const { status, body } = await capture(bearer, input)
      if (status >= 400 || !body?.id) return { status: status >= 400 ? status : 502, body: { error: body?.error ?? 'Could not save the line' } }
      return { status: body.duplicate ? 200 : 201, body: { id: body.id, text: body.text, duplicate: body.duplicate === true } }
    },
    write: (w) => write(admin, who, w),
    end: async () => {
      const { error } = await admin.from('capture_tokens').update({ revoked_at: new Date().toISOString() }).eq('id', who.id).eq('user_id', who.user)
      if (error) throw error
    },
  })
  return json(body, status)
}))
