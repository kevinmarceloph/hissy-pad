import { describe, expect, it } from 'vitest'
import { createClock } from '../clock'
import { buildIndex, flatten } from '../tree'
import { insertAt, insertAfter, remove, setSlot, setText } from '../ops'
import type { NodeRow, OpCtx, Rows } from '../types'
import { changedRows, createMemoryStore } from './store'
import { createSyncEngine, EPOCH_KEY, PULL_EPOCH, type SyncStatus } from './engine'
import { createFakeRemote } from './fakeRemote'

// A simulated device: its own clock, local store, in-memory rows and engine, sharing one
// fake remote with the others. `edit` runs a core op and persists like the web store does.
function device(name: string, remote: ReturnType<typeof createFakeRemote>, wall: { ms: number }) {
  const clock = createClock(() => wall.ms)
  let n = 0
  const ctx: OpCtx = { now: () => clock.tick(), newId: () => `${name}-${++n}` }
  const local = createMemoryStore()
  let rows: Rows = {}
  const statuses: SyncStatus[] = []
  const engine = createSyncEngine({
    local,
    remote,
    clock,
    getRows: () => rows,
    applyRemote: (incoming) => {
      const next: Record<string, NodeRow> = { ...rows }
      for (const r of incoming) next[r.id] = r
      rows = next
    },
    onStatus: (s) => statuses.push(s),
    pageSize: 3,
    cursorSlackMs: 0,
  })
  async function edit(fn: (rows: Rows, ctx: OpCtx) => Rows) {
    const next = fn(rows, ctx)
    await local.upsertMany(changedRows(rows, next), { dirty: true })
    rows = next
  }
  const texts = () => flatten(buildIndex(rows), false).map((r) => '  '.repeat(r.depth) + rows[r.id]!.text).join('\n')
  // Puts rows straight into memory, as a load from storage would.
  const set = (patch: Rows) => { rows = { ...rows, ...patch } }
  return { name, ctx, local, engine, edit, set, texts, get rows() { return rows }, statuses }
}

describe('sync engine', () => {
  it('moves rows from one device to another', async () => {
    const remote = createFakeRemote()
    const wall = { ms: 1_000_000 }
    const a = device('a', remote, wall)
    const b = device('b', remote, wall)
    await a.edit((r, c) => insertAt(r, c, { parentId: null, afterId: null }, 'hello').rows)
    await a.edit((r, c) => insertAt(r, c, { parentId: null, afterId: null }, 'top').rows)
    await a.engine.sync()
    expect(await a.local.dirtyIds()).toEqual([])
    await b.engine.sync()
    expect(b.texts()).toBe('top\nhello')
    expect(a.engine.status()).toMatchObject({ state: 'idle', pending: 0 })
  })

  it('merges edits to different rows from two offline devices', async () => {
    const remote = createFakeRemote()
    const wall = { ms: 1_000_000 }
    const a = device('a', remote, wall)
    const b = device('b', remote, wall)
    await a.edit((r, c) => insertAt(r, c, { parentId: null, afterId: null }, 'one').rows)
    await a.edit((r, c) => insertAfter(r, c, 'a-1', 'two').rows)
    await a.engine.sync()
    await b.engine.sync()
    wall.ms += 1000
    await a.edit((r, c) => setText(r, c, 'a-1', 'one (A)'))
    await b.edit((r, c) => setText(r, c, 'a-2', 'two (B)'))
    await a.engine.sync()
    await b.engine.sync()
    await a.engine.sync()
    expect(a.texts()).toBe('one (A)\ntwo (B)')
    expect(b.texts()).toBe('one (A)\ntwo (B)')
  })

  it('same row edited on both: the later updated_at wins everywhere', async () => {
    const remote = createFakeRemote()
    const wall = { ms: 1_000_000 }
    const a = device('a', remote, wall)
    const b = device('b', remote, wall)
    await a.edit((r, c) => insertAt(r, c, { parentId: null, afterId: null }, 'x').rows)
    await a.engine.sync()
    await b.engine.sync()
    wall.ms += 1000
    await a.edit((r, c) => setText(r, c, 'a-1', 'from A'))
    wall.ms += 1000
    await b.edit((r, c) => setText(r, c, 'a-1', 'from B, later'))
    // A pushes first, B second; B's is newer so the server keeps B's. Then A pulls it.
    await a.engine.sync()
    await b.engine.sync()
    await a.engine.sync()
    expect(a.texts()).toBe('from B, later')
    expect(b.texts()).toBe('from B, later')
    expect(remote.rows.get('a-1')!.row.text).toBe('from B, later')
  })

  it('a local edit that is newer than the pulled row is kept and pushed next', async () => {
    const remote = createFakeRemote()
    const wall = { ms: 1_000_000 }
    const a = device('a', remote, wall)
    const b = device('b', remote, wall)
    await a.edit((r, c) => insertAt(r, c, { parentId: null, afterId: null }, 'x').rows)
    await a.engine.sync()
    await b.engine.sync()
    wall.ms += 1000
    await b.edit((r, c) => setText(r, c, 'a-1', 'B older'))
    await b.engine.sync()
    wall.ms += 1000
    await a.edit((r, c) => setText(r, c, 'a-1', 'A newer'))
    await a.engine.sync() // push A newer, pull B older (skipped: older)
    expect(a.texts()).toBe('A newer')
    await b.engine.sync()
    expect(b.texts()).toBe('A newer')
  })

  it('delete on one device, child added on another: the child survives at the root', async () => {
    const remote = createFakeRemote()
    const wall = { ms: 1_000_000 }
    const a = device('a', remote, wall)
    const b = device('b', remote, wall)
    await a.edit((r, c) => insertAt(r, c, { parentId: null, afterId: null }, 'parent').rows)
    await a.engine.sync()
    await b.engine.sync()
    wall.ms += 1000
    await b.edit((r, c) => insertAt(r, c, { parentId: 'a-1', afterId: null }, 'child').rows)
    await a.edit((r, c) => remove(r, c, ['a-1']))
    await a.engine.sync()
    await b.engine.sync()
    await a.engine.sync()
    expect(a.texts()).toBe('child')
    expect(b.texts()).toBe('child')
  })

  it('tombstones travel like any row', async () => {
    const remote = createFakeRemote()
    const wall = { ms: 1_000_000 }
    const a = device('a', remote, wall)
    const b = device('b', remote, wall)
    await a.edit((r, c) => insertAt(r, c, { parentId: null, afterId: null }, 'gone soon').rows)
    await a.engine.sync()
    await b.engine.sync()
    wall.ms += 1000
    await b.edit((r, c) => remove(r, c, ['a-1']))
    await b.engine.sync()
    await a.engine.sync()
    expect(a.texts()).toBe('')
    expect(a.rows['a-1']!.deletedAt).not.toBeNull()
  })

  it('a failed push keeps rows dirty and reports an error; the next sync recovers', async () => {
    const remote = createFakeRemote()
    const wall = { ms: 1_000_000 }
    const a = device('a', remote, wall)
    await a.edit((r, c) => insertAt(r, c, { parentId: null, afterId: null }, 'x').rows)
    remote.failNextPush(new Error('network down'))
    await a.engine.sync()
    expect(a.engine.status()).toMatchObject({ state: 'error', error: 'network down', pending: 1 })
    expect(await a.local.dirtyIds()).toEqual(['a-1'])
    await a.engine.sync()
    expect(a.engine.status()).toMatchObject({ state: 'idle', pending: 0 })
    expect(remote.rows.has('a-1')).toBe(true)
  })

  it('an edit made while a push is in flight stays dirty', async () => {
    const remote = createFakeRemote()
    const wall = { ms: 1_000_000 }
    const a = device('a', remote, wall)
    await a.edit((r, c) => insertAt(r, c, { parentId: null, afterId: null }, 'v1').rows)
    const release = remote.holdNextPush()
    const p = a.engine.sync()
    // The pull comes first; wait until the push has taken its rows.
    while (remote.pushes === 0) await Promise.resolve()
    wall.ms += 1000
    await a.edit((r, c) => setText(r, c, 'a-1', 'v2'))
    release()
    await p
    expect(await a.local.dirtyIds()).toEqual(['a-1'])
    await a.engine.sync()
    expect(remote.rows.get('a-1')!.row.text).toBe('v2')
    expect(await a.local.dirtyIds()).toEqual([])
  })

  it('pulls in pages and advances the cursor', async () => {
    const remote = createFakeRemote()
    const wall = { ms: 1_000_000 }
    const a = device('a', remote, wall)
    const b = device('b', remote, wall)
    for (let i = 0; i < 8; i++) await a.edit((r, c) => insertAt(r, c, { parentId: null, afterId: null }, `n${i}`).rows)
    await a.engine.sync()
    await b.engine.sync()
    expect(Object.keys(b.rows)).toHaveLength(8)
    const cursor = await b.local.getMeta('sync.cursor')
    expect(cursor).not.toBeNull()
    // Nothing new: a second pull accepts nothing and keeps the cursor.
    await b.engine.sync()
    expect(await b.local.getMeta('sync.cursor')).toBe(cursor)
  })

  it('hands over a pull whole, and nothing of one that failed half way', async () => {
    const remote = createFakeRemote()
    const wall = { ms: 1_000_000 }
    const a = device('a', remote, wall)
    for (let i = 0; i < 8; i++) await a.edit((r, c) => insertAt(r, c, { parentId: null, afterId: null }, `n${i}`).rows)
    await a.engine.sync()

    // Device b reads in pages of 3; the third page fails.
    const clock = createClock(() => wall.ms)
    const local = createMemoryStore()
    const handed: number[] = []
    let pulls = 0
    let fail = true
    const flaky = { ...remote, pull: async (since: string | null, limit: number) => {
      if (++pulls === 3 && fail) throw new Error('offline')
      return remote.pull(since, limit)
    } }
    const b = createSyncEngine({ local, remote: flaky, clock, getRows: () => ({}), applyRemote: (rows) => void handed.push(rows.length), pageSize: 3, cursorSlackMs: 0 })
    await b.sync()
    expect(b.status().state).toBe('error')
    expect(handed).toEqual([])
    expect(await local.getAll()).toEqual([])
    expect(await local.getMeta('sync.cursor')).toBeNull()

    fail = false
    await b.sync()
    expect(handed).toEqual([8])
    expect(await local.getAll()).toHaveLength(8)
  })

  it('pulls before it pushes: what this device holds goes up after it has seen the account', async () => {
    const remote = createFakeRemote()
    const wall = { ms: 1_000_000 }
    const a = device('a', remote, wall)
    const b = device('b', remote, wall)
    await a.edit((r, c) => insertAt(r, c, { parentId: null, afterId: null }, 'the account`s').rows)
    await a.engine.sync()
    await b.edit((r, c) => insertAt(r, c, { parentId: null, afterId: null }, 'made here').rows)
    const seen: string[] = []
    const push = remote.push
    remote.push = async (rows) => {
      seen.push(b.texts())
      return push(rows)
    }
    await b.engine.sync()
    expect(seen).toHaveLength(1)
    expect(seen[0]).toContain('the account`s')
  })

  it('a realtime nudge schedules a sync, and overlapping requests run once more at most', async () => {
    const remote = createFakeRemote()
    const wall = { ms: 1_000_000 }
    const a = device('a', remote, wall)
    const b = device('b', remote, wall)
    const timers: (() => void)[] = []
    const engineB = createSyncEngine({
      local: b.local,
      remote,
      clock: createClock(() => wall.ms),
      getRows: () => b.rows,
      applyRemote: () => {},
      setTimeout: (fn) => { timers.push(fn); return timers.length },
      clearTimeout: () => {},
    })
    engineB.start()
    await a.edit((r, c) => insertAt(r, c, { parentId: null, afterId: null }, 'ping').rows)
    await a.engine.sync() // the fake remote nudges subscribers on a real change
    expect(timers.length).toBeGreaterThan(0)
    for (const t of timers.splice(0)) t()
    for (let i = 0; i < 20; i++) await Promise.resolve()
    expect((await b.local.getAll()).some((r) => r.text === 'ping')).toBe(true)
    engineB.stop()
  })
})

describe('normalizeRow / toWire', () => {
  it('fills columns an older build never wrote', async () => {
    const { normalizeRow } = await import('../types')
    const { toWire } = await import('./wire')
    const old = { id: 'x', parentId: null, rank: 'a0', text: 't', done: false, collapsed: false, updatedAt: '2026-10-28T00:00:00.000Z', deletedAt: null } as unknown as NodeRow
    expect(normalizeRow(old).numbered).toBe(false)
    expect(toWire(old).numbered).toBe(false)
    expect(normalizeRow(old).header).toBe(false)
    expect(toWire(old).header).toBe(false)
    expect(normalizeRow(old).doneAt).toBeNull()
    expect(toWire(old).done_at).toBeNull()
  })

  it('takes the server`s row over a clean local copy of the same age that differs', async () => {
    const remote = createFakeRemote()
    const wall = { ms: 1_000_000 }
    const a = device('a', remote, wall)
    const b = device('b', remote, wall)
    await a.edit((r, c) => insertAt(r, c, { parentId: null, afterId: null }, 'call the bank').rows)
    await a.edit((r, c) => setSlot(r, c, Object.keys(r), '2026-11-23T15'))
    await a.engine.sync()
    await b.engine.sync()
    const id = Object.keys(b.rows)[0]!
    expect(b.rows[id]!.slot).toBe('2026-11-23T15')

    // What a build from before the column did: it kept the row without its slot, clean.
    const old = { ...b.rows[id]!, slot: null }
    await b.local.upsertMany([old], { dirty: false })
    b.set({ [id]: old })
    // Its cursor is past the row, so an ordinary pull never sees it again.
    await b.engine.sync()
    expect(b.rows[id]!.slot).toBeNull()

    // A build under a new pull epoch reads everything once more and takes the server's row.
    await b.local.setMeta(EPOCH_KEY, 'before')
    await b.engine.sync()
    expect(b.rows[id]!.slot).toBe('2026-11-23T15')
    expect(await b.local.getMeta(EPOCH_KEY)).toBe(PULL_EPOCH)
    expect(await b.local.dirtyIds()).toEqual([])
  })

  it('keeps a local edit of the same age that is still waiting to be pushed', async () => {
    const remote = createFakeRemote()
    const wall = { ms: 1_000_000 }
    const a = device('a', remote, wall)
    const b = device('b', remote, wall)
    await a.edit((r, c) => insertAt(r, c, { parentId: null, afterId: null }, 'one').rows)
    await a.engine.sync()
    await b.engine.sync()
    const id = Object.keys(b.rows)[0]!
    const mine = { ...b.rows[id]!, text: 'mine' }
    await b.local.upsertMany([mine], { dirty: true })
    b.set({ [id]: mine })
    await b.local.setMeta(EPOCH_KEY, 'before')
    remote.failNextPush(new Error('offline'))
    await b.engine.sync()
    expect(b.rows[id]!.text).toBe('mine')
  })
})

describe('a full refresh', () => {
  // A device whose copy of a row is wrong, of the server's age, with its cursor past it and
  // its epoch current: what a Mac held on 2026-12-24 (pads with no icon).
  async function wrongCopy(dirty: boolean) { // `dirty`: the copy still waits when it is first synced
    const remote = createFakeRemote()
    const wall = { ms: 1_000_000 }
    const a = device('a', remote, wall)
    const b = device('b', remote, wall)
    await a.edit((r, c) => insertAt(r, c, { parentId: null, afterId: null }, 'call the bank').rows)
    await a.edit((r, c) => setSlot(r, c, Object.keys(r), '2026-11-23T15'))
    await a.engine.sync()
    await b.engine.sync()
    const id = Object.keys(b.rows)[0]!
    const old = { ...b.rows[id]!, slot: null }
    await b.local.upsertMany([old], { dirty })
    b.set({ [id]: old })
    await b.engine.sync()
    return { remote, a, b, id, wall }
  }

  it('reads every row again and takes the server`s row over a copy of the same age', async () => {
    const { b, id } = await wrongCopy(false)
    expect(b.rows[id]!.slot).toBeNull()
    await b.engine.refetch()
    expect(b.rows[id]!.slot).toBe('2026-11-23T15')
    expect(b.engine.status()).toMatchObject({ state: 'idle', pending: 0 })
  })

  it('takes it over one that was still waiting too: the server would never have it', async () => {
    const { b, id } = await wrongCopy(false)
    await b.local.upsertMany([b.rows[id]!], { dirty: true })
    await b.engine.refetch()
    expect(b.rows[id]!.slot).toBe('2026-11-23T15')
    expect(await b.local.dirtyIds()).toEqual([])
  })

  it('keeps what was changed here since, and sends it', async () => {
    const { a, b, id, wall } = await wrongCopy(false)
    wall.ms += 1000
    await b.edit((r, c) => setText(r, c, id, 'call the bank today'))
    await b.engine.refetch()
    expect(b.rows[id]!.text).toBe('call the bank today')
    expect(await b.local.dirtyIds()).toEqual([])
    await a.engine.sync()
    expect(a.rows[id]!.text).toBe('call the bank today')
  })

  it('is still owed after a pull that failed, and done once after one that went through', async () => {
    const { remote, b, id } = await wrongCopy(false)
    const pull = remote.pull
    let calls = 0
    remote.pull = async (since, limit) => {
      calls++
      if (calls === 1) throw new Error('offline')
      return pull(since, limit)
    }
    await b.engine.refetch()
    expect(b.engine.status().state).toBe('error')
    expect(b.rows[id]!.slot).toBeNull()
    await b.engine.sync()
    expect(b.rows[id]!.slot).toBe('2026-11-23T15')
    // The sync after that starts from the cursor again.
    const sinces: (string | null)[] = []
    remote.pull = async (since, limit) => { sinces.push(since); return pull(since, limit) }
    await b.engine.sync()
    expect(sinces[0]).not.toBeNull()
  })
})

describe('an engine that may not push', () => {
  it('reads the account and sends nothing, and sends what waited once it may', async () => {
    const remote = createFakeRemote()
    const wall = { ms: 1_000_000 }
    const a = device('a', remote, wall)
    await a.edit((r, c) => insertAt(r, c, { parentId: null, afterId: null }, 'from a').rows)
    await a.engine.sync()

    let may = false
    const clock = createClock(() => wall.ms)
    const local = createMemoryStore()
    let rows: Rows = {}
    const engine = createSyncEngine({
      local, remote, clock, getRows: () => rows, cursorSlackMs: 0, mayPush: () => may,
      applyRemote: (incoming) => { rows = { ...rows, ...Object.fromEntries(incoming.map((r) => [r.id, r])) } },
    })
    const ctx: OpCtx = { now: () => clock.tick(), newId: () => 'b-1' }
    const next = insertAt(rows, ctx, { parentId: null, afterId: null }, 'from b').rows
    await local.upsertMany(changedRows(rows, next), { dirty: true })
    rows = next

    await engine.sync()
    expect(Object.values(rows).map((r) => r.text).sort()).toEqual(['from a', 'from b'])
    expect(engine.status()).toMatchObject({ state: 'idle', pending: 1, error: null })
    await a.engine.sync()
    expect(a.texts()).toBe('from a')

    may = true
    await engine.sync()
    expect(engine.status()).toMatchObject({ state: 'idle', pending: 0 })
    await a.engine.sync()
    expect(a.texts().split('\n').sort()).toEqual(['from a', 'from b'])
  })
})
