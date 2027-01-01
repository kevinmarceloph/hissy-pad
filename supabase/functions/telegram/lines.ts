// What the Telegram bot's tools answer with: lookups over one account's rows, as plain
// functions with nothing of Deno's in them and no import, so Vitest can run them
// (apps/web/src/telegram.test.ts). index.ts loads the rows and hands them over.
//
// The rows are as the server keeps them (snake_case, see packages/core/src/sync/wire.ts).
// Everything here only reads. What a tool gives back is small on purpose: a line is its
// words, its state and where it is, never the whole row.

export interface Line {
  id: string
  parent_id: string | null
  rank: string
  text: string
  done: boolean
  done_at?: string | null
  doing?: boolean
  cancelled?: boolean
  header?: boolean
  divider?: boolean
  pad?: boolean
  slot?: string | null
  icon?: string | null  // a pad's or a sub-pad's look (2026-12-09): the pad is the category
  color?: string | null
  listed?: boolean | null // whether the row is listed with the pads (core's listed.ts, 2026-12-31): a line that says true is a sub-pad wherever it is; null is a row from before
  home?: string | null  // a sub item's own pad (2026-12-27): a pad's or a sub-pad's row id, 'inbox', or 'none' for no pad
  pinned?: boolean
  out_until?: string | null
  repeat_rule?: string | null
  // What the connector's tools write and so have to read (mcp/shape.ts, 2026-12-29); the
  // bot's own lookups do not use them.
  numbered?: boolean
  checkbox?: boolean
  later_rank?: string | null
  pad_type?: string | null
  hidden?: boolean
  collapsed?: boolean
  origin?: string | null
  trashed?: boolean
  deleted_at: string | null
}


export const FOREVER = '9999-12-31' // a recurring item's template: out and never back
const REPEAT_DAY = '9999-01-01'     // the day a template's sub items keep their hours on
const LEGACY_PADS = ['today', 'later'] // pad rows of before, kept alive and out of sight
const MAX_HITS = 40
const MAX_TEXT = 300

export interface Table {
  byId: Map<string, Line>
  kids: Map<string | null, Line[]>
}

// Deleted lines are gone for the bot. Archived ones (deleted_at set, not trashed) stay,
// marked. A row whose parent is not here is a root line, as the apps read it.
export function table(rows: readonly Line[]): Table {
  const byId = new Map<string, Line>()
  for (const r of rows) if (!r.trashed) byId.set(r.id, r)
  const kids = new Map<string | null, Line[]>()
  for (const r of byId.values()) {
    const p = r.parent_id !== null && byId.has(r.parent_id) ? r.parent_id : null
    const list = kids.get(p)
    if (list) list.push(r)
    else kids.set(p, [r])
  }
  // Ranks are compared as plain strings (compareRank in packages/core/src/rank.ts).
  for (const list of kids.values()) list.sort((a, b) => (a.rank < b.rank ? -1 : a.rank > b.rank ? 1 : 0))
  return { byId, kids }
}

const parentOf = (t: Table, r: Line) => (r.parent_id !== null ? t.byId.get(r.parent_id) : undefined)
const isLegacy = (r: Line) => r.pad === true && LEGACY_PADS.includes(r.text.trim().toLowerCase())
const archived = (r: Line) => r.deleted_at !== null
const blank = (r: Line) => r.text.trim() === ''
const clip = (s: string) => (s.length > MAX_TEXT ? s.slice(0, MAX_TEXT) + '…' : s)

export type State = 'open' | 'doing' | 'done' | 'cancelled'
export function stateOf(r: Line): State {
  if (r.done) return r.cancelled ? 'cancelled' : 'done'
  return r.doing ? 'doing' : 'open'
}

// The pad a line is in and the lines over it, nearest last.
export function placeOf(t: Table, r: Line): { pad: string; under: string[] } {
  const under: string[] = []
  let pad = 'Inbox'
  const seen = new Set<string>([r.id])
  for (let p = parentOf(t, r); p && !seen.has(p.id); p = parentOf(t, p)) {
    seen.add(p.id)
    if (p.pad && parentOf(t, p) === undefined) pad = isLegacy(p) ? 'Inbox' : p.text
    else under.unshift(clip(p.text))
  }
  return { pad, under }
}

// A line's category (2026-12-09: the pad is the category): the name of the nearest sub-pad
// over it that has an icon or a color (a line that is listed, or a header from before at the top level of a pad; its name is
// its first line up to an em dash, as the apps list it), else its pad's when the pad has a
// look, else none. A pad row or a sub-pad itself says its own.
export function categoryOf(t: Table, r: Line): string {
  const look = (x: Line) => !!x.icon || !!x.color
  const subName = (text: string) => { const line = text.split('\n')[0]!.trim(); return line.split('\u2014')[0]!.trim() || line }
  const top = (x: Line) => { const up = parentOf(t, x); return up === undefined || (up.pad === true && parentOf(t, up) === undefined) }
  // core's isSubPad: a line that is listed, or, with nothing said, a header at the top level.
  const subPad = (x: Line) => !(x.pad && parentOf(t, x) === undefined) && (x.listed === true || (x.listed !== false && x.header === true && !x.pad && top(x)))
  const seen = new Set<string>()
  let x: Line | undefined = r
  while (x && !seen.has(x.id)) {
    seen.add(x.id)
    const up = parentOf(t, x)
    if (look(x) && !archived(x) && ((x.pad && up === undefined && !isLegacy(x)) || subPad(x))) return x.pad && up === undefined ? x.text : subName(x.text)
    // A line that says it is of no pad (core's HOME_NONE, 2027-01-01): any line in a pad can.
    if (x.home === 'none' && up && !x.pad && !subPad(x)) return ''
    // A sub item given a pad of its own (core's home.ts, 2026-12-27): it is of that pad,
    // whatever line it is under. 'inbox' is the Inbox, which is no category.
    if (x.home && up && !up.pad && !subPad(up)) {
      if (x.home === 'inbox') return ''
      const to = t.byId.get(x.home)
      if (to && !archived(to) && (to.pad || subPad(to))) {
        x = to
        continue
      }
    }
    x = up
  }
  return ''
}

// The names of the categories: the pads and sub-pads that have a look.
export function categoryNames(t: Table): string[] {
  return [...new Set([...t.byId.values()].map((r) => categoryOf(t, r)).filter((c) => c !== ''))]
}

// "2026-12-08", "2026-12-08 14:00-16:00", or hours alone for a template's sub item. A
// slot is 'YYYY-MM-DD' or 'YYYY-MM-DDTHH' with '+N' for a run, runs apart by commas.
export function slotWords(slot: string | null | undefined): string | null {
  if (!slot) return null
  const hh = (h: number) => `${String(h % 24).padStart(2, '0')}:00`
  const parts: string[] = []
  for (const run of slot.split(',')) {
    // A day's night, 'YYYY-MM-DDN' (2026-12-10): no hour, after the day's hours.
    const night = /^(\d{4}-\d{2}-\d{2})N$/.exec(run.trim())
    if (night) {
      parts.push(`${night[1]} night`)
      continue
    }
    const m = /^(\d{4}-\d{2}-\d{2})(?:T(\d{1,2})(?:\+(\d+))?)?$/.exec(run.trim())
    if (!m) continue
    const day = m[1] === REPEAT_DAY ? '' : m[1]!
    if (m[2] === undefined) parts.push(day)
    else {
      const from = Number(m[2])
      parts.push(`${day} ${hh(from)}-${hh(from + Number(m[3] ?? 1))}`.trim()) // '+N' is N hours in all, as core's slotKey writes it
    }
  }
  return parts.filter(Boolean).join(', ') || null
}

export interface Shown {
  id: string
  text: string
  state: State
  pad: string
  under?: string[]
  kind?: 'pad' | 'header' | 'divider'
  scheduled?: string
  later_until?: string
  recurring?: true
  category?: string
  pinned?: true
  archived?: true
  done_at?: string
  sub_items?: number
}

export function show(t: Table, r: Line): Shown {
  const { pad, under } = placeOf(t, r)
  const out: Shown = { id: r.id, text: clip(r.text), state: stateOf(r), pad }
  if (under.length) out.under = under
  if (r.pad) out.kind = 'pad'
  else if (r.header) out.kind = 'header'
  else if (r.divider) out.kind = 'divider'
  const when = slotWords(r.slot)
  if (when) out.scheduled = when
  if (r.out_until === FOREVER) out.recurring = true
  else if (r.out_until) out.later_until = r.out_until
  const cat = categoryOf(t, r)
  if (cat) out.category = cat
  if (r.pinned) out.pinned = true
  if (archived(r)) out.archived = true
  if (r.done && r.done_at) out.done_at = r.done_at
  const n = (t.kids.get(r.id) ?? []).filter((k) => !archived(k) && !blank(k)).length
  if (n) out.sub_items = n
  return out
}

// A line the bot may list: it has words, and is not one of the rows kept out of sight.
const listed = (r: Line) => !blank(r) && !isLegacy(r)

export interface Found { lines: Shown[]; more: number }
const cut = (t: Table, rows: Line[], limit = MAX_HITS): Found =>
  ({ lines: rows.slice(0, limit).map((r) => show(t, r)), more: Math.max(0, rows.length - limit) })

const fold = (s: string) => s.normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase()
export const wordsOf = (q: string) => fold(q).split(/[^\p{L}\p{N}]+/u).filter(Boolean)

export interface SearchInput {
  query?: string | undefined
  state?: 'open' | 'done' | 'any' | undefined // open is open or doing; done is done or cancelled
  pad?: string | undefined
  category?: string | undefined
  include_archived?: boolean | undefined // true unless said: archived lines are searched too
  done_from?: string | undefined           // only lines crossed out on or after this day (YYYY-MM-DD)
  done_to?: string | undefined             // and on or before this one; a day is Hours' day
  scheduled?: 'yes' | 'no' | 'any' | undefined // given a day or an hour, or not
}

// How the account's days are read: its time zone and its day start.
export interface Clock { tz: string; start: number }
const UTC: Clock = { tz: 'UTC', start: 0 }

const samePad = (name: string, want: string) => fold(name).trim() === fold(want).trim()

// Every word of the query has to be in the line (or, for a line with few words of its
// own, in the lines over it). Archived lines are searched unless include_archived is false
// (Kevin, 2026-12-15: archived is All Mail; deleted lines are never there). The best are
// first: the whole phrase, then open lines; with a done day asked for, the latest done.
export function search(t: Table, input: SearchInput, clock: Clock = UTC): Found {
  const words = wordsOf(input.query ?? '')
  const phrase = fold(input.query ?? '').trim()
  const from = input.done_from && DAY.test(input.done_from) ? input.done_from : null
  const to = input.done_to && DAY.test(input.done_to) ? input.done_to : null
  const state = from || to ? 'done' : input.state ?? 'any'
  const hits: { r: Line; score: number }[] = []
  for (const r of t.byId.values()) {
    if (!listed(r) || r.pad) continue
    if (archived(r) && input.include_archived === false) continue
    if (state === 'open' && r.done) continue
    if (state === 'done' && !r.done) continue
    if (from || to) {
      const day = r.done_at ? dayOf(r.done_at, clock.tz, clock.start) : ''
      if (!day || (from && day < from) || (to && day > to)) continue
    }
    if (input.scheduled === 'yes' && !r.slot) continue
    if (input.scheduled === 'no' && r.slot) continue
    const place = placeOf(t, r)
    if (input.pad && !samePad(place.pad, input.pad)) continue
    const cat = categoryOf(t, r)
    if (input.category && !samePad(cat, input.category)) continue
    const own = fold(r.text)
    const around = fold([...place.under, place.pad, cat].join(' '))
    if (!words.every((w) => own.includes(w) || around.includes(w))) continue
    if (words.length && !words.some((w) => own.includes(w))) continue
    let score = 0
    if (phrase && own.includes(phrase)) score += 4
    score += words.filter((w) => own.includes(w)).length
    if (!r.done) score += 1
    if (archived(r)) score -= 1
    hits.push({ r, score })
  }
  const latest = (a: Line, b: Line) => (b.done_at ?? '').localeCompare(a.done_at ?? '')
  hits.sort((a, b) => b.score - a.score || (state === 'done' ? latest(a.r, b.r) : 0) || (a.r.rank < b.r.rank ? -1 : 1))
  return cut(t, hits.map((h) => h.r))
}

// One line with what is under it, two levels down, archived sub items too (marked).
export function getLine(t: Table, id: string): { line: Shown; sub_items: unknown[] } | { error: string } {
  const r = t.byId.get(id)
  if (!r) return { error: 'No line has that id' }
  const under = (p: Line, depth: number): unknown[] =>
    (t.kids.get(p.id) ?? []).filter((k) => listed(k)).slice(0, MAX_HITS).map((k) => {
      const s = show(t, k)
      const { pad: _pad, under: _under, ...rest } = s
      return depth > 0 && s.sub_items ? { ...rest, sub: under(k, depth - 1) } : rest
    })
  return { line: show(t, r), sub_items: under(r, 1) }
}

export interface PadInfo { name: string; open: number; done: number }

// The Inbox, then the user's pads in their order. Counts are top-level lines.
export function listPads(t: Table): PadInfo[] {
  const roots = t.kids.get(null) ?? []
  const count = (rows: Line[]): Omit<PadInfo, 'name'> => {
    const live = rows.filter((r) => listed(r) && !archived(r) && !r.pad && !r.divider && !r.out_until)
    return { open: live.filter((r) => !r.done).length, done: live.filter((r) => r.done).length }
  }
  const out: PadInfo[] = [{ name: 'Inbox', ...count(roots) }]
  for (const p of roots) {
    if (p.pad && !archived(p) && listed(p)) out.push({ name: p.text, ...count(t.kids.get(p.id) ?? []) })
  }
  return out
}

// A pad's top-level lines in its order: the Inbox's with no name given. Lines that are
// out until a later day and recurring templates are the Inbox's too, and say so.
export function listLines(t: Table, input: { pad?: string | undefined; state?: 'open' | 'done' | 'any' | undefined }): Found | { error: string } {
  const roots = t.kids.get(null) ?? []
  let rows: Line[]
  if (!input.pad || samePad('Inbox', input.pad)) rows = roots.filter((r) => !r.pad)
  else {
    const pad = roots.find((r) => r.pad && !archived(r) && listed(r) && samePad(r.text, input.pad!))
    if (!pad) return { error: `No pad is named "${input.pad}". The pads: ${listPads(t).map((p) => p.name).join(', ')}` }
    rows = t.kids.get(pad.id) ?? []
  }
  const state = input.state ?? 'open'
  rows = rows.filter((r) => listed(r) && !archived(r) && (state === 'any' || (state === 'open') === !r.done))
  return cut(t, rows)
}

// A day as Hours draws it, in the account's time zone, from a moment: a day starts at the
// account's day start (0-23), so with days that start at 6, 1am is still the day before.
export function dayOf(iso: string, tz: string, start = 0): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  return new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(d.getTime() - start * 3_600_000))
}

const DAY = /^\d{4}-\d{2}-\d{2}$/
export function addDays(day: string, n: number): string {
  const [y = 1970, m = 1, d = 1] = day.split('-').map(Number)
  const at = new Date(Date.UTC(y, m - 1, d + n))
  return at.toISOString().slice(0, 10)
}
const daysApart = (a: string, b: string) => Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 86_400_000)

// The day each hour of a slot is drawn on (core's slotHours, then the day start), or the
// day alone for a slot that is a day with no hour. Empty for a slot that does not read
// and for a template's sub item's hours, which are on no real day.
export function slotDays(slot: string | null | undefined, start = 0): { day: string; hour: number | null }[] {
  if (!slot) return []
  if (DAY.test(slot)) return [{ day: slot, hour: null }]
  const out: { day: string; hour: number | null }[] = []
  for (const run of slot.split(',')) {
    const m = /^(\d{4}-\d{2}-\d{2})T(\d{2})(?:\+(\d{1,2}))?$/.exec(run.trim())
    if (!m) return []
    if (m[1] === REPEAT_DAY) return []
    for (let i = 0; i < Number(m[3] ?? 1); i++) {
      const h = Number(m[2]) + i
      const day = addDays(m[1]!, Math.floor(h / 24))
      const hour = h % 24
      out.push({ day: hour < start ? addDays(day, -1) : day, hour })
    }
  }
  return out
}

export interface DayFound {
  day: string
  scheduled: Shown[]                         // given to the day, with or without hours
  late: (Shown & { days_late: number })[]   // given to an earlier day and still open
  coming_back: Shown[]                       // back from Later on the day
  done_that_day: Shown[]                     // crossed out during the day, scheduled or not, archived too
  more?: number
}

// What a day holds, as Today draws it: the lines given to it (with or without an hour),
// the late ones (all of their slot before the day, and still open: Today's Stale section),
// the lines that come back from Later on it, and the lines crossed out during it. A day
// starts at the account's day start (`start`), as in the apps. Late lines are only listed
// for today and later: a day that is over had its own.
export function onDay(t: Table, day: string, tz: string, start = 0, today?: string): DayFound | { error: string } {
  if (!DAY.test(day)) return { error: 'day has to be YYYY-MM-DD' }
  const scheduled: { r: Line; first: string }[] = []
  const late: { r: Line; days: number }[] = []
  const back: Line[] = []
  const done: Line[] = []
  const lateToo = !today || day >= today
  for (const r of t.byId.values()) {
    if (!listed(r) || r.pad || r.repeat_rule) continue
    // Crossed out during the day, scheduled or not, archived or not.
    if (r.done && r.done_at && dayOf(r.done_at, tz, start) === day) done.push(r)
    if (archived(r)) continue
    const days = slotDays(r.slot, start)
    const mine = days.filter((d) => d.day === day)
    if (mine.length) scheduled.push({ r, first: mine[0]!.hour === null ? '' : String(mine[0]!.hour).padStart(2, '0') })
    else if (lateToo && days.length && !r.done && days.every((d) => d.day < day)) {
      late.push({ r, days: daysApart(days.at(-1)!.day, day) })
    }
    if (r.out_until === day) back.push(r)
  }
  done.sort((a, b) => (a.done_at ?? '').localeCompare(b.done_at ?? ''))
  // The day's own (no hour) first, then by hour, as Today lists them.
  scheduled.sort((a, b) => a.first.localeCompare(b.first) || (a.r.rank < b.r.rank ? -1 : 1))
  late.sort((a, b) => a.days - b.days)
  const shown = (rows: Line[]) => rows.slice(0, MAX_HITS).map((r) => show(t, r))
  const out: DayFound = {
    day,
    scheduled: shown(scheduled.map((x) => x.r)),
    late: late.slice(0, MAX_HITS).map((x) => ({ ...show(t, x.r), days_late: x.days })),
    coming_back: shown(back),
    done_that_day: shown(done),
  }
  const more = [scheduled.length, late.length, back.length, done.length].reduce((n, k) => n + Math.max(0, k - MAX_HITS), 0)
  if (more) out.more = more
  return out
}

// One tool call, by name. What comes back is what the model reads.
// `start` is the account's day start and `today` the day it is now, as Hours has it.
export function runTool(t: Table, name: string, input: unknown, tz: string, start = 0, today?: string): unknown {
  const i = (typeof input === 'object' && input !== null ? input : {}) as Record<string, unknown>
  const str = (k: string) => (typeof i[k] === 'string' && (i[k] as string).trim() ? (i[k] as string) : undefined)
  const state = (['open', 'done', 'any'] as const).find((s) => s === i.state)
  switch (name) {
    case 'search_lines':
      return search(t, {
        query: str('query'), state, pad: str('pad'), category: str('category'),
        include_archived: i.include_archived === false ? false : undefined,
        done_from: str('done_from'), done_to: str('done_to'),
        scheduled: (['yes', 'no', 'any'] as const).find((x) => x === i.scheduled),
      }, { tz, start })
    case 'get_line':
      return getLine(t, str('id') ?? '')
    case 'list_pads':
      return { pads: listPads(t), categories: categoryNames(t) }
    case 'list_lines':
      return listLines(t, { pad: str('pad'), state })
    case 'lines_on_day':
      return onDay(t, str('day') ?? '', tz, start, today)
    default:
      return { error: `No tool is named ${name}` }
  }
}
