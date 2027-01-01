import { describe, expect, it } from 'vitest'
import { canManage, canSubscribe, canUpgrade, CHAT_PRICE, checkoutOrder, paddleKeys, paddleSandbox, priceFor, sellsYearly, portalLink, readSyncStatus, setSyncPlan, syncBrief, syncPaused, syncRowSays, syncRowShown, syncSaid, syncStatus, storeKeepsCharging, storeOf } from './billing'

const NOW = Date.parse('2026-12-14T00:00:00Z')
const rpc = (answer: { data: unknown; error: unknown }) => ({ rpc: async () => answer }) as never

describe('Settings > Sync', () => {
  it('reads what the server says, and nothing it does not know', async () => {
    expect(await syncStatus(rpc({ data: { state: 'trial', until: '2026-12-20T00:00:00Z' }, error: null })))
      .toEqual({ state: 'trial', until: '2026-12-20T00:00:00Z', ends: null, late: false, chat: false })
    // The chat is a yes only when the server says so: one from before the tier says nothing.
    expect(readSyncStatus({ state: 'active', chat: true })?.chat).toBe(true)
    expect(readSyncStatus({ state: 'active', chat: 'yes' })?.chat).toBe(false)
    expect(await syncStatus(rpc({ data: null, error: { message: 'offline' } }))).toBeNull()
    expect(readSyncStatus({ state: 'gold' })).toBeNull()
    expect(readSyncStatus({ state: 'active', until: 'soon', late: true })).toEqual({ state: 'active', until: null, ends: null, late: true, chat: false })
  })

  it('says each state in words', () => {
    expect(syncSaid(null)).toContain('Could not read')
    expect(syncSaid(readSyncStatus({ state: 'free' }))).toContain('free for now')
    expect(syncSaid(readSyncStatus({ state: 'trial', until: '2026-12-20T00:00:00Z' }), NOW)).toContain('6 days left')
    expect(syncSaid(readSyncStatus({ state: 'trial', until: '2026-12-14T12:00:00Z' }), NOW)).toContain('1 day left')
    expect(syncSaid(readSyncStatus({ state: 'active', until: '2027-01-14T00:00:00Z' }), NOW)).toMatch(/^Subscribed\. Renews on /)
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
    expect(syncBrief(readSyncStatus({ state: 'active', chat: true }), NOW)).toBe('Subscribed with Claude')
    // The web's row says the price only to an account that has not subscribed.
    expect(syncRowSays(null, NOW)).toContain('$6.99 a month after 30 free days')
    expect(syncRowSays(readSyncStatus({ state: 'free', chat: true }), NOW)).toContain('$6.99 a month')
    expect(syncRowSays(readSyncStatus({ state: 'trial', until: '2026-12-20T00:00:00Z' }), NOW)).toBe('Free for 6 more days, then $6.99 a month')
    expect(syncRowSays(readSyncStatus({ state: 'active', chat: true }), NOW)).toBe('Subscribed with Claude')
    expect(syncRowSays(readSyncStatus({ state: 'active' }), NOW)).toBe('Subscribed')
    expect(syncRowSays(readSyncStatus({ state: 'lapsed' }), NOW)).not.toMatch(/\$/)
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

  it('offers the plan with the chat only where the build has its price', () => {
    expect(paddleKeys('test_ab12', 'pri_01abc', 'pri_02chat')).toEqual({ token: 'test_ab12', price: 'pri_01abc', chat: 'pri_02chat' })
    expect(paddleKeys('test_ab12', 'pri_01abc', 'nope')).toEqual({ token: 'test_ab12', price: 'pri_01abc' })
    // The same price twice is one plan.
    expect(paddleKeys('test_ab12', 'pri_01abc', 'pri_01abc')).toEqual({ token: 'test_ab12', price: 'pri_01abc' })
    const both = paddleKeys('test_ab12', 'pri_01abc', 'pri_02chat')!
    expect(checkoutOrder(both, { id: 'u-1' }, 'chat').items).toEqual([{ priceId: 'pri_02chat', quantity: 1 }])
    expect(checkoutOrder(both, { id: 'u-1' }).items).toEqual([{ priceId: 'pri_01abc', quantity: 1 }])
    expect(checkoutOrder(paddleKeys('test_ab12', 'pri_01abc')!, { id: 'u-1' }, 'chat').items).toEqual([{ priceId: 'pri_01abc', quantity: 1 }])
  })

  it('a subscription to sync alone can be moved up, unless it is on its way out or behind', () => {
    const both = paddleKeys('test_ab12', 'pri_01abc', 'pri_02chat')!
    const active = { state: 'active' as const, until: null, ends: null, late: false, chat: false }
    expect(canUpgrade(active, both)).toBe(true)
    expect(canUpgrade(active, paddleKeys('test_ab12', 'pri_01abc'))).toBe(false)
    expect(canUpgrade({ ...active, chat: true }, both)).toBe(false)
    expect(canUpgrade({ ...active, ends: '2027-01-01T00:00:00Z' }, both)).toBe(false)
    expect(canUpgrade({ ...active, late: true }, both)).toBe(false)
    expect(canUpgrade({ ...active, state: 'trial' }, both)).toBe(false)
    // No price: a subscription is paid by the month or by the year, and Paddle's portal says which.
    expect(syncSaid({ ...active, chat: true }, NOW)).toBe('Subscribed with Claude.')
    expect(syncSaid(active, NOW)).toBe('Subscribed.')
    expect(CHAT_PRICE).toBe('$19.99 a month')
  })

  it('sells a plan by the year only where the build has that price', () => {
    const all = paddleKeys('live_ab12', 'pri_01abc', 'pri_02chat', 'pri_03year', 'pri_04chatyear')!
    expect(all).toEqual({ token: 'live_ab12', price: 'pri_01abc', chat: 'pri_02chat', year: 'pri_03year', chatYear: 'pri_04chatyear' })
    expect(sellsYearly(all)).toBe(true)
    expect(priceFor(all, 'sync', 'year')).toBe('pri_03year')
    expect(priceFor(all, 'chat', 'year')).toBe('pri_04chatyear')
    expect(priceFor(all, 'chat', 'month')).toBe('pri_02chat')
    expect(checkoutOrder(all, { id: 'u-1' }, 'chat', 'year').items).toEqual([{ priceId: 'pri_04chatyear', quantity: 1 }])
    // A product's id is no price, and a price named twice is one plan: neither is sold.
    const some = paddleKeys('live_ab12', 'pri_01abc', 'pri_02chat', 'pro_03year', 'pri_02chat')!
    expect(some).toEqual({ token: 'live_ab12', price: 'pri_01abc', chat: 'pri_02chat' })
    expect(sellsYearly(some)).toBe(false)
    expect(priceFor(some, 'sync', 'year')).toBe('pri_01abc')
    expect(priceFor(some, 'chat', 'year')).toBe('pri_02chat')
    // The chat's yearly price needs the chat's own.
    expect(paddleKeys('live_ab12', 'pri_01abc', '', 'pri_03year', 'pri_04chatyear')).toEqual({ token: 'live_ab12', price: 'pri_01abc', year: 'pri_03year' })
    expect(sellsYearly(null)).toBe(false)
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

describe('a subscription bought in a store', () => {
  const until = '2027-02-01T00:00:00.000Z'
  const apple = readSyncStatus({ state: 'active', until, ends: null, late: false, chat: false, source: 'app_store' })
  const play = readSyncStatus({ state: 'active', until, ends: null, late: false, chat: false, source: 'play_store' })
  const paddle = readSyncStatus({ state: 'active', until, ends: null, late: false, chat: false, source: 'paddle' })
  const before = readSyncStatus({ state: 'active', until, ends: null, late: false })

  it('is read with its source, and a server from before says none', () => {
    expect(apple?.source).toBe('app_store')
    expect(before?.source).toBeUndefined()
    expect(readSyncStatus({ state: 'active', source: 'elsewhere' })?.source).toBeUndefined()
    expect(storeOf(apple)).toBe('app_store')
    expect(storeOf(paddle)).toBeNull()
    expect(storeOf(before)).toBeNull()
    expect(storeOf(readSyncStatus({ state: 'lapsed', source: 'app_store' }))).toBeNull()
  })
  it('has no portal of ours and no upgrade through Paddle', () => {
    expect(canManage(apple)).toBe(false)
    expect(canManage(paddle)).toBe(true)
    expect(canManage(before)).toBe(true)
    expect(canSubscribe(apple)).toBe(false)
    expect(canUpgrade(apple, { token: 't', price: 'p', chat: 'c' })).toBe(false)
    expect(canUpgrade(paddle, { token: 't', price: 'p', chat: 'c' })).toBe(true)
  })
  it('says where it is managed', () => {
    expect(syncSaid(apple)).toContain("bought in the App Store: manage it in your Apple account's subscriptions")
    expect(syncSaid(play)).toContain("bought in Google Play: manage it in Google Play's subscriptions")
    expect(syncSaid(paddle)).not.toContain('bought in')
    expect(syncSaid({ ...apple!, late: true })).toMatch(/^Your last payment did not go through\. The App Store will try again/)
  })
  it('is not cancelled by deleting the account, and the dialog says so', () => {
    expect(storeKeepsCharging(apple)).toContain('the App Store goes on charging until you cancel it')
    expect(storeKeepsCharging(paddle)).toBeNull()
    expect(storeKeepsCharging(null)).toBeNull()
    expect(storeKeepsCharging({ ...apple!, ends: until })).toBeNull()
  })
})
