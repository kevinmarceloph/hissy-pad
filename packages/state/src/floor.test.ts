import { beforeEach, describe, expect, it } from 'vitest'
import { createMemoryStore, DATA_VERSION, idOf, makeRepeat, pad, remove, settleFixedPads, testCtx, type Rows } from '@hissypad/core'
import { applyAll, configureLocalStore, getLocalStore, loadPad, usePad } from './store'
import { blocked, bootUpdate, bringUpdate, checkFloor, clearBlock, configureBuild, FLOOR_KEY, setUpdater, syncFloor, useGate } from './floor'
import { bindAuth, refreshFloor } from './sync'
import { repeatMark, UNREAD_SAID } from './repeat'

const rpc = (answer: { data: unknown; error: unknown }) => ({ rpc: async () => answer }) as never
const offline = { rpc: async () => { throw new Error('Failed to fetch') } } as never

async function flush(n = 40) {
  for (let i = 0; i < n; i++) await Promise.resolve()
}

describe('what the server requires of a build', () => {
  beforeEach(() => {
    configureLocalStore(createMemoryStore([]))
    configureBuild({ platform: 'ios', native: '0.2.0' })
    setUpdater(async () => false)
    clearBlock()
  })

  it('reads the floor, and nothing from a server that has none', async () => {
    expect(await syncFloor(rpc({ data: { data: 2, ios: '0.3.0' }, error: null }))).toEqual({ data: 2, native: { ios: '0.3.0' } })
    expect(await syncFloor(rpc({ data: null, error: { message: 'no such function' } }))).toBeNull()
    expect(await syncFloor(offline)).toBeNull()
  })

  it('a floor never read holds nobody back', async () => {
    expect(await checkFloor(offline)).toBeNull()
    expect(await checkFloor(rpc({ data: null, error: { message: 'no such function' } }))).toBeNull()
    expect(blocked()).toBe(false)
  })

  it('a build under the floor is held back, and stays so with no network', async () => {
    expect(await checkFloor(rpc({ data: { data: DATA_VERSION + 1 }, error: null }))).toEqual({ why: 'data' })
    expect(blocked()).toBe(true)
    expect(JSON.parse((await getLocalStore().getMeta(FLOOR_KEY))!)).toEqual({ data: DATA_VERSION + 1 })
    clearBlock()
    expect(await checkFloor(offline)).toEqual({ why: 'data' })
    // The floor comes down, or the build is current: it goes on.
    expect(await checkFloor(rpc({ data: { data: DATA_VERSION }, error: null }))).toBeNull()
    expect(blocked()).toBe(false)
  })

  it('an app too old for its platform is held back by its version', async () => {
    expect(await checkFloor(rpc({ data: { data: 1, ios: '0.3.0', android: '0.1.0' }, error: null }))).toEqual({ why: 'native', needs: '0.3.0' })
    configureBuild({ platform: 'android', native: '0.2.0' })
    expect(await checkFloor(rpc({ data: { data: 1, ios: '0.3.0', android: '0.1.0' }, error: null }))).toBeNull()
  })

  it('a server that does not answer is waited for only so long', async () => {
    const never = { rpc: () => new Promise(() => {}) } as never
    expect(await checkFloor(never, 20)).toBeNull()
  })

  it('looks for an update once before the first sync, for a few seconds at most', async () => {
    let asked = 0
    setUpdater(async ({ must }) => { asked++; expect(must).toBe(false); return true })
    expect(await bootUpdate()).toBe(true)
    expect(await bootUpdate()).toBe(true)
    expect(asked).toBe(1)
    setUpdater(() => new Promise(() => {}))
    expect(await bootUpdate(20)).toBe(false)
  })

  it('a build held back asks for an update, and says so while it does', async () => {
    let done: (v: boolean) => void = () => {}
    const asks: boolean[] = []
    setUpdater(({ must }) => { asks.push(must); return new Promise((r) => { done = r }) })
    const coming = bringUpdate()
    expect(useGate.getState().updating).toBe(true)
    expect(await bringUpdate()).toBe(false) // one at a time
    done(false)
    expect(await coming).toBe(false)
    expect(useGate.getState().updating).toBe(false)
    expect(asks).toEqual([true])
  })

  it('a sign-in on a build under the floor syncs nothing and draws the block', async () => {
    const session = { user: { id: 'u1' }, access_token: 't' }
    const asked: string[] = []
    setUpdater(async ({ must }) => { asked.push(must ? 'must' : 'boot'); return false })
    const client = {
      rpc: async (name: string) => { asked.push(name); return { data: { data: DATA_VERSION + 1 }, error: null } },
      auth: { getSession: async () => ({ data: { session } }), onAuthStateChange: () => {} },
      from: () => { throw new Error('nothing may be read or written') },
      channel: () => { throw new Error('nothing may be listened to') },
    }
    await loadPad()
    bindAuth(client as never)
    await flush()
    await new Promise((r) => setTimeout(r, 20))
    expect(blocked()).toBe(true)
    expect(usePad.getState().sync).toBeNull()
    // The update first, then the floor, then (held back) the update again, as one that must.
    expect(asked).toEqual(['boot', 'sync_floor', 'must'])
    // Asked again while it is held back: still nothing starts.
    await refreshFloor()
    expect(blocked()).toBe(true)
  })
})

describe('a line with a rule from a later build', () => {
  it('is shown with "Update to edit", and no edit changes it', async () => {
    const ctx = testCtx()
    const rows = settleFixedPads(pad('review\nother', ctx), ctx)
    const made = makeRepeat(rows, ctx, idOf(rows, 'review'), { mode: 'every', n: 1, unit: 'm', keep: 'reuse' }, '2026-12-01', 0)
    const t = made.rows[made.templateId]!
    const later = JSON.stringify({ ...JSON.parse(t.repeat!), v: DATA_VERSION + 1 })
    const all: Rows = { ...made.rows, [t.id]: { ...t, repeat: later } }
    configureLocalStore(createMemoryStore(Object.values(all)))
    await loadPad()
    expect(usePad.getState().all[t.id]!.repeat).toBe(later)
    expect(repeatMark(usePad.getState().all, t.id)).toBe(`↻ ${UNREAD_SAID}`)
    const before = usePad.getState().all[t.id]
    applyAll((rows, c) => ({ ...rows, [t.id]: { ...rows[t.id]!, text: 'changed', updatedAt: c.now() }, [idOf(rows, 'other')]: { ...rows[idOf(rows, 'other')]!, text: 'another', updatedAt: c.now() } }), { label: 'test' })
    expect(Object.values(usePad.getState().all).some((r) => r.text === 'another')).toBe(true)
    expect(usePad.getState().all[t.id]).toBe(before)
    applyAll((rows, c) => remove(rows, c, [t.id]), { label: 'test' })
    expect(usePad.getState().all[t.id]).toBe(before)
    expect(await getLocalStore().dirtyIds()).not.toContain(t.id)
  })
})
