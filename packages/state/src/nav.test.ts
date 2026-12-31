import { describe, expect, it } from 'vitest'
import { NAV_KEY, cmdToggleNav, initNavChoice, useNavChoice } from './nav'

describe('the nav this device has set', () => {
  it('starts as the default, keeps a change and reads it back', () => {
    const kept = new Map<string, string>()
    const store = { get: (k: string) => kept.get(k) ?? null, set: (k: string, v: string | null) => void (v === null ? kept.delete(k) : kept.set(k, v)) }
    initNavChoice(store)
    expect(useNavChoice.getState().items).toEqual(['hours', 'today', 'pad'])
    cmdToggleNav('blocks')
    cmdToggleNav('today')
    expect(useNavChoice.getState().items).toEqual(['hours', 'blocks', 'pad'])
    expect(kept.get(NAV_KEY)).toBe('hours,blocks,pad')
    initNavChoice(store)
    expect(useNavChoice.getState().items).toEqual(['hours', 'blocks', 'pad'])
  })

  it('is the default where the storage throws', () => {
    initNavChoice({ get: () => { throw new Error('none') }, set: () => {} })
    expect(useNavChoice.getState().items).toEqual(['hours', 'today', 'pad'])
  })
})
