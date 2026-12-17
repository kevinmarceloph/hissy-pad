import { describe, expect, it } from 'vitest'
import { canManage, canSubscribe, checkoutOrder, paddleKeys, paddleSandbox, portalLink, readSyncStatus, setSyncPlan, syncBrief, syncPaused, syncRowShown, syncSaid, syncStatus } from './billing'

const NOW = Date.parse('2026-12-14T00:00:00Z')
const rpc = (answer: { data: unknown; error: unknown }) => ({ rpc: async () => answer }) as never

describe('Settings > Sync', () => {
  it('reads what the server says, and nothing it does not know', async () => {
    expect(await syncStatus(rpc({ data: { state: 'trial', until: '2026-12-20T00:00:00Z' }, error: null })))
      .toEqual({ state: 'trial', until: '2026-12-20T00:00:00Z', ends: null, late: false })
    expect(await syncStatus(rpc({ data: null, error: { message: 'offline' } }))).toBeNull()
    expect(readSyncStatus({ state: 'gold' })).toBeNull()
    expect(readSyncStatus({ state: 'active', until: 'soon', late: true })).toEqual({ state: 'active', until: null, ends: null, late: true })
  })

  it('says each state in words', () => {
    expect(syncSaid(null)).toContain('Could not read')
    expect(syncSaid(readSyncStatus({ state: 'free' }))).toContain('free for now')
    expect(syncSaid(readSyncStatus({ state: 'trial', until: '2026-12-20T00:00:00Z' }), NOW)).toContain('6 days left')
    expect(syncSaid(readSyncStatus({ state: 'trial', until: '2026-12-14T12:00:00Z' }), NOW)).toContain('1 day left')
    expect(syncSaid(readSyncStatus({ state: 'active', until: '2027-01-14T00:00:00Z' }), NOW)).toMatch(/^Subscribed, \$6\.99 a month\. Renews on /)
    expect(syncSaid(readSyncStatus({ state: 'active', until: '2027-01-14T00:00:00Z', ends: '2027-01-14T00:00:00Z' }), NOW)).toContain('sync stops on')
    expect(syncSaid(readSyncStatus({ state: 'active', late: true }), NOW)).toContain('did not go through')
    expect(syncSaid(readSyncStatus({ state: 'lapsed' }), NOW)).toContain('stay on this device')
  })

  it('says the plan with no price where nothing is sold', () => {
    const all = [
      readSyncStatus({ state: 'trial' }),
      readSyncStatus({ state: 'trial', until: '2026-12-20T00:00:00Z' }),
      readSyncStatus({ state: 'active', until: '2027-01-14T00:00:00Z' }),
      readSyncStatus({ state: 'active' }),
      readSyncStatus({ state: 'lapsed' }),
    ]
    for (const st of all) expect(syncSaid(st, NOW, false)).not.toMatch(/\$|a month/)
    expect(syncSaid(all[1]!, NOW, false)).toContain('(6 days left).')
    expect(syncSaid(all[2]!, NOW, false)).toMatch(/^Subscribed\. Renews on /)
    expect(syncSaid(all[4]!, NOW, false)).toContain('hissypad.com')
  })

  it('has a row on the phone only for a plan with something to say', () => {
    expect(syncRowShown(null)).toBe(false)
    expect(syncRowShown(readSyncStatus({ state: 'free' }))).toBe(false)
    expect(syncRowShown(readSyncStatus({ state: 'trial' }))).toBe(true)
    expect(syncRowShown(readSyncStatus({ state: 'lapsed' }))).toBe(true)
    expect(syncBrief(readSyncStatus({ state: 'trial', until: '2026-12-20T00:00:00Z' }), NOW)).toBe('Free for 6 more days')
    expect(syncBrief(readSyncStatus({ state: 'trial', until: '2026-12-14T12:00:00Z' }), NOW)).toBe('Free for 1 more day')
    expect(syncBrief(readSyncStatus({ state: 'active' }), NOW)).toBe('Subscribed')
    expect(syncBrief(readSyncStatus({ state: 'active', late: true }), NOW)).toContain('did not go through')
    expect(syncBrief(readSyncStatus({ state: 'active', ends: '2027-01-14T00:00:00Z' }), NOW)).toMatch(/^Cancelled: stops on /)
    expect(syncBrief(readSyncStatus({ state: 'lapsed' }), NOW)).toContain('Paused')
  })

  it('offers the checkout to an account with nothing live, and the portal to one that has', () => {
    for (const state of ['free', 'trial', 'lapsed']) {
      expect(canSubscribe(readSyncStatus({ state }))).toBe(true)
      expect(canManage(readSyncStatus({ state }))).toBe(false)
    }
    expect(canSubscribe(readSyncStatus({ state: 'active' }))).toBe(false)
    expect(canManage(readSyncStatus({ state: 'active' }))).toBe(true)
    expect(canSubscribe(null)).toBe(false)
    expect(canManage(null)).toBe(false)
  })

  it('is there only when the build has both of Paddle\'s keys', () => {
    expect(paddleKeys(undefined, undefined)).toBeNull()
    expect(paddleKeys('test_ab12', '')).toBeNull()
    expect(paddleKeys('pdl_sdbx_apikey_1', 'pri_01abc')).toBeNull() // a secret key is not a client token
    const keys = paddleKeys(' test_ab12 ', 'pri_01abc')!
    expect(keys).toEqual({ token: 'test_ab12', price: 'pri_01abc' })
    expect(paddleSandbox(keys)).toBe(true)
    expect(paddleSandbox(paddleKeys('live_ab12', 'pri_01abc')!)).toBe(false)
  })

  it('the order names the account, so the webhook knows whose it is', () => {
    const keys = paddleKeys('test_ab12', 'pri_01abc')!
    expect(checkoutOrder(keys, { id: 'u-1', email: 'a@example.test' })).toEqual({
      items: [{ priceId: 'pri_01abc', quantity: 1 }],
      customData: { user_id: 'u-1' },
      customer: { email: 'a@example.test' },
      settings: { displayMode: 'overlay', allowLogout: false },
    })
    expect(checkoutOrder(keys, { id: 'u-1' })).not.toHaveProperty('customer')
  })

  it('the portal link is one of Paddle\'s own, or nothing', async () => {
    const fn = (answer: unknown) => ({ functions: { invoke: async () => answer } }) as never
    expect(await portalLink(fn({ data: { url: 'https://sandbox-customer-portal.paddle.com/cpl_1' }, error: null }))).toBe('https://sandbox-customer-portal.paddle.com/cpl_1')
    expect(await portalLink(fn({ data: { url: 'https://paddle.com.example.test/x' }, error: null }))).toBeNull()
    expect(await portalLink(fn({ data: null, error: { message: '404' } }))).toBeNull()
    expect(await portalLink({ functions: { invoke: async () => { throw new Error('offline') } } } as never)).toBeNull()
  })

  it('sync is paused for a lapsed account only, and says when it no longer is', () => {
    const at = (state: 'free' | 'trial' | 'active' | 'lapsed') => ({ state, until: null, ends: null, late: false })
    expect(setSyncPlan(null)).toBe(false)
    expect(syncPaused()).toBe(false)
    expect(setSyncPlan(at('trial'))).toBe(false)
    expect(syncPaused()).toBe(false)
    expect(setSyncPlan(at('lapsed'))).toBe(false)
    expect(syncPaused()).toBe(true)
    expect(setSyncPlan(at('lapsed'))).toBe(false)
    expect(setSyncPlan(at('active'))).toBe(true)
    expect(syncPaused()).toBe(false)
    setSyncPlan(null)
  })
})
