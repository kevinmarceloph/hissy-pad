import { describe, expect, it } from 'vitest'
import { allowed, readEvent } from '../../../supabase/functions/revenuecat/shape'

// The RevenueCat function (supabase/functions/revenuecat) runs on Deno and has no test
// runner of its own, so its pure half is tested from here, like Paddle's.
const USER = '11111111-1111-1111-1111-111111111111'
const NOW = 1_800_000_000_000
const MONTH = 30 * 86_400_000
const event = (over: Record<string, unknown> = {}) => ({
  api_version: '1.0',
  event: {
    type: 'INITIAL_PURCHASE', id: 'evt_1', app_user_id: USER, original_app_user_id: USER, aliases: [USER],
    product_id: 'sync_monthly', period_type: 'NORMAL', store: 'APP_STORE', environment: 'PRODUCTION',
    original_transaction_id: '2000000123', transaction_id: '2000000123',
    purchased_at_ms: NOW - 1000, expiration_at_ms: NOW + MONTH, event_timestamp_ms: NOW, ...over,
  },
})
const at = (ms: number) => new Date(ms).toISOString()

describe('the webhook is RevenueCat\'s', () => {
  it('takes the header typed in the dashboard, with or without Bearer', () => {
    expect(allowed('Bearer s3cret', 's3cret')).toBe(true)
    expect(allowed('s3cret', 'Bearer s3cret')).toBe(true)
    expect(allowed('s3cret', 's3cret')).toBe(true)
  })
  it('and nothing else', () => {
    expect(allowed('s3cres', 's3cret')).toBe(false)
    expect(allowed('s3cret1', 's3cret')).toBe(false)
    expect(allowed(null, 's3cret')).toBe(false)
    expect(allowed('', '')).toBe(false)
    expect(allowed('anything', '')).toBe(false)
  })
})

describe('an event as a subscription row', () => {
  it('a purchase is active until its period ends', () => {
    expect(readEvent(event(), NOW)).toEqual({
      user: USER, source: 'app_store', subscription: 'app_store:2000000123', product: 'sync_monthly',
      status: 'active', periodEnd: at(NOW + MONTH), cancelAt: null, occurredAt: at(NOW),
    })
  })
  it('a renewal keeps the subscription its first transaction named', () => {
    const e = readEvent(event({ type: 'RENEWAL', transaction_id: '2000000999' }), NOW)
    expect(e).toMatchObject({ subscription: 'app_store:2000000123', status: 'active' })
  })
  it('Play is Play, and the Mac App Store is Apple', () => {
    expect(readEvent(event({ store: 'PLAY_STORE', original_transaction_id: 'GPA.1' }), NOW)).toMatchObject({ source: 'play_store', subscription: 'play_store:GPA.1' })
    expect(readEvent(event({ store: 'MAC_APP_STORE' }), NOW)).toMatchObject({ source: 'app_store' })
  })
  it('a store\'s own trial is trialing', () => {
    expect(readEvent(event({ period_type: 'TRIAL' }), NOW)).toMatchObject({ status: 'trialing' })
  })
  it('a cancellation runs to the period\'s end', () => {
    expect(readEvent(event({ type: 'CANCELLATION' }), NOW)).toMatchObject({ status: 'active', periodEnd: at(NOW + MONTH), cancelAt: at(NOW + MONTH) })
    expect(readEvent(event({ type: 'SUBSCRIPTION_PAUSED', store: 'PLAY_STORE' }), NOW)).toMatchObject({ status: 'active', cancelAt: at(NOW + MONTH) })
  })
  it('and one whose end is behind it (a refund) ends at once', () => {
    expect(readEvent(event({ type: 'CANCELLATION', expiration_at_ms: NOW - 5 }), NOW)).toMatchObject({ status: 'canceled', periodEnd: null, cancelAt: null })
  })
  it('taking a cancellation back clears it', () => {
    expect(readEvent(event({ type: 'UNCANCELLATION' }), NOW)).toMatchObject({ status: 'active', cancelAt: null })
  })
  it('a failed payment is late, for as long as the store gives', () => {
    expect(readEvent(event({ type: 'BILLING_ISSUE', grace_period_expiration_at_ms: NOW + 1000 }), NOW)).toMatchObject({ status: 'past_due', periodEnd: at(NOW + 1000) })
    expect(readEvent(event({ type: 'BILLING_ISSUE' }), NOW)).toMatchObject({ status: 'past_due', periodEnd: at(NOW + MONTH) })
  })
  it('an expiry ends it', () => {
    expect(readEvent(event({ type: 'EXPIRATION', expiration_at_ms: NOW - 5 }), NOW)).toMatchObject({ status: 'canceled', periodEnd: null })
  })
  it('the account is found under another of the purchase\'s names', () => {
    const e = readEvent(event({ app_user_id: '$RCAnonymousID:abc', original_app_user_id: '$RCAnonymousID:abc', aliases: ['$RCAnonymousID:abc', USER.toUpperCase()] }), NOW)
    expect(e).toMatchObject({ user: USER })
  })
})

describe('what is left alone', () => {
  it('a purchase with no account of ours on it', () => {
    expect(readEvent(event({ app_user_id: '$RCAnonymousID:abc', original_app_user_id: '$RCAnonymousID:abc', aliases: [] }), NOW)).toBe('nobody')
    expect(readEvent(event({ original_transaction_id: null, transaction_id: null }), NOW)).toBe('nobody')
  })
  it('a purchase that cost nothing, unless the stack is one for testing', () => {
    expect(readEvent(event({ environment: 'SANDBOX' }), NOW)).toBe('sandbox')
    expect(readEvent(event({ environment: undefined }), NOW)).toBe('sandbox')
    expect(readEvent(event({ store: 'TEST_STORE' }), NOW)).toBe('sandbox')
    expect(readEvent(event({ environment: 'SANDBOX' }), NOW, true)).toMatchObject({ status: 'active' })
    expect(readEvent(event({ store: 'TEST_STORE', environment: 'SANDBOX' }), NOW, true)).toMatchObject({ source: 'test_store', subscription: 'test_store:2000000123' })
  })
  it('events there is no use for, and other sellers', () => {
    for (const type of ['TEST', 'TRANSFER', 'PRODUCT_CHANGE', 'NON_RENEWING_PURCHASE', 'INVOICE_ISSUANCE', 'SOMETHING_NEW']) expect(readEvent(event({ type }), NOW)).toBe('other')
    for (const store of ['STRIPE', 'PROMOTIONAL', 'AMAZON', 'PADDLE', 'RC_BILLING', undefined]) expect(readEvent(event({ store }), NOW)).toBe('other')
  })
  it('and what is no event at all', () => {
    for (const body of [null, 'x', [], {}, { event: null }, { event: { type: 'RENEWAL' } }, event({ event_timestamp_ms: 'now' })]) expect(readEvent(body, NOW)).toBe('other')
  })
})
