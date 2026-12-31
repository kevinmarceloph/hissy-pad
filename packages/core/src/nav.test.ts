import { describe, expect, it } from 'vitest'
import { NAV_DEFAULT, NAV_ITEMS, formatNav, moveNav, navBig, navRest, parseNav, parseNavBig, toggleNav } from './nav'

describe('the phone nav as set', () => {
  it('is Hours, Today, + and Pads when nothing was kept, the + big', () => {
    expect(parseNav(null)).toEqual(['hours', 'today', 'new', 'pad'])
    expect(navRest(NAV_DEFAULT)).toEqual(['blocks', 'diary', 'sort'])
    expect(parseNavBig(null)).toBe('new')
  })

  it('reads what it wrote, in the order it was kept, without words it does not know', () => {
    expect(parseNav('diary,hours,nope, new,hours')).toEqual(['diary', 'hours', 'new'])
    expect(parseNav(formatNav(['pad', 'new', 'hours']))).toEqual(['pad', 'new', 'hours'])
  })

  it('keeps an empty nav as empty, not as the default', () => {
    expect(formatNav([])).toBe('')
    expect(parseNav('')).toEqual([])
    expect(navRest([])).toEqual([...NAV_ITEMS])
  })

  it('reads the choice of the build before, which had the + in the middle', () => {
    expect(parseNav(null, 'hours,today,pad')).toEqual(['hours', 'today', 'new', 'pad'])
    expect(parseNav(null, 'hours,blocks,today,pad,diary')).toEqual(['hours', 'blocks', 'today', 'new', 'pad', 'diary'])
    expect(parseNav(null, '')).toEqual(['new'])
    expect(parseNav('pad', 'hours,today')).toEqual(['pad'])
  })

  it('puts one in as the last cell and takes one out', () => {
    expect(toggleNav(NAV_DEFAULT, 'blocks')).toEqual(['hours', 'today', 'new', 'pad', 'blocks'])
    expect(toggleNav(NAV_DEFAULT, 'new')).toEqual(['hours', 'today', 'pad'])
  })

  it('moves a cell one place, and not past an edge', () => {
    expect(moveNav(NAV_DEFAULT, 'new', 1)).toEqual(['hours', 'today', 'pad', 'new'])
    expect(moveNav(NAV_DEFAULT, 'today', -1)).toEqual(['today', 'hours', 'new', 'pad'])
    expect(moveNav(NAV_DEFAULT, 'hours', -1)).toEqual([...NAV_DEFAULT])
    expect(moveNav(NAV_DEFAULT, 'pad', 1)).toEqual([...NAV_DEFAULT])
    expect(moveNav(NAV_DEFAULT, 'diary', 1)).toEqual([...NAV_DEFAULT])
  })

  it('has every one in the nav or on Settings, never both', () => {
    for (const items of [[], NAV_DEFAULT, NAV_ITEMS, ['diary', 'new'] as const]) {
      expect([...items, ...navRest(items)].sort()).toEqual([...NAV_ITEMS].sort())
    }
  })

  it('draws the chosen cell big only while it is in the nav', () => {
    expect(parseNavBig('pad')).toBe('pad')
    expect(parseNavBig('')).toBeNull()
    expect(parseNavBig('nope')).toBe('new')
    expect(navBig(NAV_DEFAULT, 'new')).toBe('new')
    expect(navBig(['hours', 'pad'], 'new')).toBeNull()
    expect(navBig(NAV_DEFAULT, null)).toBeNull()
  })
})
