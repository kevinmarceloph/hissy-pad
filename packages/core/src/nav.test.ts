import { describe, expect, it } from 'vitest'
import { NAV_DEFAULT, NAV_ITEMS, formatNav, navRest, navSides, parseNav, toggleNav } from './nav'

describe('the phone nav as set', () => {
  it('is Hours, Today and Pads when nothing was kept', () => {
    expect(parseNav(null)).toEqual(['hours', 'today', 'pad'])
    expect(navRest(NAV_DEFAULT)).toEqual(['blocks', 'diary', 'sort'])
  })

  it('reads what it wrote, in the fixed order, without words it does not know', () => {
    expect(parseNav('diary,hours,nope, blocks,hours')).toEqual(['hours', 'blocks', 'diary'])
    expect(parseNav(formatNav(['pad', 'hours']))).toEqual(['hours', 'pad'])
  })

  it('keeps an empty nav as empty, not as the default', () => {
    expect(formatNav([])).toBe('')
    expect(parseNav('')).toEqual([])
    expect(navRest([])).toEqual([...NAV_ITEMS])
  })

  it('puts one in and takes one out', () => {
    expect(toggleNav(NAV_DEFAULT, 'blocks')).toEqual(['hours', 'blocks', 'today', 'pad'])
    expect(toggleNav(NAV_DEFAULT, 'today')).toEqual(['hours', 'pad'])
  })

  it('has every screen in the nav or on Settings, never both', () => {
    for (const items of [[], NAV_DEFAULT, NAV_ITEMS, ['diary'] as const]) {
      expect([...items, ...navRest(items)].sort()).toEqual([...NAV_ITEMS].sort())
    }
  })

  it('keeps the + in the middle, the extra cell before it', () => {
    expect(navSides(NAV_DEFAULT)).toEqual({ before: ['hours', 'today'], after: ['pad'] })
    expect(navSides(NAV_ITEMS)).toEqual({ before: ['hours', 'blocks', 'today'], after: ['pad', 'diary', 'sort'] })
    expect(navSides([])).toEqual({ before: [], after: [] })
  })
})
