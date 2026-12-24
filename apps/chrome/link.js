// What the extension hands the site's capture page (apps/web/src/capture): the same
// fragment the bookmarklet writes, so nothing of the page is in a request or a server log,
// plus `window=1`, which tells the capture page the window is the extension's own.
//
// And what makes two addresses the same page (linkKey), for the mark on the button of a
// page that is already in HissyPad.
// No chrome API here: apps/web/src/capture/share.test.ts runs it.

export const SITE = 'https://hissypad.com'
// As large as the card the capture page goes on to (CAPTURE_SIZE in share.ts).
export const WINDOW = { width: 560, height: 720 }
const NOTE_MAX = 5000

const isWeb = (url) => /^https?:\/\//i.test(url ?? '')

// { url, title, note }: a page that is no web page (chrome://, a file, the store) has
// nothing to send, and the capture page says so.
export function captureUrl(site, { url = '', title = '', note = '' } = {}) {
  const parts = ['window=1']
  if (isWeb(url)) {
    parts.push(`url=${encodeURIComponent(url)}`)
    if (title.trim()) parts.push(`title=${encodeURIComponent(title.trim())}`)
    if (note.trim()) parts.push(`note=${encodeURIComponent(note.trim().slice(0, NOTE_MAX))}`)
  }
  return `${site}/capture.html#${parts.join('&')}`
}

// What tracks a click and says nothing about the page.
const TRACKING = /^(utm_\w+|fbclid|gclid|dclid|msclkid|mc_cid|mc_eid|igshid|si)$/i

// An http(s) address's key: no trackers, no fragment, no trailing slash, no "www.", its
// query in order. null for anything else. It repeats the app's linkKey
// (apps/web/src/platform/links.ts), which makes the keys the app hands over; the test holds
// the two to each other.
export function linkKey(raw) {
  let u
  try { u = new URL(String(raw ?? '').trim()) } catch { return null }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return null
  for (const k of [...u.searchParams.keys()]) if (TRACKING.test(k)) u.searchParams.delete(k)
  u.hash = ''
  u.hostname = u.hostname.replace(/^www\./, '')
  u.searchParams.sort()
  return u.toString().replace(/\/(?=$|\?)/, '')
}

// What the app said (the detail of its hissypad:links event, a JSON string { v: 1, keys }):
// the keys, or null for anything that is no such list.
export const LINKS_MAX = 100000
export function readLinks(detail) {
  let said
  try { said = JSON.parse(detail) } catch { return null }
  if (said?.v !== 1 || !Array.isArray(said.keys) || said.keys.length > LINKS_MAX) return null
  return said.keys.every((k) => typeof k === 'string') ? said.keys : null
}
