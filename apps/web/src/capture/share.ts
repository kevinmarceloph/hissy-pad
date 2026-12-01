// What the capture page (capture.html) is handed, and the bookmarklet that hands it.
//
// The page is opened three ways: by the bookmarklet (a small window, the link and title in
// the fragment so they are in no request and no server log), by the installed app's share
// target on Android (the manifest's share_target, which can only send a query string), and
// by hand. Both the fragment and the query are read; the fragment wins.

export interface Shared {
  text: string  // a title, or what was typed
  url: string
  note: string  // what was selected on the page
}

const NOTE_MAX = 5000

// The name of the small window the bookmarklet opens. The app knows by it that closing a
// captured line's card is the end of the window (App.tsx).
export const CAPTURE_WINDOW = 'hissypad'

export function readShare(search: string, hash: string): Shared | null {
  const q = new URLSearchParams(search)
  const h = new URLSearchParams(hash.replace(/^#/, ''))
  const get = (k: string) => (h.get(k) ?? q.get(k) ?? '').trim()
  const title = get('title')
  const text = get('text')
  const shared = { text: title || text, url: get('url'), note: get('note').slice(0, NOTE_MAX) }
  // Android often puts the link in the text and a title beside it: send both as the words.
  if (title && text && text !== title && !shared.url) shared.text = `${title} ${text}`
  return shared.text || shared.url ? shared : null
}

// The request the capture function takes (supabase/functions/capture).
export function captureBody(s: Shared): Record<string, string> {
  const body: Record<string, string> = {}
  if (s.text) body.text = s.text
  if (s.url) body.url = s.url
  if (s.note) body.note = s.note
  return body
}

// The bookmarklet: opens the capture page of this site in a small window with the page
// that is open, its title and what is selected on it. Where a page keeps windows from
// opening, it goes to the capture page in the tab itself.
export function bookmarklet(origin: string): string {
  const page = JSON.stringify(`${origin}/capture.html#`)
  const body =
    `var e=encodeURIComponent,s=String(window.getSelection?window.getSelection():'').slice(0,${NOTE_MAX}),` +
    `u=${page}+'url='+e(location.href)+'&title='+e(document.title)+(s?'&note='+e(s):''),` +
    `w=window.open(u,'${CAPTURE_WINDOW}','width=440,height=280');if(!w)location.href=u`
  return `javascript:(function(){${body}})()`
}

// Where the capture page goes for the card of the line it just saved: the app, asked for
// that line (App.tsx reads ?card=).
export const cardUrl = (id: string) => `/?card=${encodeURIComponent(id)}`
