import { describe, expect, it } from 'vitest'
import { idOf, pad, shape, testCtx } from './testing'
import { createPad, setListed } from './pads'
import { HOME_INBOX, HOME_NONE, clearNone, homeNone, homePlace, isSubItem, setHome, setNone, settleHomes } from './home'
import { lookKey, moveByEmoji, setLook } from './padlook'
import { moveNodes, setKind } from './ops'
import { fromWire, toWire } from './sync/wire'
import { normalizeRow } from './types'

// The Inbox with a line and two sub items, one with a line of its own, and two pads with a
// look: Work (💻) and Groceries (🛒), which has a line with a sub item.
function table() {
  const ctx = testCtx()
  let rows = pad('shelf\n  screws\n    long ones\n  email the landlord\nloose', ctx)
  const work = createPad(rows, ctx, 'Work')
  rows = setLook(work.rows, ctx, work.padId, { icon: '💻', color: 'blue' })
  const shop = createPad(rows, ctx, 'Groceries')
  rows = setLook(shop.rows, ctx, shop.padId, { icon: '🛒', color: 'green' })
  rows = moveNodes(rows, ctx, [idOf(rows, 'loose')], { parentId: shop.padId, afterId: null })
  rows = moveNodes(rows, ctx, [idOf(rows, 'email the landlord')], { parentId: idOf(rows, 'loose'), afterId: null })
  rows = { ...rows, [idOf(rows, 'loose')]: { ...rows[idOf(rows, 'loose')]!, text: 'dinner' }, [idOf(rows, 'email the landlord')]: { ...rows[idOf(rows, 'email the landlord')]!, text: 'ask Ana' } }
  return { ctx, rows, work: work.padId, shop: shop.padId, id: (text: string) => idOf(rows, text) }
}

describe('a sub item of another pad than its line', () => {
  it('a sub item is a line under an ordinary line', () => {
    const t = table()
    expect(isSubItem(t.rows, t.rows[t.id('screws')])).toBe(true)
    expect(isSubItem(t.rows, t.rows[t.id('ask Ana')])).toBe(true)
    expect(isSubItem(t.rows, t.rows[t.id('shelf')])).toBe(false)
    expect(isSubItem(t.rows, t.rows[t.id('dinner')])).toBe(false)
    expect(isSubItem(t.rows, t.rows[t.shop])).toBe(false)
  })

  it('given a pad, it stays under its line and takes the pad\'s look, with what is under it', () => {
    const t = table()
    const before = shape(t.rows)
    const rows = setHome(t.rows, t.ctx, [t.id('screws')], { padId: t.shop, subId: null })
    expect(shape(rows)).toBe(before)
    expect(rows[t.id('screws')]!.home).toBe(t.shop)
    expect(lookKey(rows, t.id('screws'))).toBe(t.shop)
    expect(lookKey(rows, t.id('long ones'))).toBe(t.shop)
    expect(lookKey(rows, t.id('shelf'))).toBeNull()
    expect(homePlace(rows, rows[t.id('screws')])).toEqual({ padId: t.shop, subId: null })
    expect(rows[t.id('screws')]!.updatedAt > t.rows[t.id('screws')]!.updatedAt).toBe(true)
  })

  it('a pad line\'s sub item can be of another pad, or of the Inbox, which is no category', () => {
    const t = table()
    let rows = setHome(t.rows, t.ctx, [t.id('ask Ana')], { padId: t.work, subId: null })
    expect(lookKey(rows, t.id('ask Ana'))).toBe(t.work)
    expect(lookKey(rows, t.id('dinner'))).toBe(t.shop)
    rows = setHome(rows, t.ctx, [t.id('ask Ana')], { padId: null, subId: null })
    expect(rows[t.id('ask Ana')]!.home).toBe(HOME_INBOX)
    expect(lookKey(rows, t.id('ask Ana'))).toBeNull()
  })

  it('the place its line is of is no home: the one it had is taken off', () => {
    const t = table()
    let rows = setHome(t.rows, t.ctx, [t.id('screws')], { padId: t.shop, subId: null })
    rows = setHome(rows, t.ctx, [t.id('screws')], { padId: null, subId: null })
    expect(rows[t.id('screws')]!.home).toBeNull()
    expect(setHome(t.rows, t.ctx, [t.id('ask Ana')], { padId: t.shop, subId: null })).toBe(t.rows)
    // Under a sub item of another pad, that pad is the line's.
    rows = setHome(t.rows, t.ctx, [t.id('screws')], { padId: t.shop, subId: null })
    expect(setHome(rows, t.ctx, [t.id('long ones')], { padId: t.shop, subId: null })).toBe(rows)
    rows = setHome(rows, t.ctx, [t.id('long ones')], { padId: null, subId: null })
    expect(rows[t.id('long ones')]!.home).toBe(HOME_INBOX)
    expect(lookKey(rows, t.id('long ones'))).toBeNull()
  })

  it('a line at the top level of a place is left alone', () => {
    const t = table()
    expect(setHome(t.rows, t.ctx, [t.id('shelf'), t.id('dinner'), t.shop], { padId: t.work, subId: null })).toBe(t.rows)
  })

  it('a sub-pad can be the home, and a pad that is gone is none', () => {
    const t = table()
    let rows = setListed(setKind(t.rows, t.ctx, [t.id('dinner')], 'header'), t.ctx, t.id('dinner'), true)
    rows = setLook(rows, t.ctx, t.id('dinner'), { icon: '🍝' })
    rows = setHome(rows, t.ctx, [t.id('screws')], { padId: t.shop, subId: t.id('dinner') })
    expect(lookKey(rows, t.id('screws'))).toBe(t.id('dinner'))
    rows = { ...rows, [t.id('dinner')]: { ...rows[t.id('dinner')]!, deletedAt: '2026-12-27T00:00:00.000Z' } }
    expect(lookKey(rows, t.id('screws'))).toBeNull()
    expect(homePlace(rows, rows[t.id('screws')])).toBeNull()
  })

  it('brought to the top level of a place, the line is of that place', () => {
    const t = table()
    let rows = setHome(t.rows, t.ctx, [t.id('screws')], { padId: t.shop, subId: null })
    rows = moveNodes(rows, t.ctx, [t.id('screws')], { parentId: null, afterId: null })
    // Until it is settled the home is read as none.
    expect(lookKey(rows, t.id('screws'))).toBeNull()
    const settled = settleHomes(rows, t.ctx, [t.id('screws')])
    expect(settled[t.id('screws')]!.home).toBeNull()
    expect(settleHomes(settled, t.ctx)).toBe(settled)
    // Moved under another line it keeps it.
    rows = setHome(t.rows, t.ctx, [t.id('screws')], { padId: t.work, subId: null })
    rows = moveNodes(rows, t.ctx, [t.id('screws')], { parentId: t.id('dinner'), afterId: null })
    expect(settleHomes(rows, t.ctx)).toBe(rows)
    expect(lookKey(rows, t.id('screws'))).toBe(t.work)
  })

  it('a pad\'s emoji typed in front of a sub item gives it the pad and leaves it under its line', () => {
    const t = table()
    const id = t.id('screws')
    const typed = { ...t.rows, [id]: { ...t.rows[id]!, text: '🛒 screws' } }
    const rows = moveByEmoji(typed, t.ctx, [id], '2026-12-27')
    expect(rows[id]).toMatchObject({ text: 'screws', parentId: t.id('shelf'), home: t.shop })
  })

  it('goes over the wire, and a pad row has none', () => {
    const t = table()
    const rows = setHome(t.rows, t.ctx, [t.id('screws')], { padId: t.shop, subId: null })
    const wire = toWire(rows[t.id('screws')]!)
    expect(wire.home).toBe(t.shop)
    expect(fromWire(wire).row.home).toBe(t.shop)
    const { home: _, ...old } = wire
    expect(fromWire(old).row.home).toBeNull()
    expect(normalizeRow({ id: 'p', pad: true, home: t.shop }).home).toBeNull()
    expect(normalizeRow({ id: 'old' }).home).toBeNull()
  })

  it('any line of a pad can be of no pad, where it is, with what is under it', () => {
    const t = table()
    const before = shape(t.rows)
    // A top-level line of Groceries: it shows the pad's look until it says none.
    expect(lookKey(t.rows, t.id('dinner'))).toBe(t.shop)
    const rows = setNone(t.rows, t.ctx, [t.id('dinner')])
    expect(shape(rows)).toBe(before)
    expect(rows[t.id('dinner')]!.home).toBe(HOME_NONE)
    expect(homeNone(rows, rows[t.id('dinner')])).toBe(true)
    expect(lookKey(rows, t.id('dinner'))).toBeNull()
    expect(lookKey(rows, t.id('ask Ana'))).toBeNull()
    expect(homePlace(rows, rows[t.id('dinner')])).toBeNull()
    // It is kept at the top level of its pad, and again is nothing.
    expect(settleHomes(rows, t.ctx)).toBe(rows)
    expect(setNone(rows, t.ctx, [t.id('dinner')])).toBe(rows)
    // A sub item under it is of none already, and can be given a pad or the Inbox.
    expect(setNone(rows, t.ctx, [t.id('ask Ana')])).toBe(rows)
    const given = setHome(rows, t.ctx, [t.id('ask Ana')], { padId: t.shop, subId: null })
    expect(lookKey(given, t.id('ask Ana'))).toBe(t.shop)
    // Taken off, the line is of its pad again.
    const back = clearNone(rows, t.ctx, [t.id('dinner')])
    expect(back[t.id('dinner')]!.home).toBeNull()
    expect(lookKey(back, t.id('dinner'))).toBe(t.shop)
    expect(clearNone(back, t.ctx, [t.id('dinner')])).toBe(back)
  })

  it('no pad is nothing in the Inbox, on a pad\'s row or on a sub-pad, and replaces a sub item\'s pad', () => {
    const t = table()
    expect(setNone(t.rows, t.ctx, [t.id('shelf'), t.id('screws'), t.shop])).toBe(t.rows)
    // A sub item given a pad can be made of none instead.
    let rows = setHome(t.rows, t.ctx, [t.id('screws')], { padId: t.shop, subId: null })
    rows = setNone(rows, t.ctx, [t.id('screws')])
    expect(rows[t.id('screws')]!.home).toBeNull()
    expect(lookKey(rows, t.id('screws'))).toBeNull()
    // A line brought to the top level of the Inbox loses it; a sub-pad does not read it.
    let none = setNone(t.rows, t.ctx, [t.id('dinner')])
    none = moveNodes(none, t.ctx, [t.id('dinner')], { parentId: null, afterId: null })
    expect(settleHomes(none, t.ctx)[t.id('dinner')]!.home).toBeNull()
    let sub = setNone(t.rows, t.ctx, [t.id('dinner')])
    sub = setListed(sub, t.ctx, t.id('dinner'), true)
    expect(homeNone(sub, sub[t.id('dinner')])).toBe(false)
    expect(lookKey(sub, t.id('ask Ana'))).toBe(t.shop)
  })
})
