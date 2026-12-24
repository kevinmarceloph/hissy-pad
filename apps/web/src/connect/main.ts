// The connect page (connect.html): another site sends a person here for a connection to
// their HissyPad. They pick the pads, and go back to the site with a connect token
// (create_connect_token, the one Settings > Connect an AI makes). The rules are in ask.ts.
// No React and no store: it reads the names of the pads and nothing else.
import { compareRank, isLegacyName } from '@hissypad/core'
import { supabase } from '../platform/supabase'
import { leaveIfMoved } from '../platform/moved'
import { setReportsOn, startReports } from '../platform/report'
import { apiUrl, connect, INBOX_ID } from '../app/connections'
import { deniedUrl, grantedUrl, readAsk, type Ask } from './ask'
import '../styles.css'

startReports('connect')

try {
  const theme = localStorage.getItem('hissypad.theme')
  if (theme === 'light' || theme === 'dark') document.documentElement.dataset.theme = theme
} catch { /* the device's own */ }

const root = document.getElementById('connect')!
const el = <K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]> = {}, ...kids: (Node | string)[]): HTMLElementTagNameMap[K] => {
  const e = Object.assign(document.createElement(tag), props)
  e.append(...kids)
  return e
}
const strong = (s: string) => el('strong', { textContent: s })
const show = (...kids: Node[]) => root.replaceChildren(...kids)
const note = (title: string, detail: string, ...more: Node[]) => show(el('h1', { textContent: title }), el('p', { textContent: detail }), ...more)

interface Pad { id: string; name: string }

// The pads by name, as the app lists them. Null when they could not be read.
async function readPads(user: string): Promise<Pad[] | null> {
  const { data, error } = await supabase!.from('nodes').select('id, text, rank')
    .eq('user_id', user).eq('pad', true).is('parent_id', null).is('deleted_at', null)
  if (error || !data) return null
  const pads = (data as { id: string; text: string; rank: string }[]).filter((r) => r.text.trim() !== '' && !isLegacyName(r.text))
  pads.sort((a, b) => compareRank(a.rank, b.rank))
  return [{ id: INBOX_ID, name: 'Inbox' }, ...pads.map((r) => ({ id: r.id, name: r.text }))]
}

const cancel = (ask: Ask) => el('button', { type: 'button', className: 'cancel link', textContent: 'Cancel', onclick: () => location.replace(deniedUrl(ask)) })

function form(ask: Ask, pads: Pad[], email: string) {
  const said = el('p')
  said.setAttribute('role', 'status')
  const go = el('button', { type: 'submit', className: 'primary', textContent: 'Connect', disabled: true })
  const boxes = pads.map((p) => el('input', { type: 'checkbox', value: p.id }))
  const every = el('input', { type: 'checkbox' })
  const picked = () => boxes.filter((b) => b.checked).map((b) => b.value)
  const ready = () => {
    for (const b of boxes) b.disabled = every.checked
    go.disabled = !every.checked && picked().length === 0
  }
  const f = el('form', { onchange: ready },
    el('h1', {}, `Connect ${ask.site}`),
    el('p', {}, strong(ask.site), ' asks to use your HissyPad', ...(email ? [' (', email, ')'] : []), '. It can read, cross out, cancel, reopen, mark as doing and archive the lines of the pads you pick, move a line from one of them to another or under another line, change a line\'s words, and add a line to them or to your Inbox. It cannot delete a line.'),
    el('fieldset', {},
      el('legend', { textContent: 'The pads it can use' }),
      el('div', { className: 'pads' }, ...pads.map((p, i) => el('label', { className: 'pick' }, boxes[i]!, p.name))),
      el('label', { className: 'pick' }, every, 'Every pad, and the ones I make later')),
    el('p', {}, 'Only connect a site you trust. Settings > Connect an AI ends the connection.'),
    said, go, cancel(ask))
  f.addEventListener('submit', async (e) => {
    e.preventDefault()
    if (go.disabled) return
    go.disabled = true
    const token = await connect(supabase!, ask.site, every.checked ? null : picked())
    if (token) return location.replace(grantedUrl(ask, token, apiUrl(import.meta.env.VITE_SUPABASE_URL as string)))
    said.textContent = 'Could not connect. Are you online? An account can have 20 connections at most: end one in Settings > Connect an AI.'
    ready()
  })
  show(f)
}

let drawn = false
async function start(ask: Ask) {
  if (drawn) return
  const session = (await supabase!.auth.getSession()).data.session
  setReportsOn(session !== null)
  if (drawn) return
  if (!session) {
    // The app does the signing in, in a tab of its own; coming back here looks again.
    return note('Sign in first', `${ask.site} asks to use your HissyPad. Sign in, then come back to this page.`,
      el('button', { type: 'button', className: 'primary', textContent: 'Open HissyPad to sign in', onclick: () => void window.open('/settings', '_blank', 'noopener') }), cancel(ask))
  }
  const pads = await readPads(session.user.id)
  if (drawn) return
  if (!pads) return note('No connection', 'Your pads could not be read.', el('button', { type: 'button', className: 'primary', textContent: 'Try again', onclick: () => void start(ask) }), cancel(ask))
  drawn = true
  form(ask, pads, session.user.email ?? '')
}

const ask = readAsk(location.search)
if (leaveIfMoved()) note('HissyPad has moved', 'Going to hissypad.com…')
// In another site's frame a press could be one the person did not mean.
else if (window.top !== window.self) note('Open this page by itself', 'It does not work inside another site.')
else if (!supabase) note('Nothing to connect to', 'This copy of HissyPad keeps its lines in the browser only.')
else if (!ask) note('Nothing to connect', 'A site that uses HissyPad sends you here with its address. This link has none, or one that is not https.')
else {
  void start(ask)
  addEventListener('focus', () => void start(ask))
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') void start(ask) })
}
