// What the capture page (capture.html) is handed, and the bookmarklet that hands it.
//
// The page is opened four ways: by the bookmarklet (a window of its own, the link and title
// in the fragment so they are in no request and no server log), by the Chrome extension
// (apps/chrome: the same fragment, in a frame in the popup under its button, or in a window
// the extension opens), by the installed app's
// share target on Android (the manifest's share_target, which can only send a query
// string), and by hand. Both the fragment and the query are read; the fragment wins.

export interface Shared {
  text: string  // a title, or what was typed
  url: string
  note: string  // what was selected on the page
}

const NOTE_MAX = 5000

// The name of the window the bookmarklet opens. The app knows by it that closing a
// captured line's card is the end of the window (App.tsx).
export const CAPTURE_WINDOW = 'hissypad'
// The window is as large as the card it goes on to (Kevin, 2026-12-11: no stop on the way).
export const CAPTURE_SIZE = { width: 560, height: 720 }

// The Chrome extension's popup frame, or a window it opened, has neither that name nor an
// opener, so the extension says so in the fragment (`window=1`) and the page takes the name itself.
export function ownWindow(hash: string): boolean {
  return new URLSearchParams(hash.replace(/^#/, '')).get('window') === '1'
}

// The app says with this event that the card in a capture window was closed: the extension's
// popup frame and a window it opened may not close themselves, so the extension listens for
// it (apps/chrome/done.js).
export const CAPTURE_DONE = 'hissypad:capture-done'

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

// The bookmarklet: opens the capture page of this site in a window of its own with the page
// that is open, its title and what is selected on it. Where a page keeps windows from
// opening, it goes to the capture page in the tab itself.
export function bookmarklet(origin: string): string {
  const page = JSON.stringify(`${origin}/capture.html#`)
  const body =
    `var e=encodeURIComponent,s=String(window.getSelection?window.getSelection():'').slice(0,${NOTE_MAX}),` +
    `u=${page}+'url='+e(location.href)+'&title='+e(document.title)+(s?'&note='+e(s):''),` +
    `w=window.open(u,'${CAPTURE_WINDOW}','width=${CAPTURE_SIZE.width},height=${CAPTURE_SIZE.height}');if(!w)location.href=u`
  return `javascript:(function(){${body}})()`
}

// The capture page starts the app in its own page while the line is being saved (Kevin,
// 2026-12-27: one page instead of two, so the app is up by the time the server answers),
// and says here what the app is to wait for: the saved line's id and its rows as the server
// stored them (state's takeCaptured), once there are any. A capture that fails never
// settles it: the capture page says why, over the app. App.tsx asks when it starts.
export interface Saved { id: string; rows: unknown }
let coming: Promise<Saved> | null = null
export const expectCard = (saved: Promise<Saved>) => { coming = saved }
export const expectedCard = (): Promise<Saved> | null => coming

// Where the capture page goes for the card of the line it just saved when it could not
// start the app in its own page: the app, asked for that line (App.tsx reads ?card=).
export const cardUrl = (id: string) => `/?card=${encodeURIComponent(id)}`
