import { describe, expect, it } from 'vitest'
import type { NodeRow, SyncStatus } from '@hissypad/core'
import { moveAnswer, onlySample } from './moved'

const row = (id: string, updatedAt: string, deletedAt: string | null = null) => ({ id, updatedAt, deletedAt }) as NodeRow
const table = (...rows: NodeRow[]) => Object.fromEntries(rows.map((r) => [r.id, r]))
const synced: SyncStatus = { state: 'idle', pending: 0, lastSyncAt: 't9', error: null }

describe('onlySample', () => {
  const seed = JSON.stringify({ a: 't1', b: 't2' })

  it('is true for the welcome sample as it was written', () => {
    expect(onlySample(table(row('a', 't1'), row('b', 't2')), seed)).toBe(true)
  })

  it('is false once a sample line was edited or a line was added', () => {
    expect(onlySample(table(row('a', 't1'), row('b', 't3')), seed)).toBe(false)
    expect(onlySample(table(row('a', 't1'), row('b', 't2'), row('c', 't4')), seed)).toBe(false)
  })

  it('does not count what was removed', () => {
    expect(onlySample(table(row('a', 't1'), row('c', 't4', 't5')), seed)).toBe(true)
  })

  it('takes every live line as the device\'s own when no sample is known', () => {
    expect(onlySample(table(row('a', 't1')), '')).toBe(false)
    expect(onlySample(table(row('a', 't1')), null)).toBe(false)
    expect(onlySample(table(row('a', 't1')), 'not json')).toBe(false)
    expect(onlySample({}, null)).toBe(true)
  })
})

describe('moveAnswer', () => {
  const all = table(row('a', 't1'))

  it('signed in, goes once the server has everything', () => {
    expect(moveAnswer({ signedIn: true, sync: synced, all, seedRaw: null })).toBe('go')
    expect(moveAnswer({ signedIn: true, sync: null, all, seedRaw: null })).toBe('wait')
    expect(moveAnswer({ signedIn: true, sync: { ...synced, pending: 2 }, all, seedRaw: null })).toBe('wait')
    expect(moveAnswer({ signedIn: true, sync: { ...synced, state: 'syncing' }, all, seedRaw: null })).toBe('wait')
    expect(moveAnswer({ signedIn: true, sync: { ...synced, state: 'error' }, all, seedRaw: null })).toBe('wait')
    expect(moveAnswer({ signedIn: true, sync: { ...synced, lastSyncAt: null }, all, seedRaw: null })).toBe('wait')
  })

  it('signed out, goes with nothing to carry and asks for a sign-in otherwise', () => {
    expect(moveAnswer({ signedIn: false, sync: null, all, seedRaw: JSON.stringify({ a: 't1' }) })).toBe('go')
    expect(moveAnswer({ signedIn: false, sync: null, all, seedRaw: '' })).toBe('sign-in')
  })
})
