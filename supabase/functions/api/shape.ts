// The rules of the HissyPad API, with nothing of Deno's in them so Vitest can run them
// (apps/web/src/api.test.ts). index.ts finds out who is asking, loads the rows and writes.
// The API as its users read it is docs/API.md: change the two together.
//
// It reads and changes what the MCP connector does (../mcp/shape.ts: `scoped`, `change`),
// but for a program and not a model: whole texts, whole pads, ids to follow, statuses.
import { change, INBOX, type Write } from '../mcp/shape.ts'
import { FOREVER, placeOf, search, slotWords, stateOf, type Line, type State, type Table } from '../telegram/lines.ts'

export const PAGE = 1000      // lines a page of a pad
export const MAX_IDS = 50     // ids a lookup
const LEGACY = ['today', 'later'] // pad rows of before, kept alive and out of sight

// ---- What a line looks like from outside ----------------------------------------------

export interface ApiLine {
  id: string
  pad_id: string            // the nil uuid for the Inbox
  parent_id: string | null  // null: at the top level of its pad
  text: string              // whole, never cut
  state: State
  kind: 'line' | 'header' | 'divider'
  pinned: boolean
  recurring: boolean        // the template of a recurring item: it cannot be changed from here
  scheduled: string | null  // "2026-12-24", "2026-12-24 14:00-16:00", "2026-12-24 night"
  later_until: string | null
  done_at: string | null
  archived: boolean
}

const isPad = (t: Table, r: Line) => r.pad === true && (r.parent_id === null || !t.byId.has(r.parent_id))
const isLegacy = (r: Line) => LEGACY.includes(r.text.trim().toLowerCase())
const live = (r: Line) => r.deleted_at === null

export function lineOf(t: Table, r: Line): ApiLine {
  let pad: string = INBOX
  const seen = new Set<string>()
  for (let x: Line | undefined = r; x && !seen.has(x.id); x = x.parent_id === null ? undefined : t.byId.get(x.parent_id)) {
    seen.add(x.id)
    if (isPad(t, x) && !isLegacy(x)) pad = x.id
  }
  const up = r.parent_id === null ? undefined : t.byId.get(r.parent_id)
  return {
    id: r.id,
    pad_id: pad,
    parent_id: up && !isPad(t, up) ? up.id : null,
    text: r.text,
    state: stateOf(r),
    kind: r.header ? 'header' : r.divider ? 'divider' : 'line',
    pinned: r.pinned === true,
    recurring: !!r.repeat_rule || r.out_until === FOREVER,
    scheduled: slotWords(r.slot),
    later_until: r.out_until && r.out_until !== FOREVER ? r.out_until : null,
    done_at: r.done ? r.done_at ?? null : null,
    archived: !live(r),
  }
}

// ---- Reads ------------------------------------------------------------------------------

export interface ApiPad { id: string; name: string }

export function pads(t: Table, inbox: boolean): ApiPad[] {
  const own = (t.kids.get(null) ?? []).filter((r) => r.pad && live(r) && !isLegacy(r) && r.text.trim() !== '')
  return [...(inbox ? [{ id: INBOX, name: 'Inbox' }] : []), ...own.map((r) => ({ id: r.id, name: r.text }))]
}

const STATES = ['open', 'done', 'any'] as const
type Want = (typeof STATES)[number]

// A pad's lines at every depth, flat, in the pad's order: a line, then what is under it.
// Blank lines are left out, and archived ones with all that is under them. A line of
// another state than the one asked for is left out and what is under it is not.
export function padLines(t: Table, pad: string, want: Want): ApiLine[] {
  const out: ApiLine[] = []
  const walk = (list: readonly Line[]) => {
    for (const r of list) {
      if (!live(r) || isPad(t, r)) continue
      if (r.text.trim() !== '' && (want === 'any' || (want === 'done') === r.done)) out.push(lineOf(t, r))
      walk(t.kids.get(r.id) ?? [])
    }
  }
  walk(t.kids.get(pad === INBOX ? null : pad) ?? [])
  return out
}

// ---- Requests -----------------------------------------------------------------------------

export interface Asked { method: string; path: string; query: URLSearchParams; body: () => Promise<unknown> }
export interface Answer { status: number; body: unknown }

export interface Context {
  rows: () => Promise<Table>
  clock: () => Promise<{ tz: string; start: number; today: string }>
  who: { label: string; pads: string[] | null }
  add: (input: { text: string; url: string; note: string }) => Promise<Answer>  // through the capture function
  write: (w: Write) => Promise<string[] | { error: string }>
  end: () => Promise<void>                                                     // revokes the token that asks
  now?: () => string
}

const ok = (body: unknown, status = 200): Answer => ({ status, body })
const no = (status: number, error: string): Answer => ({ status, body: { error } })

// The path after the function's own name: '/functions/v1/api/v1/pads' and '/api/v1/pads'
// are both ['pads']. Null for a path that is not of this version.
export function partsOf(pathname: string): string[] | null {
  const m = /^(?:\/functions\/v1)?\/api\/v1(?:\/(.*))?$/.exec(pathname.replace(/\/+$/, ''))
  if (!m) return null
  return (m[1] ?? '').split('/').filter(Boolean)
}

export async function answer(asked: Asked, ctx: Context): Promise<Answer> {
  const parts = partsOf(asked.path)
  if (!parts) return no(404, 'No such address. The API is under /v1: see docs/API.md')
  const [what, id, more] = parts
  const inbox = !ctx.who.pads || ctx.who.pads.includes(INBOX)
  const only = (...methods: string[]) => (methods.includes(asked.method) ? null : no(405, `${methods.join(' or ')} only`))

  if (what === 'connection' && parts.length === 1) {
    const wrong = only('GET', 'DELETE')
    if (wrong) return wrong
    if (asked.method === 'DELETE') { await ctx.end(); return ok({ ended: true }) }
    const { today, tz } = await ctx.clock()
    return ok({ name: ctx.who.label, pads: ctx.who.pads ? 'picked' : 'all', today, time_zone: tz })
  }

  if (what === 'pads' && parts.length === 1) {
    const wrong = only('GET')
    if (wrong) return wrong
    const [t, { today, tz }] = await Promise.all([ctx.rows(), ctx.clock()])
    return ok({ pads: pads(t, inbox), today, time_zone: tz })
  }

  if (what === 'pads' && id && more === 'lines' && parts.length === 3) {
    const wrong = only('GET')
    if (wrong) return wrong
    const want = (asked.query.get('state') || 'open') as Want
    if (!STATES.includes(want)) return no(400, 'state is open, done or any')
    const cursor = asked.query.get('cursor') || '0'
    if (!/^\d{1,6}$/.test(cursor)) return no(400, 'cursor is the next_cursor of the page before')
    const t = await ctx.rows()
    if (!pads(t, inbox).some((p) => p.id === id)) return no(404, 'No pad has that id')
    const from = Number(cursor)
    const all = padLines(t, id, want)
    return ok({ lines: all.slice(from, from + PAGE), total: all.length, next_cursor: from + PAGE < all.length ? String(from + PAGE) : null })
  }

  if (what === 'lines' && parts.length === 1) {
    const wrong = only('GET', 'POST')
    if (wrong) return wrong
    if (asked.method === 'POST') {
      const b = await asked.body() as Record<string, unknown> | null
      const str = (k: string) => (b && typeof b[k] === 'string' ? (b[k] as string) : '')
      if (!str('text').trim() && !str('url').trim()) return no(400, 'Send a JSON object with text or url')
      return ctx.add({ text: str('text'), url: str('url'), note: str('note') })
    }
    const ids = asked.query.get('ids')
    const q = asked.query.get('q')?.trim()
    if (ids !== null) {
      const list = [...new Set(ids.split(',').map((x) => x.trim()).filter(Boolean))]
      if (list.length > MAX_IDS) return no(400, `At most ${MAX_IDS} ids`)
      const t = await ctx.rows()
      return ok({ lines: list.map((x) => t.byId.get(x)).filter((r): r is Line => !!r && !isPad(t, r)).map((r) => lineOf(t, r)) })
    }
    if (!q) return no(400, 'Give ids or q')
    const want = (asked.query.get('state') || 'any') as Want
    if (!STATES.includes(want)) return no(400, 'state is open, done or any')
    const t = await ctx.rows()
    const found = search(t, { query: q, state: want, include_archived: asked.query.get('archived') === 'true' })
    // Where each one is, in words: a line found alone says nothing of its place.
    return ok({ lines: found.lines.map((s) => { const r = t.byId.get(s.id)!; const at = placeOf(t, r); return { ...lineOf(t, r), pad: at.pad, under: at.under } }), more: found.more })
  }

  if (what === 'lines' && id && parts.length === 2) {
    const wrong = only('GET', 'PATCH')
    if (wrong) return wrong
    const patch = asked.method === 'PATCH' ? await asked.body() as Record<string, unknown> | null : null
    if (asked.method === 'PATCH') {
      const keys = patch && typeof patch === 'object' ? Object.keys(patch) : []
      const good = keys.length === 1 && (patch!.state === 'done' || patch!.state === 'open' || patch!.archived === true)
      if (!good) return no(400, 'Send { "state": "done" }, { "state": "open" } or { "archived": true }')
    }
    const t = await ctx.rows()
    const r = t.byId.get(id)
    if (!r || isPad(t, r)) return no(404, 'No line has that id')
    if (!patch) return ok({ line: lineOf(t, r) })
    const archive = patch.archived === true
    // Asked twice (a retry after a lost answer) is as good as once.
    if (archive ? !live(r) : live(r) && r.done === (patch.state === 'done')) return ok({ line: lineOf(t, r) })
    const c = change(t, archive ? 'archive_lines' : 'mark_done', { ids: [id], done: patch.state === 'done' }, (ctx.now ?? (() => new Date().toISOString()))())
    if ('error' in c) return no(409, c.error)
    if (!c.write) return no(409, c.skipped[0]?.why ?? 'It cannot be changed from here')
    const took = await ctx.write(c.write)
    if (!Array.isArray(took)) return no(402, took.error)
    if (!took.includes(id)) return no(409, 'A device changed it just now. Try again.')
    return ok({ line: lineOf(t, { ...r, ...c.write.patch } as Line) })
  }

  return no(404, 'No such address. See docs/API.md')
}
