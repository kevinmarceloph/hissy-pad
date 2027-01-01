import { createHmac } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { apiFor, asksCancel, asksUpgrade, portalUrl, readEvent, saysCanceled, saysPrice, readSignature, signed, SIGNATURE_AGE, upgradeBody, upgradeTarget, cycleOf } from '../../../supabase/functions/paddle/shape'

// The Paddle function (supabase/functions/paddle) runs on Deno and has no test runner of
// its own, so its pure half is tested from here, like capture's and the Telegram bot's.
const SECRET = 'pdl_ntfset_test_secret'
const NOW = 1_800_000_000_000
const sign = (body: string, ts = NOW / 1000, secret = SECRET) => `ts=${ts};h1=${createHmac('sha256', secret).update(`${ts}:${body}`).digest('hex')}`

const USER = '11111111-1111-1111-1111-111111111111'
const event = (over: Record<string, unknown> = {}, data: Record<string, unknown> = {}) => ({
  event_id: 'evt_1',
  event_type: 'subscription.updated',
  occurred_at: '2026-12-14T10:00:00.000Z',
  data: {
    id: 'sub_1',
    status: 'active',
    customer_id: 'ctm_1',
    custom_data: { user_id: USER },
    items: [{ price: { id: 'pri_1' }, quantity: 1 }],
    current_billing_period: { starts_at: '2026-12-14T10:00:00Z', ends_at: '2027-01-14T10:00:00Z' },
    scheduled_change: null,
    ...data,
  },
  ...over,
})

describe('paddle: the signature', () => {
  const body = JSON.stringify(event())

  it('takes a body signed with the secret', async () => {
    expect(await signed(body, sign(body), SECRET, NOW)).toBe(true)
  })

  it('refuses another secret, a changed body, no header and no secret', async () => {
    expect(await signed(body, sign(body, NOW / 1000, 'another'), SECRET, NOW)).toBe(false)
    expect(await signed(body + ' ', sign(body), SECRET, NOW)).toBe(false)
    expect(await signed(body, null, SECRET, NOW)).toBe(false)
    expect(await signed(body, 'h1=abc', SECRET, NOW)).toBe(false)
    expect(await signed(body, sign(body, NOW / 1000, ''), '', NOW)).toBe(false)
  })

  it('refuses one sent again later', async () => {
    const old = NOW / 1000 - SIGNATURE_AGE - 1
    expect(await signed(body, sign(body, old), SECRET, NOW)).toBe(false)
    expect(await signed(body, sign(body, NOW / 1000 - 10), SECRET, NOW)).toBe(true)
  })

  it('takes any of several h1, as while a secret is rotated', async () => {
    const good = sign(body).split(';h1=')[1]
    expect(await signed(body, `ts=${NOW / 1000};h1=${'0'.repeat(64)};h1=${good}`, SECRET, NOW)).toBe(true)
    expect(readSignature('ts=12;h1=zz')).toBeNull()
  })
})

describe('paddle: a subscription event', () => {
  it('is read as the row to write', () => {
    expect(readEvent(event())).toEqual({
      user: USER, subscription: 'sub_1', customer: 'ctm_1', price: 'pri_1', status: 'active',
      periodEnd: '2027-01-14T10:00:00Z', cancelAt: null, occurredAt: '2026-12-14T10:00:00.000Z',
    })
  })

  it('a cancellation asked for says when it takes effect; one done has no period', () => {
    expect(readEvent(event({}, { scheduled_change: { action: 'cancel', effective_at: '2027-01-14T10:00:00Z' } }))?.cancelAt).toBe('2027-01-14T10:00:00Z')
    expect(readEvent(event({}, { scheduled_change: { action: 'pause', effective_at: '2027-01-14T10:00:00Z' } }))?.cancelAt).toBeNull()
    const gone = readEvent(event({ event_type: 'subscription.canceled' }, { status: 'canceled' }))
    expect(gone?.status).toBe('canceled')
    expect(gone?.periodEnd).toBeNull()
  })

  it('is nothing without an account, for another kind of event or for a status it does not know', () => {
    expect(readEvent(event({}, { custom_data: null }))).toBeNull()
    expect(readEvent(event({}, { custom_data: { user_id: 'kevin' } }))).toBeNull()
    expect(readEvent(event({ event_type: 'transaction.completed' }))).toBeNull()
    expect(readEvent(event({}, { status: 'gold' }))).toBeNull()
    expect(readEvent(event({ occurred_at: 'then' }))).toBeNull()
    expect(readEvent(null)).toBeNull()
    expect(readEvent('subscription.updated')).toBeNull()
  })
})

describe('paddle: the API', () => {
  it('a sandbox key talks to the sandbox', () => {
    expect(apiFor('pdl_sdbx_apikey_1')).toBe('https://sandbox-api.paddle.com')
    expect(apiFor('pdl_live_apikey_1')).toBe('https://api.paddle.com')
  })

  it('the portal link is taken only from Paddle', () => {
    const answer = (overview: unknown) => ({ data: { urls: { general: { overview } } } })
    expect(portalUrl(answer('https://customer-portal.paddle.com/cpl_1'))).toBe('https://customer-portal.paddle.com/cpl_1')
    expect(portalUrl(answer('https://sandbox-customer-portal.paddle.com/cpl_1'))).toBe('https://sandbox-customer-portal.paddle.com/cpl_1')
    expect(portalUrl(answer('https://paddle.com.example.test/cpl_1'))).toBeNull()
    expect(portalUrl(answer('http://customer-portal.paddle.com/cpl_1'))).toBeNull()
    expect(portalUrl({})).toBeNull()
  })

  it('a cancel is asked for in so many words, and believed only from a cancelled subscription', () => {
    expect(asksCancel({ cancel: true })).toBe(true)
    expect(asksCancel({ cancel: 'yes' })).toBe(false)
    expect(asksCancel({})).toBe(false)
    expect(asksCancel(null)).toBe(false)
    expect(saysCanceled({ data: { id: 'sub_1', status: 'canceled' } })).toBe(true)
    expect(saysCanceled({ data: { id: 'sub_1', status: 'active' } })).toBe(false)
    expect(saysCanceled({ error: { code: 'forbidden' } })).toBe(false)
  })

  it('moves a subscription up to the plan with the chat, charging the difference at once', () => {
    expect(asksUpgrade({ upgrade: true })).toBe(true)
    expect(asksUpgrade({ upgrade: 1 })).toBe(false)
    expect(asksUpgrade(null)).toBe(false)
    expect(upgradeBody('pri_chat')).toEqual({ items: [{ price_id: 'pri_chat', quantity: 1 }], proration_billing_mode: 'prorated_immediately' })
    expect(saysPrice({ data: { items: [{ price: { id: 'pri_chat' } }] } }, 'pri_chat')).toBe(true)
    expect(saysPrice({ data: { items: [{ price: { id: 'pri_sync' } }] } }, 'pri_chat')).toBe(false)
    expect(saysPrice({ data: { items: [] } }, 'pri_chat')).toBe(false)
    expect(saysPrice(null, 'pri_chat')).toBe(false)
  })

  it('a subscription moved up keeps its cycle', () => {
    const prices = { chat: 'pri_chat', chatYear: 'pri_chat_year' }
    expect(upgradeTarget('pri_sync', 'month', prices)).toBe('pri_chat')
    expect(upgradeTarget('pri_sync_year', 'year', prices)).toBe('pri_chat_year')
    expect(upgradeTarget('pri_chat', null, prices)).toBe('already')
    expect(upgradeTarget('pri_chat_year', 'year', prices)).toBe('already')
    // A yearly subscription is never moved to the monthly price, and an unread cycle moves nothing.
    expect(upgradeTarget('pri_sync_year', 'year', { chat: 'pri_chat', chatYear: '' })).toBeNull()
    expect(upgradeTarget('pri_sync', null, prices)).toBeNull()
    expect(upgradeTarget(null, null, { chat: '', chatYear: '' })).toBeNull()
    expect(cycleOf({ data: { billing_cycle: { interval: 'year', frequency: 1 } } })).toBe('year')
    expect(cycleOf({ data: { billing_cycle: { interval: 'month', frequency: 1 } } })).toBe('month')
    expect(cycleOf({ data: { billing_cycle: { interval: 'month', frequency: 3 } } })).toBeNull()
    expect(cycleOf({ data: {} })).toBeNull()
    expect(cycleOf(null)).toBeNull()
  })
})
