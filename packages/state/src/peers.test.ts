import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createFakeRemote, createMemoryStore, idOf, insertAt, pad, shape } from '@hissypad/core'
import { createMemoryBackend } from '@hissypad/core/hours'
import { configureLocalStore, getLocalStore, loadPad, usePad } from './store'
import { cmdSetText } from './commands'
import { bindAuth, cmdFullRefresh, forceSync, startSync, stopSync } from './sync'
import { setUpdater } from './floor'
import { configurePeers, receivePeer, sharedHours, sharedLocal, type PeerMessage } from './peers'

async function flush(n = 40) {
  for (let i = 0; i < n; i++) await Promise.resolve()
}
const later = (ms: number) => new Date(Date.now() + ms).toISOString()

// One window's side of it: the store is one to a page, so the other window is its messages.
describe('the other windows of this device', () => {
  let posted: PeerMessage[] = []
  let reloads = 0
  const peers = (follower = false) => configurePeers({ post: (m) => posted.push(m), follower, reload: () => reloads++ })

  beforeEach(() => {
    stopSync()
    posted = []
    reloads = 0
    peers()
    usePad.setState({ all: {}, rows: {}, padId: null, dayId: null, partId: null, load: 'loading', storageError: null, editing: null, selection: [], anchorId: null, focusId: null, past: [], future: [], session: null, sync: null, joining: false })
  })
  afterEach(() => {
    stopSync()
    configurePeers(null)
  })

  it('says what it writes, once it is written', async () => {
    configureLocalStore(sharedLocal(createMemoryStore(Object.values(pad('mine')))))
    await loadPad()
    posted = []
    const mine = idOf(usePad.getState().rows, 'mine')
    cmdSetText(mine, 'mine, edited')
    await flush()
    expect(posted).toHaveLength(1)
    expect(posted[0]).toMatchObject({ kind: 'rows', dirty: true, rows: [{ id: mine, text: 'mine, edited' }] })
    await getLocalStore().forget([mine])
    expect(posted[1]).toEqual({ kind: 'forget', ids: [mine] })
  })

  it('takes a row another window wrote into memory, and writes nothing', async () => {
    const local = createMemoryStore(Object.values(pad('mine')))
    configureLocalStore(sharedLocal(local))
    await loadPad()
    posted = []
    const theirs = insertAt({}, { now: () => later(1000), newId: () => 'theirs-1' }, { parentId: null, afterId: null }, 'theirs').rows
    receivePeer({ kind: 'rows', rows: Object.values(theirs), dirty: true })
    expect(shape(usePad.getState().rows)).toContain('theirs')
    await flush()
    // Not written again, so not said again either: the other window's write is the one in storage.
    expect(local.rows.has('theirs-1')).toBe(false)
    expect(posted).toEqual([])
  })

  it('keeps a row changed here since, and takes one of the same stamp that differs', async () => {
    configureLocalStore(createMemoryStore(Object.values(pad('mine\nother'))))
    await loadPad()
    const mine = idOf(usePad.getState().rows, 'mine')
    const before = usePad.getState().all[mine]!
    cmdSetText(mine, 'mine, edited here')
    receivePeer({ kind: 'rows', rows: [{ ...before, text: 'an older write' }], dirty: true })
    expect(usePad.getState().all[mine]!.text).toBe('mine, edited here')
    // The same stamp and other words: what the storage has now (a pull's repair).
    const other = idOf(usePad.getState().rows, 'other')
    receivePeer({ kind: 'rows', rows: [{ ...usePad.getState().all[other]!, text: 'other, repaired' }], dirty: false })
    expect(usePad.getState().all[other]!.text).toBe('other, repaired')
  })

  it('holds what arrives while it is still reading its rows', async () => {
    configureLocalStore(createMemoryStore(Object.values(pad('mine'))))
    const theirs = insertAt({}, { now: () => later(1000), newId: () => 'theirs-2' }, { parentId: null, afterId: null }, 'early').rows
    receivePeer({ kind: 'rows', rows: Object.values(theirs), dirty: true })
    expect(usePad.getState().all['theirs-2']).toBeUndefined()
    await loadPad()
    expect(shape(usePad.getState().rows)).toContain('early')
  })

  it('lets go of rows another window forgot, and of a message that is not one', async () => {
    configureLocalStore(createMemoryStore(Object.values(pad('mine\nsample'))))
    await loadPad()
    const sample = idOf(usePad.getState().rows, 'sample')
    receivePeer({ kind: 'forget', ids: [sample] })
    expect(usePad.getState().all[sample]).toBeUndefined()
    for (const junk of [null, 'rows', { kind: 'rows' }, { kind: 'rows', rows: 'no' }, { kind: 'other' }, { kind: 'rows', rows: [{ text: 'no id' }], dirty: true }]) receivePeer(junk)
    expect(shape(usePad.getState().rows)).toContain('mine')
  })

  it('the window that syncs pushes what another one wrote', async () => {
    const remote = createFakeRemote()
    const local = createMemoryStore(Object.values(pad('mine')))
    configureLocalStore(local)
    await loadPad()
    startSync(remote)
    await flush()
    // The other window's write: in the storage as waiting, then said.
    const theirs = Object.values(insertAt({}, { now: () => later(1000), newId: () => 'theirs-3' }, { parentId: null, afterId: null }, 'from the other window').rows)
    await local.upsertMany(theirs, { dirty: true })
    receivePeer({ kind: 'rows', rows: theirs, dirty: true })
    await new Promise((r) => setTimeout(r, 900))
    expect(remote.rows.get('theirs-3')!.row.text).toBe('from the other window')
    // It says how its sync stands, and answers a window that just opened.
    expect(posted.some((m) => m.kind === 'status')).toBe(true)
    posted = []
    receivePeer({ kind: 'hello' })
    expect(posted).toMatchObject([{ kind: 'status', sync: { state: 'idle' } }])
  })

  it('a window that follows runs no engine: it asks the one that syncs', async () => {
    peers(true)
    setUpdater(async () => { throw new Error('a follower looks for no update') })
    const session = { user: { id: 'u1' }, access_token: 't' }
    const client = {
      rpc: async () => ({ data: null, error: { message: 'none' } }),
      auth: { getSession: async () => ({ data: { session } }), onAuthStateChange: () => {} },
      from: () => { throw new Error('nothing may be read or written') },
      channel: () => { throw new Error('nothing may be listened to') },
    }
    const local = createMemoryStore(Object.values(pad('mine')))
    await local.setMeta('sync.joined', 'u1')
    configureLocalStore(local)
    await loadPad()
    bindAuth(client as never)
    await flush()
    await new Promise((r) => setTimeout(r, 20))
    expect(usePad.getState().session).not.toBeNull()
    expect(posted).toContainEqual({ kind: 'hello' })
    // The status is the other window's word.
    receivePeer({ kind: 'status', sync: { state: 'idle', pending: 2, lastSyncAt: null, error: null } })
    expect(usePad.getState().sync).toMatchObject({ pending: 2 })
    posted = []
    forceSync()
    expect(posted).toEqual([{ kind: 'sync' }])
    expect(await cmdFullRefresh()).toBe('done')
    expect(posted).toContainEqual({ kind: 'reread' })
    // Someone signed in or out in another window: this one starts again from what is stored.
    receivePeer({ kind: 'account' })
    expect(reloads).toBe(1)
    receivePeer({ kind: 'reload' })
    expect(reloads).toBe(2)
  })

  it('says what Hours writes too', async () => {
    const backend = sharedHours(createMemoryBackend())
    const rows = [{ table: 'settings' as const, key: 'day.start', row: { key: 'day.start', value: '6', updatedAt: 5 }, dirty: true }]
    await backend.save(rows)
    expect(posted).toEqual([{ kind: 'hours', rows }])
    expect(await backend.load()).toEqual(rows)
  })
})
