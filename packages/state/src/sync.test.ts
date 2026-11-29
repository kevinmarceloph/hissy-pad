import { beforeEach, describe, expect, it } from 'vitest'
import { boomerang, createFakeRemote, createMemoryStore, createPad, listPads, pad, scopePad, shape, idOf, insertAt, testCtx } from '@hissypad/core'
import { apply, configureLocalStore, dayNow, loadPad, openToday, todayShown, usePad } from './store'
import { refresh, startSync, stopSync, syncLine } from './sync'
import { cmdSetText } from './commands'

async function flush(n = 30) {
  for (let i = 0; i < n; i++) await Promise.resolve()
}

describe('sync wiring', () => {
  beforeEach(() => {
    stopSync()
    usePad.setState({ all: {}, rows: {}, padId: null, dayId: null, partId: null, load: 'loading', storageError: null, editing: null, selection: [], anchorId: null, focusId: null, past: [], future: [], session: null, sync: null })
  })

  it('pushes local edits and merges remote rows into the store', async () => {
    const remote = createFakeRemote()
    configureLocalStore(createMemoryStore(Object.values(pad('mine'))))
    await loadPad()
    startSync(remote)
    await flush()
    // Rows loaded from the store are clean, and the load makes no row (Today is no pad): nothing goes up.
    expect([...remote.rows.values()].map((r) => r.row.text).sort()).toEqual([])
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
  // under deleted pads, and the lines that were out lost their days. (Today and Later were
  // pads then. The account here still has its Today pad row, from before Today was a view.)
  it('a device on the sample signs in: the account`s pads, its old Today`s lines and the lines that are out come through whole', async () => {
    const ctx = testCtx()
    let theirs = pad('inbox one\ninbox two', ctx)
    const made = createPad(theirs, ctx, 'Today')
    const today = made.padId
    const pads = createPad(made.rows, ctx, 'Work')
    const work = pads.padId
    theirs = pads.rows
    for (const text of ['t1', 't2', 't3']) theirs = insertAt(theirs, ctx, { parentId: today, afterId: null }, text).rows
    theirs = insertAt(theirs, ctx, { parentId: work, afterId: null }, 'w1').rows
    for (const text of ['out one', 'out two']) theirs = insertAt(theirs, ctx, { parentId: null, afterId: null }, text).rows
    theirs = boomerang(theirs, ctx, [idOf(theirs, 'out one'), idOf(theirs, 'out two')], '2099-01-01')
    const remote = createFakeRemote()
    // The pads first, the way the oldest rows of an account come first.
    await remote.push([theirs[today]!, theirs[work]!])
    await remote.push(Object.values(theirs))

    // No row of the sample may reach the account alive, and no pad row may be removed.
    const bad: string[] = []
    const push = remote.push
    remote.push = async (rows) => {
      for (const r of rows) {
        if (!(r.id in theirs) && r.deletedAt === null) bad.push(`pushed ${r.text}`)
        if ((r.id === today || r.id === work) && r.deletedAt !== null) bad.push(`removed ${r.text}`)
      }
      return push(rows)
    }

    configureLocalStore(createMemoryStore())
    await loadPad() // seeds the sample
    startSync(remote, { pageSize: 2 })
    await new Promise((r) => setTimeout(r, 120))

    const all = usePad.getState().all
    const day = dayNow().day
    expect(bad).toEqual([])
    // Work is the one pad. The old Today row is kept, out of sight and empty.
    expect(listPads(all).map((p) => p.id)).toEqual([work])
    expect(shape(scopePad(all, work))).toBe('w1')
    expect(all[today]).toMatchObject({ pad: true, deletedAt: null })
    expect(Object.values(all).some((r) => r.parentId === today && r.deletedAt === null)).toBe(false)
    // Its lines are on top of the Inbox, in their order, given to today.
    expect(shape(scopePad(all, null))).toBe('t3\nt2\nt1\ninbox one\ninbox two')
    expect(['t1', 't2', 't3'].map((t) => all[idOf(all, t)]!.slot)).toEqual([day, day, day])
    expect(Object.values(all).filter((r) => r.deletedAt === null && r.due === '2099-01-01').map((r) => [r.text, r.parentId === null]).sort()).toEqual([['out one', true], ['out two', true]])
    expect(remote.rows.get(today)!.row.deletedAt).toBeNull()
    stopSync()
  })

  it('a line typed into Today on the sample is kept when the sample goes', async () => {
    const remote = createFakeRemote()
    configureLocalStore(createMemoryStore())
    await loadPad()
    // The sample has nothing for today: the line goes to the top of the Inbox, given to the day.
    openToday()
    apply((rows, ctx) => insertAt(rows, ctx, { parentId: null, afterId: null }, 'mine, typed signed out').rows)
    const ctx = testCtx()
    await remote.push(Object.values(pad('My real pad', ctx)))
    startSync(remote)
    await new Promise((r) => setTimeout(r, 120))
    const all = usePad.getState().all
    expect(listPads(all)).toEqual([])
    expect(shape(scopePad(all, null)).split('\n').sort()).toEqual(['My real pad', 'mine, typed signed out'])
    expect(all[idOf(all, 'mine, typed signed out')]).toMatchObject({ parentId: null, slot: dayNow().day })
    // The Today view is still open, and holds it.
    expect(todayShown()).toBe(true)
    expect(shape(usePad.getState().rows)).toBe('mine, typed signed out')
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
