// The admin page's rules (admin.html): reading what admin_accounts() answers (the admin
// migration), the totals over the list and the words for each account. No DOM here, so
// accounts.test.ts can run it. What an account's row holds is what the privacy page says
// the list holds: a new field is a change to that page.
import { readSyncStatus, type SyncStatus } from '@hissypad/state'

export interface Paddle {
  status: string // Paddle's word: active, trialing, past_due, paused, canceled
  periodEnd: string | null
  cancelAt: string | null
  subscriptionId: string
  customerId: string
}
export interface Account {
  id: string
  email: string // '' for an account with none
  createdAt: string
  lastSignInAt: string | null
  provider: string // 'email', 'google', 'apple'
  sync: SyncStatus
  paddle: Paddle | null
  lines: number // rows of nodes, archived and deleted ones too: what the row cap counts
  hours: number // rows of hour_entries
  lastChange: string | null // when the server last took a change to a line
}
export interface Accounts {
  openedAt: string | null // when billing opened; null while sync is free for everyone
  trialDays: number
  now: number // the server's clock, so the page's days do not rest on this device's
  accounts: Account[]
}

const text = (v: unknown) => (typeof v === 'string' ? v : '')
const moment = (v: unknown): string | null => (typeof v === 'string' && !Number.isNaN(Date.parse(v)) ? v : null)
const count = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.floor(v) : 0)

function readPaddle(v: unknown): Paddle | null {
  if (v === null || typeof v !== 'object') return null
  const p = v as Record<string, unknown>
  if (typeof p.status !== 'string') return null
  return { status: p.status, periodEnd: moment(p.period_end), cancelAt: moment(p.cancel_at), subscriptionId: text(p.subscription_id), customerId: text(p.customer_id) }
}

function readAccount(v: unknown): Account | null {
  if (v === null || typeof v !== 'object') return null
  const a = v as Record<string, unknown>
  const createdAt = moment(a.created_at)
  const sync = readSyncStatus(a.sync)
  if (typeof a.id !== 'string' || !createdAt || !sync) return null
  return {
    id: a.id, email: text(a.email), createdAt, lastSignInAt: moment(a.last_sign_in_at), provider: text(a.provider) || 'email',
    sync, paddle: readPaddle(a.paddle), lines: count(a.lines), hours: count(a.hours), lastChange: moment(a.last_change),
  }
}

// Null when the answer is not the list (a server from before the function, an error's body).
export function readAccounts(data: unknown, clock = Date.now()): Accounts | null {
  if (data === null || typeof data !== 'object') return null
  const d = data as Record<string, unknown>
  if (!Array.isArray(d.accounts)) return null
  const now = moment(d.now)
  return {
    openedAt: moment(d.opened_at),
    trialDays: count(d.trial_days),
    now: now ? Date.parse(now) : clock,
    accounts: d.accounts.map(readAccount).filter((a): a is Account => a !== null),
  }
}

const DAY = 86_400_000

export interface Totals {
  all: number
  week: number // signed up in the last 7 days
  month: number // in the last 30
  subscribed: number // paid: Paddle's active, trialing or past_due
  late: number // of those, a payment failed and Paddle is trying again
  ending: number // of those, a cancellation was asked for
  trial: number
  lapsed: number
  recent: number // the server took a change to a line in the last 7 days
}
export function totals(list: Accounts): Totals {
  const t: Totals = { all: list.accounts.length, week: 0, month: 0, subscribed: 0, late: 0, ending: 0, trial: 0, lapsed: 0, recent: 0 }
  for (const a of list.accounts) {
    const age = list.now - Date.parse(a.createdAt)
    if (age < 7 * DAY) t.week++
    if (age < 30 * DAY) t.month++
    if (a.sync.state === 'active') {
      t.subscribed++
      if (a.sync.late) t.late++
      if (a.sync.ends) t.ending++
    } else if (a.sync.state === 'trial') t.trial++
    else if (a.sync.state === 'lapsed') t.lapsed++
    if (a.lastChange && list.now - Date.parse(a.lastChange) < 7 * DAY) t.recent++
  }
  return t
}

const n = (count: number, one: string, many = one + 's') => `${count} ${count === 1 ? one : many}`

// The line over the list.
export function totalsSaid(t: Totals): string[] {
  const said = [n(t.all, 'account'), `${t.week} new this week`, `${t.month} in 30 days`, `${t.recent} synced this week`]
  if (t.subscribed) {
    const notes = [t.late ? `${t.late} with a payment late` : '', t.ending ? `${t.ending} cancelled` : ''].filter(Boolean)
    said.push(`${t.subscribed} subscribed${notes.length ? ` (${notes.join(', ')})` : ''}`)
  } else said.push('0 subscribed')
  if (t.trial) said.push(`${t.trial} on trial`)
  if (t.lapsed) said.push(`${t.lapsed} lapsed`)
  return said
}

export function billingSaid(list: Accounts): string {
  if (!list.openedAt || Date.parse(list.openedAt) > list.now) return 'Billing has not opened: sync is free for every account.'
  return `Billing opened on ${day(list.openedAt, list.now)}. The trial is ${n(list.trialDays, 'day')}.`
}

// A day in words, the year only when it is not the one it is now.
export function day(iso: string, now = Date.now()): string {
  const d = new Date(iso)
  const year = d.getFullYear() === new Date(now).getFullYear() ? {} : { year: 'numeric' as const }
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', ...year })
}

// How long ago, for "last sign-in" and "last change".
export function ago(iso: string | null, now: number): string {
  if (!iso) return 'never'
  const days = Math.floor((now - Date.parse(iso)) / DAY)
  if (days <= 0) return 'today'
  if (days === 1) return 'yesterday'
  if (days < 60) return `${days} days ago`
  return day(iso, now)
}

// An account's sync in words. The state is the first word, so nothing rests on a color.
export function syncSaid(a: Account, now: number): string {
  const s = a.sync
  if (s.state === 'free') return a.paddle ? `Free (Paddle: ${a.paddle.status})` : 'Free'
  if (s.state === 'trial') return s.until ? `Trial until ${day(s.until, now)}` : 'Trial'
  if (s.state === 'lapsed') {
    if (a.paddle) return `Lapsed (Paddle: ${a.paddle.status})`
    return s.until ? `Lapsed since ${day(s.until, now)}` : 'Lapsed'
  }
  if (s.late) return 'Subscribed, payment late'
  if (s.ends) return `Subscribed, ends ${day(s.ends, now)}`
  return s.until ? `Subscribed, renews ${day(s.until, now)}` : 'Subscribed'
}

export const providerSaid = (provider: string) => (provider === 'google' ? 'Google' : provider === 'apple' ? 'Apple' : provider === 'email' ? 'Email link' : provider)

// The accounts whose email or id has the words typed in the filter.
export function matching(accounts: readonly Account[], typed: string): Account[] {
  const q = typed.trim().toLowerCase()
  return q ? accounts.filter((a) => a.email.toLowerCase().includes(q) || a.id.toLowerCase().startsWith(q)) : [...accounts]
}
