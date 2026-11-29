// The fixed tabs in the store: Today and Inbox (the root level). Later was one until
// 2026-11-29: a pad row of that name is legacy, out of sight, and what is under it goes to the root.
import { beforeEach, describe, expect, it } from 'vitest'
import { createFakeRemote, createPad, findFixedPad, insertAt, listPads, shape, testCtx, type NodeRow } from '@hissypad/core'
import { resetStore, tableShape } from './testing'
import { configureLocalStore, loadPad, openPad, PAD_KEY, usePad } from './store'
import { cmdDeletePad, cmdMovePad, cmdNewPad, cmdPadToLine, cmdRenamePad, padList } from './pads'
import { startSync, stopSync } from './sync'
import { SAMPLE_OUTLINE } from './sample'
import { createMemoryStore } from '@hissypad/core'

const all = () => usePad.getState().all
const today = () => findFixedPad(all(), 'Today')!.id

async function flush(n = 30) {
  for (let i = 0; i < n; i++) await Promise.resolve()
}

describe('fixed tabs', () => {
  beforeEach(async () => {
    stopSync()
    resetStore('A\nB\n  B1')
    await loadPad()
  })

  it('load makes Today; the root stays the Inbox and opens; none of it is an undo step', () => {
    expect(usePad.getState().padId).toBeNull()
    expect(shape(usePad.getState().rows)).toBe('A\nB\n  B1')
    expect(padList(all()).map((p) => [p.id === null ? 'root' : 'row', p.name, p.fixed])).toEqual([
      ['row', 'Today', 'Today'], ['root', 'Inbox', 'Inbox'],
    ])
    expect(usePad.getState().past).toHaveLength(0)
  })

  it('a fixed tab is not renamed, moved, folded in or archived, and its name cannot be taken', () => {
    const work = cmdNewPad('Work')
    const ideas = cmdNewPad('Ideas')
    cmdRenamePad(today(), 'Tomorrow')
    cmdRenamePad(work, 'later')
    expect(cmdMovePad(today(), 1)).toBe(false)
    expect(cmdPadToLine(today(), { padId: work, subId: null })).toBeNull()
    expect(cmdDeletePad(today())).toBe(0)
    expect(padList(all()).map((p) => p.name)).toEqual(['Today', 'Inbox', 'Work', 'Ideas'])
    // A new pad with a fixed name opens that tab instead of making a second one.
    expect(cmdNewPad(' TODAY ')).toBe(today())
    expect(usePad.getState().padId).toBe(today())
    expect(cmdNewPad('inbox')).toBe('')
    expect(usePad.getState().padId).toBeNull()
    expect(listPads(all())).toHaveLength(3)
    // The other pads reorder among themselves, after the fixed ones.
    expect(cmdMovePad(ideas, -1)).toBe(true)
    expect(cmdMovePad(ideas, -1)).toBe(false)
    expect(padList(all()).map((p) => p.name)).toEqual(['Today', 'Inbox', 'Ideas', 'Work'])
  })

  it('a device with a pad named Inbox (from the widget, or the first version of this) gets its lines in the root, and the root opens', async () => {
    const ctx = testCtx()
    let rows = createPad({}, ctx, 'Inbox').rows
    const inbox = listPads(rows)[0]!.id
    rows = insertAt(rows, ctx, { parentId: inbox, afterId: null }, 'milk').rows
    rows = insertAt(rows, ctx, { parentId: null, afterId: null }, 'old main line').rows
    const mem = createMemoryStore(Object.values(rows))
    await mem.setMeta(PAD_KEY, inbox)
    configureLocalStore(mem)
    usePad.setState({ all: {}, rows: {}, padId: null, load: 'loading', past: [], future: [] })
    await loadPad()
    expect(usePad.getState().padId).toBeNull()
    expect(shape(usePad.getState().rows)).toBe('old main line\nmilk')
    expect(padList(all()).map((p) => p.name)).toEqual(['Today', 'Inbox'])
  })

  it('a pad named Inbox that arrives by sync is folded into the root', async () => {
    const remote = createFakeRemote()
    const at = Date.now() + 1000
    const row = (r: Partial<NodeRow> & { id: string }): NodeRow => ({ parentId: null, rank: 'a0', text: '', done: false, doneAt: null, collapsed: false, numbered: false, header: false, divider: false, pad: false, deletedAt: null, updatedAt: at, ...r } as NodeRow)
    remote.rows.set('p', { row: row({ id: 'p', text: 'Inbox', pad: true, rank: 'z0' }), syncedAt: new Date(1_700_000_000_000).toISOString() })
    remote.rows.set('l', { row: row({ id: 'l', parentId: 'p', text: 'from another device' }), syncedAt: new Date(1_700_000_000_001).toISOString() })
    startSync(remote)
    await flush(60)
    expect(all().l).toMatchObject({ parentId: null })
    expect(all().p!.deletedAt).not.toBeNull()
    stopSync()
  })

  it('a first visit puts the welcome lines in the Inbox, with Today beside it', async () => {
    resetStore()
    await loadPad()
    expect(listPads(all()).map((p) => p.text)).toEqual(['Today'])
    expect(usePad.getState().padId).toBeNull()
    expect(shape(usePad.getState().rows).split('\n')[0]).toBe(SAMPLE_OUTLINE.split('\n')[0])
    openPad(today())
    expect(usePad.getState().rows).toEqual({})
  })

  it('a device with a Later pad (from before 2026-11-29) gets its lines at the root, out on a boomerang, and Later is no tab and no name to take', async () => {
    const ctx = testCtx()
    let rows = createPad({}, ctx, 'Later').rows
    const later = Object.values(rows)[0]!.id
    const out = insertAt(rows, ctx, { parentId: later, afterId: null }, 'out')
    rows = { ...out.rows, [out.newId]: { ...out.rows[out.newId]!, due: '2030-01-15' } }
    rows = insertAt(rows, ctx, { parentId: later, afterId: out.newId }, 'plain').rows
    rows = insertAt(rows, ctx, { parentId: null, afterId: null }, 'mine').rows
    const mem = createMemoryStore(Object.values(rows))
    configureLocalStore(mem)
    usePad.setState({ all: {}, rows: {}, padId: null, load: 'loading', past: [], future: [] })
    await loadPad()
    // A week from now, as a local day.
    const now = new Date()
    const at = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 7)
    const week = `${at.getFullYear()}-${String(at.getMonth() + 1).padStart(2, '0')}-${String(at.getDate()).padStart(2, '0')}`
    const line = (text: string) => Object.values(all()).find((r) => r.text === text)!
    expect(line('out')).toMatchObject({ parentId: null, due: '2030-01-15' })
    expect(line('plain')).toMatchObject({ parentId: null, due: week, slot: null, pinned: false })
    expect(tableShape()).toBe(`mine\n>${week} plain\n>2030-01-15 out`)
    // The Inbox shows them under its own lines, earliest day first.
    expect(shape(usePad.getState().rows)).toBe(`mine\n>${week} plain\n>2030-01-15 out`)
    // The row stays, alive and empty, and is no tab.
    expect(all()[later]).toMatchObject({ text: 'Later', pad: true, parentId: null, deletedAt: null })
    expect(Object.values(all()).some((r) => r.parentId === later && r.deletedAt === null)).toBe(false)
    expect(padList(all()).map((p) => p.name)).toEqual(['Today', 'Inbox'])
    expect(usePad.getState().past).toHaveLength(0)
    // Its name is still taken: no rename to it and no new pad.
    const work = cmdNewPad('Work')
    cmdRenamePad(work, ' LATER ')
    expect(all()[work]!.text).toBe('Work')
    const live = () => Object.values(all()).filter((r) => r.pad && r.deletedAt === null).map((r) => r.text).sort()
    expect(live()).toEqual(['Later', 'Today', 'Work'])
    cmdNewPad('Later')
    expect(live()).toEqual(['Later', 'Today', 'Work'])
    expect(padList(all()).map((p) => p.name)).toEqual(['Today', 'Inbox', 'Work'])
  })
})
