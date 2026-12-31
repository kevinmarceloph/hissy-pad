import { describe, expect, it } from 'vitest'
import { NAV_KEYS, cmdMoveNav, cmdSetNavBig, cmdToggleNav, initNavChoice, useNavChoice } from './nav'

const storage = () => {
  const kept = new Map<string, string>()
  return { kept, store: { get: (k: string) => kept.get(k) ?? null, set: (k: string, v: string | null) => void (v === null ? kept.delete(k) : kept.set(k, v)) } }
}

describe('the nav this device has set', () => {
  it('starts as the default, keeps each change and reads it back', () => {
    const { kept, store } = storage()
    initNavChoice(store)
    expect(useNavChoice.getState()).toEqual({ items: ['hours', 'today', 'new', 'pad'], big: 'new' })
    cmdToggleNav('blocks')
    cmdToggleNav('today')
    cmdMoveNav('blocks', -1)
    cmdMoveNav('new', 1)
    cmdSetNavBig('pad')
    expect(useNavChoice.getState()).toEqual({ items: ['hours', 'blocks', 'new', 'pad'], big: 'pad' })
    expect(kept.get(NAV_KEYS.order)).toBe('hours,blocks,new,pad')
    initNavChoice(store)
    expect(useNavChoice.getState()).toEqual({ items: ['hours', 'blocks', 'new', 'pad'], big: 'pad' })
  })

  it('keeps no big button as none', () => {
    const { store } = storage()
    initNavChoice(store)
    cmdSetNavBig(null)
    initNavChoice(store)
    expect(useNavChoice.getState().big).toBeNull()
  })

  it('takes over what the build before kept, the + in its middle', () => {
    const { kept, store } = storage()
    kept.set(NAV_KEYS.before, 'hours,blocks,pad')
    initNavChoice(store)
    expect(useNavChoice.getState().items).toEqual(['hours', 'blocks', 'new', 'pad'])
  })

  it('is the default where the storage throws', () => {
    initNavChoice({ get: () => { throw new Error('none') }, set: () => {} })
    expect(useNavChoice.getState()).toEqual({ items: ['hours', 'today', 'new', 'pad'], big: 'new' })
  })
})
