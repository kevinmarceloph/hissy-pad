import { beforeEach, describe, expect, it } from 'vitest'
import { boomerang, createFakeRemote, createMemoryStore, createPad, CURSOR_KEY, EPOCH_KEY, PULL_EPOCH, remove, setDone, listPads, pad, scopePad, shape, idOf, insertAt, testCtx } from '@hissypad/core'
import { apply, configureLocalStore, dayNow, getLocalStore, loadPad, openToday, SEED_KEY, todayShown, usePad } from './store'
import { cmdFullRefresh, hasJoined, JOINED_KEY, joiningCount, planRead, refresh, startSync, stopSync, syncLine } from './sync'
import { setSyncPlan } from './billing'
import { redo, undo } from './history'
import { tableShape } from './testing'
import { cmdSetText } from './commands'

async function flush(n = 30) {
  for (let i = 0; i < n; i++) await Promise.resolve()
}

describe('sync wiring', () => {
  beforeEach(() => {
    stopSync()
    usePad.setState({ all: {}, rows: {}, padId: null, dayId: null, partId: null, load: 'loading', storageError: null, editing: null, selection: [], anchorId: null, focusId: null, past: [], future: [], session: null, sync: null, joining: false })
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

  // 2026-12-24: two Macs showed pads without the icons the server had had for two weeks. They
  // had pulled those rows with a build from before the columns; every build since that read
  // everything again had also learned a column, so the load wrote every row back as dirty and
  // the re-read left them all alone.
  it('a build that learns a column still takes what the re-read finds', async () => {
    const remote = createFakeRemote()
    const rows = pad('IGS\nline')
    const id = idOf(rows, 'IGS')
    await remote.push([{ ...rows[id]!, pad: true, icon: '🥪', color: 'olive' }, rows[idOf(rows, 'line')]!])
    // As a build from before `checkbox` stored them, the pad without its look, under the last epoch.
    const stored = Object.values(rows).map((r) => {
      const { checkbox: _, ...old } = r.id === id ? { ...r, pad: true } : r
      return old as typeof r
    })
    const local = createMemoryStore(stored)
    await local.setMeta(EPOCH_KEY, 'before')
    await local.setMeta(CURSOR_KEY, '2099-01-01T00:00:00.000Z')
    configureLocalStore(local)
    await loadPad()
    expect(await local.dirtyIds()).toEqual([])
    startSync(remote)
    await new Promise((r) => setTimeout(r, 100))
    expect(usePad.getState().all[id]).toMatchObject({ icon: '🥪', color: 'olive' })
    expect(await local.getMeta(EPOCH_KEY)).toBe(PULL_EPOCH)
    stopSync()
  })

  it('a full refresh reads the account again and keeps what was not sent', async () => {
    const remote = createFakeRemote()
    const rows = pad('IGS\nline')
    const [id, line] = [idOf(rows, 'IGS'), idOf(rows, 'line')]
    configureLocalStore(createMemoryStore(Object.values(rows).map((r) => (r.id === id ? { ...r, pad: true } : r))))
    await loadPad()
    expect(await cmdFullRefresh()).toBe('local')
    // The server has the pad's look under the stamp this device holds without it.
    await remote.push([{ ...rows[id]!, pad: true, icon: '🥪', color: 'olive' }, rows[line]!])
    await getLocalStore().setMeta(EPOCH_KEY, PULL_EPOCH)
    await getLocalStore().setMeta(CURSOR_KEY, '2099-01-01T00:00:00.000Z')
    startSync(remote)
    await new Promise((r) => setTimeout(r, 100))
    await refresh()
    expect(usePad.getState().all[id]!.icon).toBeNull()
    cmdSetText(line, 'typed here, not sent')
    expect(await cmdFullRefresh()).toBe('done')
    expect(usePad.getState().all[id]).toMatchObject({ icon: '🥪', color: 'olive' })
    expect(usePad.getState().all[line]!.text).toBe('typed here, not sent')
    expect(remote.rows.get(line)!.row.text).toBe('typed here, not sent')
    remote.pull = () => Promise.reject(new Error('offline'))
    expect(await cmdFullRefresh()).toBe('failed')
    stopSync()
  })

  // 2026-12-24: two devices apart, Y put under X on one and X under Y on the other. The device
  // that merged the second move walked up X, Y, X, Y and never answered again, nor when reopened.
  it('a move here and the opposite move elsewhere leave no line under itself', async () => {
    const remote = createFakeRemote()
    const rows = pad('x\ny\nz')
    configureLocalStore(createMemoryStore(Object.values(rows)))
    await loadPad()
    const [x, y] = [idOf(rows, 'x'), idOf(rows, 'y')]
    // Here: x goes under y, not sent yet. Elsewhere, a little before: y went under x.
    apply((r, ctx) => ({ ...r, [x]: { ...r[x]!, parentId: y, updatedAt: ctx.now() } }), { label: 'move' })
    await remote.push([{ ...rows[y]!, parentId: x, updatedAt: new Date(Date.parse(usePad.getState().all[x]!.updatedAt) - 1000).toISOString() }])
    await flush()
    startSync(remote)
    await new Promise((r) => setTimeout(r, 100))
    const all = usePad.getState().all
    // The move made last is the one taken back: x is at the root again, y under it.
    expect(all[x]!.parentId).toBeNull()
    expect(all[y]!.parentId).toBe(x)
    expect(tableShape()).toBe('x\n  y\nz')
    // It is an edit of this device: sent, so every device has the same outline.
    await new Promise((r) => setTimeout(r, 900))
    expect(remote.rows.get(x)!.row.parentId).toBeNull()
    expect(remote.rows.get(y)!.row.parentId).toBe(x)
    expect(usePad.getState().sync).toMatchObject({ state: 'idle', pending: 0 })
    stopSync()
  })

  it('a device that stored a loop opens without it, and an undo over another device\'s move makes none', async () => {
    const rows = pad('x\ny')
    const [x, y] = [idOf(rows, 'x'), idOf(rows, 'y')]
    const mem = createMemoryStore([{ ...rows[x]!, parentId: y, updatedAt: '2026-12-24T02:00:00.000Z' }, { ...rows[y]!, parentId: x, updatedAt: '2026-12-24T01:00:00.000Z' }])
    configureLocalStore(mem)
    await loadPad()
    expect(tableShape()).toBe('x\n  y')
    await flush()
    expect(await mem.dirtyIds()).toEqual([x])

    // x is moved under y here and the move undone and redone, while y came under x from elsewhere.
    configureLocalStore(createMemoryStore(Object.values(rows)))
    usePad.setState({ load: 'loading', past: [], future: [] })
    await loadPad()
    apply((r, ctx) => ({ ...r, [x]: { ...r[x]!, parentId: y, updatedAt: ctx.now() } }), { label: 'move' })
    undo()
    usePad.setState({ all: { ...usePad.getState().all, [y]: { ...usePad.getState().all[y]!, parentId: x } } })
    redo()
    expect(tableShape()).toBe('x\n  y')
  })

  it('a lapsed account sends nothing until it is paid for, and still reads', async () => {
    const lapsed = { state: 'lapsed' as const, until: null, ends: null, late: false }
    const remote = createFakeRemote()
    configureLocalStore(createMemoryStore(Object.values(pad('mine'))))
    await loadPad()
    setSyncPlan(lapsed)
    startSync(remote)
    await flush()
    const mine = idOf(usePad.getState().rows, 'mine')
    cmdSetText(mine, 'mine, edited')
    const other = insertAt({}, { now: () => new Date(Date.now() + 5000).toISOString(), newId: () => 'other-1' }, { parentId: null, afterId: null }, 'theirs')
    await remote.push(Object.values(other.rows))
    await new Promise((r) => setTimeout(r, 900))
    expect(remote.rows.has(mine)).toBe(false)
    expect(shape(usePad.getState().rows)).toContain('theirs')
    expect(usePad.getState().sync).toMatchObject({ state: 'idle', pending: 1 })
    expect(syncLine(usePad.getState().sync, true, true)).toBe('Sync is paused: your free days are over. 1 change waiting.')

    planRead({ ...lapsed, state: 'active' })
    await new Promise((r) => setTimeout(r, 900))
    expect(remote.rows.get(mine)!.row.text).toBe('mine, edited')
    expect(usePad.getState().sync).toMatchObject({ state: 'idle', pending: 0 })
    stopSync()
    setSyncPlan(null)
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

    // No row of the sample may reach the account, alive or deleted, and no pad row may be removed.
    const bad: string[] = []
    const push = remote.push
    remote.push = async (rows) => {
      for (const r of rows) {
        if (!(r.id in theirs)) bad.push(`pushed ${r.text}`)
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

  // Kevin, 2026-12-12: the sample was removed as deleted lines, and those were pushed: the
  // account had "Cross a line out…" and the rest in its Deleted and its history.
  it('the sample is forgotten, not deleted: nothing of it reaches the account or stays on the device', async () => {
    const remote = createFakeRemote()
    const mem = createMemoryStore()
    configureLocalStore(mem)
    await loadPad() // seeds the sample
    const before = usePad.getState().all
    const sample = new Set(Object.keys(before))
    // Tried out, as the sample asks: one line crossed out, one deleted. One reworded, one typed.
    apply((rows, ctx) => setDone(rows, ctx, [idOf(rows, 'Eggs')], true))
    apply((rows, ctx) => remove(rows, ctx, [idOf(rows, 'Kitchen towels')], true))
    cmdSetText(idOf(before, 'Oat milk'), 'Oat milk, the barista one')
    apply((rows, ctx) => insertAt(rows, ctx, { parentId: null, afterId: null }, 'typed signed out').rows)
    await flush()
    const theirs = insertAt({}, { now: () => new Date(Date.now() + 5000).toISOString(), newId: () => 'theirs-1' }, { parentId: null, afterId: null }, 'My real pad')
    await remote.push(Object.values(theirs.rows))
    const pushed: string[] = []
    const push = remote.push
    remote.push = async (rows) => {
      pushed.push(...rows.map((r) => r.text))
      return push(rows)
    }
    startSync(remote)
    await new Promise((r) => setTimeout(r, 120))
    // The reworded line, the heading that holds it, and the typed one go up. Nothing else.
    expect(pushed.sort()).toEqual(['Groceries', 'Oat milk, the barista one', 'typed signed out'])
    const all = usePad.getState().all
    expect(Object.values(all).map((r) => r.text).sort()).toEqual(['Groceries', 'My real pad', 'Oat milk, the barista one', 'typed signed out'])
    expect([...mem.rows.keys()].filter((id) => sample.has(id)).map((id) => mem.rows.get(id)!.text).sort()).toEqual(['Groceries', 'Oat milk, the barista one'])
    expect(await mem.dirtyIds()).toEqual([])
    // No undo step brings a sample line back as a line of the account.
    undo()
    await new Promise((r) => setTimeout(r, 950))
    expect(Object.values(usePad.getState().all).some((r) => r.text === 'Eggs' || r.text === 'Kitchen towels')).toBe(false)
    expect([...remote.rows.values()].some((r) => r.row.text === 'Eggs')).toBe(false)
    stopSync()
  })

  it('a new account keeps the sample, and it is the account`s from then on', async () => {
    const remote = createFakeRemote()
    const mem = createMemoryStore()
    configureLocalStore(mem)
    await loadPad()
    usePad.setState({ joining: true })
    startSync(remote, { join: 'u1' })
    await new Promise((r) => setTimeout(r, 80))
    expect(usePad.getState().joining).toBe(false)
    expect([...remote.rows.values()].some((r) => r.row.text === 'Welcome to HissyPad')).toBe(true)
    expect(await mem.getMeta(SEED_KEY)).toBe('')
    // Another device writes: the sample is not taken away here.
    const other = insertAt({}, { now: () => new Date(Date.now() + 5000).toISOString(), newId: () => 'other-1' }, { parentId: null, afterId: null }, 'theirs')
    await remote.push(Object.values(other.rows))
    await new Promise((r) => setTimeout(r, 950))
    const s = shape(usePad.getState().rows)
    expect(s).toContain('theirs')
    expect(s).toContain('Welcome to HissyPad')
    stopSync()
  })

  it('a sign-in is joining until the first sync is through, and stays so while it fails', async () => {
    const remote = createFakeRemote()
    await remote.push(Object.values(pad('My real pad', testCtx())))
    const mem = createMemoryStore()
    configureLocalStore(mem)
    await loadPad()
    expect(await hasJoined('u1')).toBe(false)
    const pull = remote.pull
    remote.pull = async () => { throw new Error('offline') }
    usePad.setState({ joining: true })
    startSync(remote, { join: 'u1' })
    await new Promise((r) => setTimeout(r, 50))
    expect(usePad.getState()).toMatchObject({ joining: true, sync: { state: 'error', error: 'offline' } })
    expect(await mem.getMeta(JOINED_KEY)).toBeNull()
    remote.pull = pull
    await refresh()
    await new Promise((r) => setTimeout(r, 50))
    expect(usePad.getState().joining).toBe(false)
    expect(usePad.getState().pulled).toBe(1) // what the screen counted on the way
    expect(shape(usePad.getState().rows)).toBe('My real pad')
    expect(await hasJoined('u1')).toBe(true)
    expect(await hasJoined('u2')).toBe(false)
    stopSync()
  })

  it('a device signed in by a build from before has joined: it has a cursor', async () => {
    const mem = createMemoryStore(Object.values(pad('mine')))
    configureLocalStore(mem)
    await mem.setMeta(CURSOR_KEY, '2026-12-01T00:00:00.000Z')
    expect(getLocalStore()).toBe(mem)
    expect(await hasJoined('u1')).toBe(true)
    expect(await mem.getMeta(JOINED_KEY)).toBe('u1')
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
  it('an account whose free days are over is told so, with what waits', () => {
    expect(syncLine({ ...ok, pending: 2 }, true, true)).toBe('Sync is paused: your free days are over. 2 changes waiting.')
    expect(syncLine(ok, false, true)).toBe('Sync is paused: your free days are over.')
  })
})

describe('the first sync`s count', () => {
  it('says how many items are in, and nothing before the first page', () => {
    expect(joiningCount(0)).toBe('')
    expect(joiningCount(1)).toBe('1 item so far')
    expect(joiningCount(12500)).toBe('12,500 items so far')
  })
})
