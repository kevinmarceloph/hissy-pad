import { beforeEach, describe, expect, it } from 'vitest'
import { boomerang, createFakeRemote, createMemoryStore, findFixedPad, listPads, pad, scopePad, settleFixedPads, shape, idOf, insertAt, testCtx } from '@hissypad/core'
import { apply, configureLocalStore, loadPad, usePad } from './store'
import { refresh, startSync, stopSync, syncLine } from './sync'
import { cmdSetText } from './commands'

async function flush(n = 30) {
  for (let i = 0; i < n; i++) await Promise.resolve()
}

describe('sync wiring', () => {
  beforeEach(() => {
    stopSync()
    usePad.setState({ all: {}, rows: {}, padId: null, load: 'loading', storageError: null, editing: null, selection: [], anchorId: null, focusId: null, past: [], future: [], session: null, sync: null })
  })

  it('pushes local edits and merges remote rows into the store', async () => {
    const remote = createFakeRemote()
    configureLocalStore(createMemoryStore(Object.values(pad('mine'))))
    await loadPad()
    startSync(remote)
    await flush()
    // Rows loaded from the store are clean; only Today and Later, made by the load, go up.
    expect([...remote.rows.values()].map((r) => r.row.text).sort()).toEqual(['Later', 'Today'])
    const mine = idOf(usePad.getState().rows, 'mine')
    cmdSetText(mine, 'mine, edited')
    await flush()
    // requestSync is debounced (800ms); force a sync by waiting for the timer.
    await new Promise((r) => setTimeout(r, 900))
    expect(remote.rows.get(mine)!.row.text).toBe('mine, edited')
    expect(usePad.getState().sync).toMatchObject({ state: 'idle', pending: 0 })

    // Another device writes; the fake remote nudges; the row appears here.
    const other = insertAt({}, { now: () => new Date(Date.now() + 5000).toISOString(), newId: () => 'other-1' }, { parentId: null, afterId: null }, 'theirs')
    await remote.push(Object.values(other.rows))
    await new Promise((r) => setTimeout(r, 900))
    expect(shape(usePad.getState().rows)).toContain('theirs')
    stopSync()
  })

  it('drops a selection or editing line that a remote tombstone removed', async () => {
    const remote = createFakeRemote()
    configureLocalStore(createMemoryStore(Object.values(pad('a\nb'))))
    await loadPad()
    const a = idOf(usePad.getState().rows, 'a')
    usePad.setState({ selection: [a], anchorId: a, focusId: a })
    const row = usePad.getState().rows[a]!
    // Later than the row's own stamp (the fixture clock is not the wall clock).
    const later = new Date(Date.parse(row.updatedAt) + 5000).toISOString()
    await remote.push([{ ...row, deletedAt: later, updatedAt: later }])
    startSync(remote)
    await new Promise((r) => setTimeout(r, 50))
    expect(shape(usePad.getState().rows)).toBe('b')
    expect(usePad.getState().selection).toEqual([])
    stopSync()
  })

  it('drops the untouched welcome sample when a real pad arrives, keeps edited lines', async () => {
    const remote = createFakeRemote()
    configureLocalStore(createMemoryStore())
    await loadPad() // seeds the sample
    const before = usePad.getState().rows
    const edited = idOf(before, 'Oat milk')
    cmdSetText(edited, 'Oat milk, the barista one')
    // The account already has a pad on the server.
    const theirs = insertAt({}, { now: () => new Date(Date.now() + 5000).toISOString(), newId: () => 'theirs-1' }, { parentId: null, afterId: null }, 'My real pad')
    await remote.push(Object.values(theirs.rows))
    startSync(remote)
    await new Promise((r) => setTimeout(r, 80))
    const s = shape(usePad.getState().rows)
    expect(s).toContain('My real pad')
    expect(s).toContain('Oat milk, the barista one')
    expect(s).not.toContain('Welcome to HissyPad')
    expect(s).not.toContain('Kitchen towels')
    stopSync()
  })

  // 2026-11-29: a phone that started on the sample signed in. Its first pull came in pages,
  // the fixed pads were settled between two of them, the sample's Today (first by rank) took
  // the account's and was then removed with the sample: Today's and Later's lines were left
  // under deleted pads, and the lines that were out lost their days.
  it('a device on the sample signs in: the account`s Today and Later come through whole', async () => {
    const ctx = testCtx()
    let theirs = pad('inbox one\ninbox two', ctx)
    theirs = settleFixedPads(theirs, ctx)
    const today = findFixedPad(theirs, 'Today')!.id
    const later = findFixedPad(theirs, 'Later')!.id
    for (const text of ['t1', 't2', 't3']) theirs = insertAt(theirs, ctx, { parentId: today, afterId: null }, text).rows
    for (const text of ['out one', 'out two']) theirs = insertAt(theirs, ctx, { parentId: null, afterId: null }, text).rows
    theirs = boomerang(theirs, ctx, [idOf(theirs, 'out one'), idOf(theirs, 'out two')], '2099-01-01')
    const remote = createFakeRemote()
    // The pads first, the way the oldest rows of an account come first.
    await remote.push([theirs[today]!, theirs[later]!])
    await remote.push(Object.values(theirs))

    // No row of the sample may reach the account alive, and neither pad may be removed.
    const bad: string[] = []
    const push = remote.push
    remote.push = async (rows) => {
      for (const r of rows) {
        if (!(r.id in theirs) && r.deletedAt === null) bad.push(`pushed ${r.text}`)
        if ((r.id === today || r.id === later) && r.deletedAt !== null) bad.push(`removed ${r.text}`)
      }
      return push(rows)
    }

    configureLocalStore(createMemoryStore())
    await loadPad() // seeds the sample, with a Today and a Later of its own
    startSync(remote, { pageSize: 2 })
    await new Promise((r) => setTimeout(r, 120))

    const all = usePad.getState().all
    expect(bad).toEqual([])
    expect(findFixedPad(all, 'Today')!.id).toBe(today)
    expect(findFixedPad(all, 'Later')!.id).toBe(later)
    expect(listPads(all)).toHaveLength(2)
    expect(shape(scopePad(all, today))).toBe('t3\nt2\nt1')
    expect(shape(scopePad(all, null))).toBe('inbox one\ninbox two')
    expect(Object.values(all).filter((r) => r.deletedAt === null && r.due === '2099-01-01').map((r) => [r.text, r.parentId === later]).sort()).toEqual([['out one', true], ['out two', true]])
    expect(remote.rows.get(today)!.row.deletedAt).toBeNull()
    expect(remote.rows.get(later)!.row.deletedAt).toBeNull()
    stopSync()
  })

  it('a line typed under the sample`s Today is kept when the sample goes', async () => {
    const remote = createFakeRemote()
    configureLocalStore(createMemoryStore())
    await loadPad()
    const seedToday = findFixedPad(usePad.getState().all, 'Today')!.id
    apply((rows, ctx) => insertAt(rows, ctx, { parentId: seedToday, afterId: null }, 'mine, typed signed out').rows)
    const ctx = testCtx()
    await remote.push(Object.values(settleFixedPads(pad('My real pad', ctx), ctx)))
    startSync(remote)
    await new Promise((r) => setTimeout(r, 120))
    const all = usePad.getState().all
    expect(listPads(all).map((p) => p.text).sort()).toEqual(['Later', 'Today'])
    expect(shape(scopePad(all, findFixedPad(all, 'Today')!.id))).toBe('mine, typed signed out')
    expect(shape(scopePad(all, null))).toBe('My real pad')
    stopSync()
  })

  it('refresh resolves at once with no engine, and after a full sync with one', async () => {
    configureLocalStore(createMemoryStore())
    await expect(refresh()).resolves.toBeUndefined()
    const remote = createFakeRemote()
    configureLocalStore(createMemoryStore(Object.values(pad('mine'))))
    await loadPad()
    startSync(remote)
    await flush()
    const mine = idOf(usePad.getState().rows, 'mine')
    cmdSetText(mine, 'pulled down')
    await flush()
    // No waiting on the 800ms debounce: refresh pushes right away.
    await refresh()
    expect(remote.rows.get(mine)!.row.text).toBe('pulled down')
    expect(usePad.getState().sync).toMatchObject({ state: 'idle', pending: 0 })
    stopSync()
  })

  it('apply still works with no engine attached', () => {
    configureLocalStore(createMemoryStore())
    expect(() => apply((rows, ctx) => insertAt(rows, ctx, { parentId: null, afterId: null }, 'x').rows)).not.toThrow()
  })
})

describe('the sync status line', () => {
  const ok = { state: 'idle' as const, pending: 0, lastSyncAt: null, error: null }
  it('says what is happening in one line', () => {
    expect(syncLine(null)).toBe('Syncing…')
    expect(syncLine({ ...ok, state: 'syncing' })).toBe('Syncing…')
    expect(syncLine({ ...ok, state: 'error', error: 'denied' })).toBe('Sync failed: denied.')
    expect(syncLine({ ...ok, state: 'error' })).toBe('Sync failed: unknown error.')
    expect(syncLine({ ...ok, pending: 1 })).toBe('1 change waiting.')
    expect(syncLine({ ...ok, pending: 3 })).toBe('3 changes waiting.')
    expect(syncLine(ok)).toBe('Synced.')
    expect(syncLine({ ...ok, lastSyncAt: '2026-11-01T09:05:00' })).toMatch(/^Synced .*9:05.*\.$/)
  })
  it('offline wins over everything else', () => {
    expect(syncLine({ ...ok, pending: 2 }, false)).toBe('Offline. 2 changes waiting.')
    expect(syncLine({ ...ok, state: 'error', error: 'x' }, false)).toBe('Offline. Changes will sync when you are back.')
    expect(syncLine(null, false)).toBe('Offline. Changes will sync when you are back.')
  })
})
