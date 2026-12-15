// The admin page (admin.html): the list of accounts for whoever runs HissyPad, read as the
// account signed in to this browser through admin_accounts(), which answers only an
// account in the server's `admins` table. A page of its own, no React and no store: the
// app carries none of it, and nothing in the app links here. What it shows is in
// accounts.ts and on the privacy page; it never shows what is in an account.
import { supabase } from '../platform/supabase'
import { ago, billingSaid, day, matching, providerSaid, readAccounts, syncSaid, totals, totalsSaid, type Account, type Accounts } from './accounts'
import '../styles.css'

try {
  const theme = localStorage.getItem('hissypad.theme')
  if (theme === 'light' || theme === 'dark') document.documentElement.dataset.theme = theme
} catch { /* the device's own */ }

const root = document.getElementById('admin')!

function el<K extends keyof HTMLElementTagNameMap>(tag: K, text = '', className = ''): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag)
  if (text) e.textContent = text
  if (className) e.className = className
  return e
}

function say(title: string, detail: string, link?: { label: string; href: string }) {
  const box = el('div', '', 'admin-note')
  box.append(el('h1', title), el('p', detail))
  if (link) {
    const a = el('a', link.label)
    a.href = link.href
    box.append(a)
  }
  root.replaceChildren(box)
}

const COLUMNS = ['Email', 'Signed up', 'Last sign-in', 'Signs in with', 'Sync', 'Lines', 'Last change'] as const

function row(a: Account, now: number): HTMLTableRowElement[] {
  const tr = el('tr', '', 'admin-row')
  const cells = [
    a.email || '(no email)',
    day(a.createdAt, now),
    ago(a.lastSignInAt, now),
    providerSaid(a.provider),
    syncSaid(a, now),
    a.lines.toLocaleString('en-US'),
    ago(a.lastChange, now),
  ]
  cells.forEach((text, i) => {
    const td = el('td', '', i === 5 ? 'is-number' : '')
    td.dataset.label = COLUMNS[i]
    if (i === 0) {
      // The email is the button that opens the account's details under its row.
      const b = el('button', text)
      b.type = 'button'
      b.setAttribute('aria-expanded', 'false')
      b.addEventListener('click', () => {
        const open = more.hidden
        more.hidden = !open
        b.setAttribute('aria-expanded', String(open))
      })
      td.append(b)
    } else td.textContent = text
    if (i === 4) td.classList.add(`is-${a.sync.state}`)
    tr.append(td)
  })
  const more = el('tr', '', 'admin-more')
  more.hidden = true
  const td = el('td')
  td.colSpan = COLUMNS.length
  const dl = el('dl')
  const fact = (name: string, value: string) => dl.append(el('dt', name), el('dd', value))
  fact('Account id', a.id)
  fact('Signed up', new Date(a.createdAt).toLocaleString('en-US'))
  if (a.lastSignInAt) fact('Last sign-in', new Date(a.lastSignInAt).toLocaleString('en-US'))
  fact('Rows', `${a.lines.toLocaleString('en-US')} lines, ${a.hours.toLocaleString('en-US')} hours`)
  if (a.paddle) {
    fact('Paddle says', a.paddle.status)
    if (a.paddle.periodEnd) fact('Paid until', new Date(a.paddle.periodEnd).toLocaleString('en-US'))
    if (a.paddle.cancelAt) fact('Cancels on', new Date(a.paddle.cancelAt).toLocaleString('en-US'))
    fact('Subscription', a.paddle.subscriptionId)
    fact('Customer', a.paddle.customerId)
  } else fact('Paddle', 'never subscribed')
  td.append(dl)
  more.append(td)
  return [tr, more]
}

function draw(list: Accounts) {
  const head = el('header', '', 'admin-head')
  head.append(el('h1', 'Accounts'))
  const sums = el('p', '', 'admin-totals')
  for (const said of totalsSaid(totals(list))) sums.append(el('span', said))
  head.append(sums, el('p', billingSaid(list), 'admin-billing'))

  const tools = el('div', '', 'admin-tools')
  const filter = el('input')
  filter.type = 'search'
  filter.placeholder = 'Find by email'
  filter.setAttribute('aria-label', 'Find an account by email')
  const shown = el('span', '', 'admin-shown')
  const again = el('button', 'Refresh')
  again.type = 'button'
  again.addEventListener('click', () => void load())
  tools.append(filter, shown, again)

  const table = el('table', '', 'admin-list')
  const thead = el('thead')
  const tr = el('tr')
  COLUMNS.forEach((name, i) => {
    const th = el('th', name, i === 5 ? 'is-number' : '')
    th.scope = 'col'
    tr.append(th)
  })
  thead.append(tr)
  const tbody = el('tbody')
  table.append(thead, tbody)

  const fill = () => {
    const hits = matching(list.accounts, filter.value)
    tbody.replaceChildren(...hits.flatMap((a) => row(a, list.now)))
    shown.textContent = hits.length === list.accounts.length ? '' : `${hits.length} of ${list.accounts.length}`
  }
  filter.addEventListener('input', fill)
  fill()

  const foot = el('p', 'Accounts only, never what is in one: no lines, no pads, no hours. A device with no account is not here, since the server never hears of one. ', 'admin-foot')
  const privacy = el('a', 'Privacy')
  privacy.href = '/privacy.html'
  foot.append(privacy)
  root.replaceChildren(head, tools, table, foot)
}

async function load() {
  if (!supabase) return say('No server', 'This copy of HissyPad keeps its lines in the browser only.')
  const { data: auth } = await supabase.auth.getSession()
  if (!auth.session) return say('Sign in first', 'This page reads as the account signed in to HissyPad in this browser.', { label: 'Open HissyPad', href: '/#settings' })
  if (!root.hasChildNodes()) say('Accounts', 'Reading…')
  const { data, error } = await supabase.rpc('admin_accounts')
  if (error) {
    // 42501: the server's word for "not yours to read".
    if (error.code === '42501') return say('Not for this account', 'This page is for whoever runs HissyPad.', { label: 'Open HissyPad', href: '/#pad' })
    return say('Could not read the accounts', error.message || 'Are you online?')
  }
  const list = readAccounts(data)
  if (!list) return say('Could not read the accounts', 'The server answered with something else.')
  draw(list)
}

void load()
