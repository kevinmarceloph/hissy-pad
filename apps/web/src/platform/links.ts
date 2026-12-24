// The links the pads hold, for whatever asks "is this page already here" (the Chrome
// extension's mark on its button, apps/chrome). A link is known by its key, which is what
// makes two captures the same link in the capture function (cleanUrl and urlKey in
// supabase/functions/capture/shape.ts, repeated here since that file imports nothing; the
// extension's link.js repeats it too, and apps/web/src/capture/share.test.ts holds the
// three to each other). It is here and not in core since it needs the browser's URL, and
// only a browser has the extension.
import { URL_RE, type Rows } from '@hissypad/core'

// What tracks a click and says nothing about the page.
const TRACKING = /^(utm_\w+|fbclid|gclid|dclid|msclkid|mc_cid|mc_eid|igshid|si)$/i

// An http(s) link's key: no trackers, no fragment, no trailing slash, no "www.", its query
// in order. null for anything that is no such link.
export function linkKey(raw: string): string | null {
  let u: URL
  try { u = new URL(raw.trim()) } catch { return null }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return null
  for (const k of [...u.searchParams.keys()]) if (TRACKING.test(k)) u.searchParams.delete(k)
  u.hash = ''
  u.hostname = u.hostname.replace(/^www\./, '')
  u.searchParams.sort()
  return u.toString().replace(/\/(?=$|\?)/, '')
}

// The key of every link in a line that is in the pads or in the Archive (archived is All
// Mail; a deleted line is gone), each once, in order, so two lists of the same links are
// the same list.
export function savedLinks(rows: Rows): string[] {
  const keys = new Set<string>()
  for (const id in rows) {
    const r = rows[id]!
    if (r.trashed || !r.text.includes('http')) continue
    for (const m of r.text.matchAll(URL_RE)) {
      const key = linkKey(m[0])
      if (key !== null) keys.add(key)
    }
  }
  return [...keys].sort()
}
