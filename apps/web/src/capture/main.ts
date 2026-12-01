// The capture page: sends what it was handed (share.ts) to the capture function as the
// account signed in to this browser, says how it went, and gets out of the way. No React
// and no store: it is a small window over another page, so it has to be there at once.
import { supabase } from '../platform/supabase'
import { captureBody, cardUrl, CAPTURE_WINDOW, readShare, type Shared } from './share'
import '../styles.css'

// The theme picked in the app's menu (TopBar.tsx).
try {
  const theme = localStorage.getItem('hissypad.theme')
  if (theme === 'light' || theme === 'dark') document.documentElement.dataset.theme = theme
} catch { /* the device's own */ }

const root = document.getElementById('capture')!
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
// its hour, the lines under it. The small window grows for it.
function edit(id: string) {
  if (popup) {
    try { window.resizeTo(560, 720) } catch { /* the browser keeps its size */ }
  }
  location.replace(cardUrl(id))
}

// Out of the way. A window the bookmarklet opened closes after a moment, unless Edit is
// pressed first. Anything else (Share on Android, the page opened in a tab) is on its way
// to the app anyway, so it goes there with the line's card open.
function leave(id: string | undefined): number {
  if (!popup) return window.setTimeout(() => (id ? edit(id) : location.replace('/')), 1000)
  return window.setTimeout(() => window.close(), 2600)
}

async function send(shared: Shared) {
  if (!supabase) return show('Nothing to send to', 'This copy of HissyPad keeps its lines in the browser only.')
  show('Adding to your Inbox…')
  const { data } = await supabase.auth.getSession()
  const session = data.session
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
  const id = answer.id
  const timer = leave(id)
  const editIt = popup && id ? { label: 'Edit', run: () => { window.clearTimeout(timer); edit(id) } } : undefined
  show(answer.duplicate ? 'Already in your pad' : 'Added to your Inbox', answer.text ?? '', editIt)
}

const shared = readShare(location.search, location.hash)
// What was handed over does not stay in the address bar or the history.
history.replaceState(null, '', location.pathname)
if (shared) void send(shared)
else show('Nothing to add', 'This page takes a link or a few words from the HissyPad bookmarklet or from Share.', openApp)
