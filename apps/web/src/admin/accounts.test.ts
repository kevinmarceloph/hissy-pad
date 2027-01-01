import { describe, expect, it } from 'vitest'
import { ago, billingSaid, matching, providerSaid, readAccounts, syncSaid, totals, totalsSaid } from './accounts'

const NOW = '2026-12-15T04:00:00Z'
const at = (days: number) => new Date(Date.parse(NOW) - days * 86_400_000).toISOString()

// What admin_accounts() answers with (the admin migration).
const answer = (opened: string | null = null) => ({
  opened_at: opened,
  trial_days: 30,
  now: NOW,
  accounts: [
    { id: 'a1', email: 'new@example.test', created_at: at(2), last_sign_in_at: at(0), provider: 'email', sync: { state: 'trial', until: at(-28) }, paddle: null, lines: 12, hours: 3, last_change: at(1) },
    { id: 'b2', email: 'Paid@example.test', created_at: at(20), last_sign_in_at: at(3), provider: 'google', sync: { state: 'active', until: at(-10), ends: null, late: false }, paddle: { status: 'active', period_end: at(-10), cancel_at: null, subscription_id: 'sub_1', customer_id: 'ctm_1' }, lines: 4200, hours: 90, last_change: at(0) },
    { id: 'c3', email: 'late@example.test', created_at: at(50), last_sign_in_at: at(9), provider: 'email', sync: { state: 'active', until: at(1), ends: null, late: true }, paddle: { status: 'past_due', period_end: at(1), cancel_at: null, subscription_id: 'sub_2', customer_id: 'ctm_2' }, lines: 1, hours: 0, last_change: at(9) },
    { id: 'd4', email: 'gone@example.test', created_at: at(400), last_sign_in_at: null, provider: 'email', sync: { state: 'lapsed', until: at(100) }, paddle: { status: 'canceled', period_end: null, cancel_at: null, subscription_id: 'sub_3', customer_id: 'ctm_3' }, lines: 0, hours: 0, last_change: null },
    { email: 'no id, so not an account' },
  ],
})

describe('the admin page reads the list of accounts', () => {
  it('reads every account and leaves out what is none', () => {
    const list = readAccounts(answer())!
    expect(list.accounts.map((a) => a.id)).toEqual(['a1', 'b2', 'c3', 'd4'])
    expect(list.now).toBe(Date.parse(NOW))
    expect(list.accounts[1]!.paddle?.subscriptionId).toBe('sub_1')
    expect(list.accounts[0]!.paddle).toBeNull()
  })

  it('is null for an answer that is no list', () => {
    expect(readAccounts(null)).toBeNull()
    expect(readAccounts({ message: 'Not an admin' })).toBeNull()
  })

  it('keeps only the fields the privacy page names', () => {
    const list = readAccounts({ ...answer(), accounts: [{ ...answer().accounts[0], name: 'A Person', picture: 'x', text: 'a line' }] })!
    expect(Object.keys(list.accounts[0]!).sort()).toEqual(['createdAt', 'email', 'hours', 'id', 'lastChange', 'lastSignInAt', 'lines', 'paddle', 'provider', 'sync'])
  })

  it('counts them', () => {
    const t = totals(readAccounts(answer())!)
    expect(t).toEqual({ all: 4, week: 1, month: 2, subscribed: 2, late: 1, ending: 0, trial: 1, lapsed: 1, recent: 2 })
    expect(totalsSaid(t)).toEqual(['4 accounts', '1 new this week', '2 in 30 days', '2 synced this week', '2 subscribed (1 with a payment late)', '1 on trial', '1 lapsed'])
    expect(totalsSaid(totals(readAccounts({ ...answer(), accounts: [] })!))).toEqual(['0 accounts', '0 new this week', '0 in 30 days', '0 synced this week', '0 subscribed'])
  })

  it('says whether billing has opened', () => {
    expect(billingSaid(readAccounts(answer())!)).toBe('Billing has not opened: sync is free for every account.')
    expect(billingSaid(readAccounts(answer(at(-3)))!)).toBe('Billing has not opened: sync is free for every account.')
    expect(billingSaid(readAccounts(answer('2026-12-01T12:00:00Z'))!)).toBe('Billing opened on Dec 1. The trial is 30 days.')
  })

  it('says an account\'s sync with its state first', () => {
    const list = readAccounts(answer())!
    const said = list.accounts.map((a) => syncSaid(a, list.now))
    expect(said[0]).toMatch(/^Trial until Jan 1\d, 2027$/)
    expect(said[1]).toMatch(/^Subscribed, renews Dec 2\d$/)
    expect(said[2]).toBe('Subscribed, payment late')
    expect(said[3]).toBe('Lapsed (Paddle: canceled)')
    const free = readAccounts({ ...answer(), accounts: [{ ...answer().accounts[0], sync: { state: 'free' } }] })!
    expect(syncSaid(free.accounts[0]!, free.now)).toBe('Free')
    const ending = readAccounts({ ...answer(), accounts: [{ ...answer().accounts[1], sync: { state: 'active', until: at(-10), ends: at(-10), late: false } }] })!
    expect(syncSaid(ending.accounts[0]!, ending.now)).toMatch(/^Subscribed, ends Dec 2\d$/)
  })

  it('says how long ago', () => {
    const now = Date.parse(NOW)
    expect(ago(null, now)).toBe('never')
    expect(ago(at(0), now)).toBe('today')
    expect(ago(at(1), now)).toBe('yesterday')
    expect(ago(at(9), now)).toBe('9 days ago')
    expect(ago(at(400), now)).toMatch(/2025$/)
    expect(providerSaid('google')).toBe('Google')
    expect(providerSaid('apple')).toBe('Apple')
    expect(providerSaid('email')).toBe('Email link')
  })

  it('finds an account by its email or the start of its id', () => {
    const list = readAccounts(answer())!
    expect(matching(list.accounts, ' paid ').map((a) => a.id)).toEqual(['b2'])
    expect(matching(list.accounts, 'C3').map((a) => a.id)).toEqual(['c3'])
    expect(matching(list.accounts, '')).toHaveLength(4)
  })
})
