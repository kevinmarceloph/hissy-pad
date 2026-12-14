// The capture page: sends what it was handed (share.ts) to the capture function as the
// account signed in to this browser and, the line saved, goes straight on to the app with
// that line's card open (Kevin, 2026-12-11; it said how it went and closed before). No
// React and no store: it is a window over another page, so it has to be there at once.
import { supabase } from '../platform/supabase'
import { captureBody, cardUrl, CAPTURE_SIZE, CAPTURE_WINDOW, ownWindow, readShare, type Shared } from './share'
import { leaveIfMoved } from '../platform/moved'
import { setReportsOn, startReports } from '../platform/report'
import '../styles.css'

startReports('capture')

// The theme picked in the app's menu (TopBar.tsx).
try {
  const theme = localStorage.getItem('hissypad.theme')
  if (theme === 'light' || theme === 'dark') document.documentElement.dataset.theme = theme
} catch { /* the device's own */ }

const root = document.getElementById('capture')!
// The Chrome extension's window: it takes the bookmarklet's window's name, which stays
// with the window on the way to the app.
if (ownWindow(location.hash)) window.name = CAPTURE_WINDOW
const popup = window.name === CAPTURE_WINDOW || window.opener !== null

function show(title: string, detail = '', action?: { label: string; run: () => void }) {
  root.replaceChildren()
  const h = document.createElement('h1')
  h.textContent = title
  root.append(h)
  if (detail) {
    const p = document.createElement('p')
    p.textContent = detail
    root.append(p)
  }
  if (action) {
    const b = document.createElement('button')
    b.type = 'button'
    b.textContent = action.label
    b.addEventListener('click', action.run)
    root.append(b)
    b.focus()
  }
}

const openApp = { label: 'Open HissyPad', run: () => { if (popup) window.open('/', '_blank'); else location.assign('/') } }

// The line is saved. Its card, in the app, is where it can be edited: its words, its pad,
// its hour, the lines under it. A window from a bookmarklet of before grows for it.
function edit(id: string) {
  if (popup) {
    try { window.resizeTo(CAPTURE_SIZE.width, CAPTURE_SIZE.height) } catch { /* the browser keeps its size */ }
  }
  location.replace(cardUrl(id))
}

async function send(shared: Shared) {
  if (!supabase) return show('Nothing to send to', 'This copy of HissyPad keeps its lines in the browser only.')
  show('Adding to your Inbox…')
  const { data } = await supabase.auth.getSession()
  const session = data.session
  setReportsOn(session !== null)
  if (!session) return show('Sign in first', 'Sign in to HissyPad in this browser, then send this again.', openApp)
  const retry = { label: 'Try again', run: () => void send(shared) }
  let res: Response
  try {
    res = await fetch(`${import.meta.env.VITE_SUPABASE_URL as string}/functions/v1/capture`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${session.access_token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(captureBody(shared)),
    })
  } catch {
    return show('No connection', 'The line was not added.', retry)
  }
  const answer = (await res.json().catch(() => null)) as { id?: string; text?: string; duplicate?: boolean; error?: string } | null
  if (!res.ok || !answer) return show('Not added', answer?.error ?? `The server said ${res.status}.`, retry)
  // Saved: on to its card, with no stop here. The window stays until the card is closed.
  if (answer.id) return edit(answer.id)
  show(answer.duplicate ? 'Already in your pad' : 'Added to your Inbox', answer.text ?? '', openApp)
}

// At the address of before (an installed extension, a bookmarklet on a bookmarks bar): on to
// the site as it is, with what was handed over, and nothing is sent from here.
const leaving = leaveIfMoved()
const shared = leaving ? null : readShare(location.search, location.hash)
// What was handed over does not stay in the address bar or the history.
if (!leaving) history.replaceState(null, '', location.pathname)
if (leaving) show('HissyPad has moved to hissypad.com…')
else if (shared) void send(shared)
else show('Nothing to add', 'This page takes a link or a few words from the HissyPad bookmarklet, the Chrome extension or Share.', openApp)
