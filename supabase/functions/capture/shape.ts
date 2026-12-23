// The rules of a capture, with nothing of Deno's in them so Vitest can run them
// (apps/web/src/capture.test.ts). index.ts does the asking and the writing.
//
// A captured line is an ordinary line: its text, then its link. The pad already draws a
// bare URL as a link (URL_RE in packages/core/src/inline.ts), so a capture needs no column
// of its own and every client that exists can show it.

export const MAX_TEXT = 2000
export const MAX_NOTE = 5000
export const MAX_URL = 2000
const MAX_TITLE = 300

// The same pattern the pad finds links with (packages/core/src/inline.ts), not global.
const URL_IN_TEXT = /https?:\/\/[^\s<>"')\]]*[^\s<>"')\]*_~=`]/

export interface CaptureInput {
  text: string        // a thought, or the page's title; may be empty when there is a url
  url: string | null  // cleaned (cleanUrl); null for a thought with no link in it
  note: string        // what was selected on the page: a line under the captured one
  bare: boolean       // a link came with no words: its title is worth fetching
}

const squash = (s: string) => s.replace(/[ \t ]+/g, ' ').replace(/\s*\n\s*/g, '\n').trim()
const str = (v: unknown) => (typeof v === 'string' ? v : '')

// What tracks a click and says nothing about the page.
const TRACKING = /^(utm_\w+|fbclid|gclid|dclid|msclkid|mc_cid|mc_eid|igshid|si)$/i

// An http(s) link with the trackers taken off, or null for anything else.
export function cleanUrl(raw: string): string | null {
  const s = raw.trim()
  if (!s || s.length > MAX_URL) return null
  let u: URL
  try { u = new URL(s) } catch { return null }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return null
  for (const k of [...u.searchParams.keys()]) if (TRACKING.test(k)) u.searchParams.delete(k)
  return u.toString()
}

// What makes two captures the same link: no fragment, no trailing slash, no "www.".
export function urlKey(url: string): string {
  const u = new URL(url)
  u.hash = ''
  u.hostname = u.hostname.replace(/^www\./, '')
  u.searchParams.sort()
  return u.toString().replace(/\/(?=$|\?)/, '')
}

// Read a request's body. An error is a sentence for the caller.
export function readInput(body: unknown): CaptureInput | { error: string } {
  if (typeof body !== 'object' || body === null) return { error: 'Send a JSON object with text or url' }
  const b = body as Record<string, unknown>
  let text = squash(str(b.text) || str(b.title))
  const note = str(b.note).trim().slice(0, MAX_NOTE)
  let url: string | null = null
  if (str(b.url).trim()) {
    url = cleanUrl(str(b.url))
    if (!url) return { error: 'url has to be an http or https link' }
  } else {
    // A share sheet often sends the link inside the text, or as all of it.
    const found = text.match(URL_IN_TEXT)?.[0]
    if (found !== undefined && found === text) {
      url = cleanUrl(found)
      text = ''
    } else if (found !== undefined) {
      return text.length > MAX_TEXT ? { error: 'text is too long' } : { text, url: cleanUrl(found), note, bare: false }
    }
  }
  if (!text && !url) return { error: 'Nothing to capture: send text or url' }
  if (text.length > MAX_TEXT) return { error: 'text is too long' }
  return { text, url, note, bare: url !== null && !text }
}

// ---- Where the line goes and when (2026-12-23) ---------------------------------------
// A capture can name a pad and a time. Left out, the line is the Inbox's and has no time,
// as before. A day here is the person's day, the one Hours draws: it starts at the
// account's day start, so with days that start at 6, 1am belongs to the day before.

export interface Place {
  pad: string                  // a pad's id or its name; '' or "Inbox" is the Inbox
  day: string                  // 'today', 'tomorrow' or YYYY-MM-DD; '' for none
  hour: number | 'now' | null  // an hour of the clock, 0-23, or the hour it is now
  hours: number                // how many hours from there, 1-24
  night: boolean               // the day's night (Tonight), no hour
  later: string                // a reminder's day, as `day` is written: the line waits in Later
  doing: boolean               // the line is being done
}

const DAY_WORD = /^(today|tomorrow|\d{4}-\d{2}-\d{2})$/
const realDay = (d: string) => !/^\d{4}/.test(d) || (!Number.isNaN(Date.parse(d + 'T00:00:00Z')) && new Date(d + 'T00:00:00Z').toISOString().slice(0, 10) === d)

// Read where and when out of a request's body. An error is a sentence for the caller.
export function readPlace(body: unknown): Place | { error: string } {
  const b = (typeof body === 'object' && body !== null ? body : {}) as Record<string, unknown>
  const day = str(b.day).trim().toLowerCase()
  const later = str(b.later).trim().toLowerCase()
  if (day && (!DAY_WORD.test(day) || !realDay(day))) return { error: 'day has to be today, tomorrow or YYYY-MM-DD' }
  if (later && (!DAY_WORD.test(later) || !realDay(later))) return { error: 'later has to be today, tomorrow or YYYY-MM-DD' }
  let hour: Place['hour'] = null
  const h = typeof b.hour === 'string' ? b.hour.trim().toLowerCase() : b.hour
  if (h === 'now') hour = 'now'
  else if (h !== undefined && h !== null && h !== '') {
    const n = typeof h === 'number' ? h : typeof h === 'string' && /^\d{1,2}$/.test(h) ? Number(h) : NaN
    if (!Number.isInteger(n) || n < 0 || n > 23) return { error: 'hour has to be 0 to 23, or "now"' }
    hour = n
  }
  let hours = 1
  if (b.hours !== undefined && b.hours !== null) {
    if (typeof b.hours !== 'number' || !Number.isInteger(b.hours) || b.hours < 1 || b.hours > 24) return { error: 'hours has to be 1 to 24' }
    hours = b.hours
  }
  const night = b.night === true
  if (night && hour !== null) return { error: 'Give an hour or the night, not both' }
  if (hours > 1 && hour === null) return { error: 'hours needs an hour to start from' }
  // A line is scheduled or in Later, never both (core's boomerang.ts).
  if (later && (day || hour !== null || night)) return { error: 'Give a day or an hour, or a reminder (later), not both' }
  return { pad: str(b.pad).trim(), day, hour, hours, night, later, doing: b.doing === true }
}

// What time it is for the account: its day as Hours has it, and the calendar's day and
// hour in its time zone.
export interface Clock { today: string; day: string; hour: number; start: number }
export function clockIn(now: Date, tz: string, start = 0): Clock {
  const f = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23' })
  const at = (d: Date) => Object.fromEntries(f.formatToParts(d).map((p) => [p.type, p.value])) as Record<string, string>
  const here = at(now)
  const then = at(new Date(now.getTime() - start * 3_600_000))
  return { today: `${then.year}-${then.month}-${then.day}`, day: `${here.year}-${here.month}-${here.day}`, hour: Number(here.hour), start }
}

function plusDays(day: string, n: number): string {
  const [y = 1970, m = 1, d = 1] = day.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10)
}
const hourKey = (day: string, hour: number) => `${day}T${String(hour).padStart(2, '0')}`

// The columns a place's time comes to. The slot is as core's slot.ts writes it: the day
// alone, 'YYYY-MM-DDN' for its night, or the calendar's day and hour ('+N' for a run), an
// hour before the day start being the next calendar day's. A line put in a time that is
// over is done as it is made (the past is for what was done, Kevin, 2026-12-15), and a
// done line is not being done.
export interface When { slot: string | null; later: string | null; doing: boolean; done: boolean }
export function when(p: Place, c: Clock): When | { error: string } {
  const on = (d: string) => (d === 'today' ? c.today : d === 'tomorrow' ? plusDays(c.today, 1) : d)
  if (p.later) {
    const due = on(p.later)
    if (due < c.today) return { error: 'A reminder cannot be for a day that has passed' }
    return { slot: null, later: due, doing: p.doing, done: false }
  }
  const now = hourKey(c.day, c.hour)
  let slot: string | null = null
  let done = false
  if (p.hour !== null) {
    let day: string
    let hour: number
    if (p.hour === 'now' && (!p.day || on(p.day) === c.today)) [day, hour] = [c.day, c.hour]
    else {
      hour = p.hour === 'now' ? c.hour : p.hour
      const d = on(p.day || 'today')
      day = hour < c.start ? plusDays(d, 1) : d
    }
    slot = hourKey(day, hour) + (p.hours > 1 ? `+${p.hours}` : '')
    const last = hour + p.hours - 1
    done = hourKey(plusDays(day, Math.floor(last / 24)), last % 24) < now
  } else if (p.night || p.day) {
    const d = on(p.day || 'today')
    slot = p.night ? `${d}N` : d
    done = d < c.today
  }
  return { slot, later: null, doing: p.doing && !done, done }
}

// The pad a capture names, among the live rows at the root level: by id, else by name,
// the first in the pads' order. null is the Inbox. The pad rows of before (Today, Later)
// are no place for a line.
export interface PadRow extends RootRow { pad: boolean; text: string }
export function findPad(roots: readonly PadRow[], pad: string): PadRow | null | { error: string } {
  const name = pad.trim().toLowerCase()
  if (!name || name === 'inbox') return null
  const pads = roots.filter((r) => r.pad && !['today', 'later'].includes(r.text.trim().toLowerCase()))
    .sort((a, b) => (a.rank < b.rank ? -1 : a.rank > b.rank ? 1 : 0))
  return pads.find((r) => r.id === pad.trim()) ?? pads.find((r) => r.text.trim().toLowerCase() === name) ?? { error: `No pad is named "${pad.trim().slice(0, 80)}"` }
}

// The line as it is stored: the words, then the link. When the link is already in the words
// (found there by readInput) they are left as typed.
export function lineText(text: string, url: string | null): string {
  if (!url) return text
  const title = text.replace(/\n/g, ' ').slice(0, MAX_TITLE).trim()
  if (!title || title === url) return url
  if (text.includes(url) || text.match(URL_IN_TEXT)) return text
  return `${title} ${url}`
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' }
function decode(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (m, e: string) => {
    if (e[0] !== '#') return ENTITIES[e.toLowerCase()] ?? m
    const n = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)
    return Number.isFinite(n) && n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : m
  })
}

// A page's title out of the start of its HTML: og:title, else <title>. '' when it has none.
export function titleFrom(html: string): string {
  const meta = html.match(/<meta\b[^>]*\bproperty=["']og:title["'][^>]*>/i)?.[0]
  const og = meta?.match(/\bcontent=("([^"]*)"|'([^']*)')/i)
  const raw = og ? (og[2] ?? og[3] ?? '') : (html.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? '')
  return decode(raw).replace(/\s+/g, ' ').trim().slice(0, MAX_TITLE).trim()
}

// Whether a link is one to go and read a title from: a named public host, nothing local.
export function fetchable(url: string): boolean {
  let u: URL
  try { u = new URL(url) } catch { return false }
  const h = u.hostname.toLowerCase()
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return false
  if (u.username || u.password) return false
  if (/^[\d.]+$/.test(h) || h.includes(':') || h.startsWith('[')) return false // an address, not a name
  if (!h.includes('.') || /(^|\.)(localhost|local|internal|lan|home|test)$/.test(h)) return false
  return true
}

export interface RootRow { id: string; rank: string; pinned: boolean }
type Between = (a: string | null, b: string | null) => string

// The rank of a new line at the top of the Inbox: under its pins, over everything else,
// which is where the pad's own "new line at the top" goes (insertAtTop in core's ops.ts).
// `roots` are the live rows at the root level, pad rows included, in any order; `between`
// is core's (packages/core/src/rank.ts), handed in so this file imports nothing.
export function topRank(roots: readonly RootRow[], between: Between): string {
  const sibs = [...roots].sort((a, b) => (a.rank < b.rank ? -1 : a.rank > b.rank ? 1 : a.id < b.id ? -1 : 1))
  let last = -1
  sibs.forEach((s, i) => { if (s.pinned) last = i })
  const above = last >= 0 ? sibs[last]!.rank : null
  const below = sibs[last + 1]?.rank ?? null
  try {
    return between(above, below)
  } catch {
    // Two rows on one rank, or a rank that cannot be read: the very top, which the pad's
    // own settling puts right under the pins.
    try { return between(null, sibs[0]?.rank ?? null) } catch { return between(null, null) }
  }
}

// The rank of a line added under the last of `ranks` (a note under a link captured before).
export function endRank(ranks: readonly string[], between: Between): string {
  const max = ranks.reduce<string | null>((m, r) => (m === null || r > m ? r : m), null)
  try { return between(max, null) } catch { return between(null, null) }
}

// A reminder's place in Later's order: core's laterRankFor (boomerang.ts), which this
// repeats. The ranks run against the days: at the top of Now for a day that has come,
// else after every rank of that day and the days after it, before the days before it.
// `rows` are the account's live lines with a reminder and a rank, the templates left out.
export function laterRank(rows: readonly { later_until: string; later_rank: string }[], due: string, today: string, between: Between): string {
  const now = due <= today
  let lo: string | null = null
  let hi: string | null = null
  for (const r of rows) {
    if (r.later_until === '9999-12-31') continue
    const before = now ? r.later_until > today : r.later_until >= due
    if (before) {
      if (lo === null || r.later_rank > lo) lo = r.later_rank
    } else if (hi === null || r.later_rank < hi) hi = r.later_rank
  }
  if (lo !== null && hi !== null && lo >= hi) hi = null
  try { return between(lo, hi) } catch { return between(null, null) }
}

// The id of a link's line: the same for the same account and link, so a link caught twice
// is found again without a search. Shaped like a uuid, which is what the column is.
export async function linkId(userId: string, url: string): Promise<string> {
  const bytes = new TextEncoder().encode(`${userId}|${urlKey(url)}`)
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))
  const hex = [...hash.slice(0, 16)].map((b) => b.toString(16).padStart(2, '0')).join('')
  const variant = ((parseInt(hex[16]!, 16) & 0x3) | 0x8).toString(16)
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-5${hex.slice(13, 16)}-${variant}${hex.slice(17, 20)}-${hex.slice(20, 32)}`
}

// A capture token as it is kept: its SHA-256 in hex, the same as
// encode(sha256(convert_to(token, 'utf8')), 'hex') in the migration.
export async function tokenHash(token: string): Promise<string> {
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token)))
  return [...hash].map((b) => b.toString(16).padStart(2, '0')).join('')
}
