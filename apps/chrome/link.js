// What the extension hands the site's capture page (apps/web/src/capture): the same
// fragment the bookmarklet writes, so nothing of the page is in a request or a server log,
// plus `window=1`, which tells the capture page the window is the extension's own.
// No chrome API here: apps/web/src/capture/share.test.ts runs it.

export const SITE = 'https://hissypad.marcelo.ph'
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
