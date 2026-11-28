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
