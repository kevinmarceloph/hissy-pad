// The fixed tabs in the store: Today and Inbox. Inbox is the root level. Today is a view
// since 2026-11-29, not a pad: every line given to the day. Today and Later were pad rows
// once: a pad row of either name is legacy, out of sight, and what is under it goes to the root.
import { beforeEach, describe, expect, it } from 'vitest'
import { createFakeRemote, createPad, insertAt, laterOrder, listPads, normalizeRow, shape, slotKey, testCtx, todayKey, type NodeRow } from '@hissypad/core'
import { resetStore, tableShape } from './testing'
import { configureLocalStore, dayNow, inboxShelf, isFirstRun, loadPad, openPad, openToday, closeToday, PAD_KEY, TODAY_TAB, todayShown, usePad } from './store'
import { cmdMovePad, cmdNewPad, cmdPadToLine, cmdRenamePad, padList, placeList } from './pads'
import { startSync, stopSync } from './sync'
import { SAMPLE_HOUR_LINE, SAMPLE_LATER_LINE, SAMPLE_OUTLINE, SAMPLE_PAD, SAMPLE_TODAY_LINE } from './sample'
import { shiftDay } from '@hissypad/core/hours'
import { createMemoryStore } from '@hissypad/core'

const all = () => usePad.getState().all

async function flush(n = 30) {
  for (let i = 0; i < n; i++) await Promise.resolve()
}

describe('fixed tabs', () => {
  beforeEach(async () => {
    stopSync()
    resetStore('A\nB\n  B1')
    await loadPad()
  })

  it('load makes no pad for Today; the root stays the Inbox and opens; nothing is an undo step', () => {
    expect(usePad.getState().padId).toBeNull()
    expect(usePad.getState().dayId).toBeNull()
    expect(shape(usePad.getState().rows)).toBe('A\nB\n  B1')
    expect(padList(all()).map((p) => [p.id === null ? 'root' : 'row', p.name, p.fixed])).toEqual([
      ['root', 'Today', 'Today'], ['root', 'Inbox', 'Inbox'], ['root', 'Later', 'Later'],
    ])
    expect(Object.values(all()).some((r) => r.pad)).toBe(false)
    expect(tableShape()).toBe('A\nB\n  B1')
    expect(usePad.getState().past).toHaveLength(0)
  })

  it('a fixed tab is no row to rename, move, fold in or archive, and its name cannot be taken', () => {
    const work = cmdNewPad('Work')
    const ideas = cmdNewPad('Ideas')
    cmdRenamePad(work, 'later')
    cmdRenamePad(work, ' Today ')
    cmdRenamePad(work, 'INBOX')
    expect(all()[work]!.text).toBe('Work')
    expect(padList(all()).map((p) => p.name)).toEqual(['Today', 'Inbox', 'Later', 'Work', 'Ideas'])
    // Today is in no list of places a line or a pad can be sent to.
    expect(placeList(all()).map((p) => p.label)).toEqual(['Inbox', 'Work', 'Ideas'])
    expect(cmdPadToLine(work, { padId: 'today', subId: null })).toBeNull()
    // A new pad with a fixed name opens that tab instead of making a pad: Today is the view,
    // over the pad that was open.
    openPad(work)
    const rows = Object.keys(all()).length
    expect(cmdNewPad(' TODAY ')).toBe('')
    expect(todayShown()).toBe(true)
    expect(usePad.getState().padId).toBe(work)
    expect(Object.keys(all())).toHaveLength(rows)
    expect(cmdNewPad('inbox')).toBe('')
    expect(usePad.getState().padId).toBeNull()
    expect(usePad.getState().dayId).toBeNull()
    expect(listPads(all())).toHaveLength(2)
    // The other pads reorder among themselves, after the fixed ones.
    expect(cmdMovePad(ideas, -1)).toBe(true)
    expect(cmdMovePad(ideas, -1)).toBe(false)
    expect(padList(all()).map((p) => p.name)).toEqual(['Today', 'Inbox', 'Later', 'Ideas', 'Work'])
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
    expect(padList(all()).map((p) => p.name)).toEqual(['Today', 'Inbox', 'Later'])
  })

  it('a pad named Inbox that arrives by sync is folded into the root', async () => {
    const remote = createFakeRemote()
    const at = Date.now() + 1000
    const row = (r: Partial<NodeRow> & { id: string }): NodeRow => ({ parentId: null, rank: 'a0', text: '', done: false, doneAt: null, collapsed: false, numbered: false, header: false, divider: false, checkbox: false, pad: false, deletedAt: null, updatedAt: at, ...r } as NodeRow)
    remote.rows.set('p', { row: row({ id: 'p', text: 'Inbox', pad: true, rank: 'b00' }), syncedAt: new Date(1_700_000_000_000).toISOString() })
    remote.rows.set('l', { row: row({ id: 'l', parentId: 'p', text: 'from another device' }), syncedAt: new Date(1_700_000_000_001).toISOString() })
    startSync(remote)
    await flush(60)
    expect(all().l).toMatchObject({ parentId: null })
    expect(all().p!.deletedAt).not.toBeNull()
    stopSync()
  })

  it('a section divider that arrives by sync becomes a bullet that starts with "--- ", and the server is told', async () => {
    const remote = createFakeRemote()
    const row = (r: Partial<NodeRow> & { id: string }): NodeRow => normalizeRow({ parentId: null, rank: 'a0', text: '', updatedAt: new Date(Date.now() - 60_000).toISOString(), deletedAt: null, ...r })
    remote.rows.set('d', { row: row({ id: 'd', text: 'Ideas', divider: true, rank: 'b00' }), syncedAt: new Date(1_700_000_000_000).toISOString() })
    remote.rows.set('e', { row: row({ id: 'e', text: '', divider: true, rank: 'b01' }), syncedAt: new Date(1_700_000_000_001).toISOString() })
    startSync(remote)
    await flush(60)
    expect(all().d).toMatchObject({ text: '--- Ideas', divider: false, parentId: null, rank: 'b00' })
    expect(all().e).toMatchObject({ text: '---', divider: false })
    expect(remote.rows.get('d')!.row).toMatchObject({ text: '--- Ideas', divider: false })
    stopSync()
  })

  it('a section divider kept on this device from before becomes a bullet when the app loads, and waits to be sent', async () => {
    const ctx = testCtx()
    let rows = insertAt({}, ctx, { parentId: null, afterId: null }, 'Ideas').rows
    const id = Object.keys(rows)[0]!
    rows = { [id]: { ...rows[id]!, divider: true } }
    const mem = createMemoryStore(Object.values(rows))
    configureLocalStore(mem)
    usePad.setState({ all: {}, rows: {}, padId: null, load: 'loading', past: [], future: [] })
    await loadPad()
    await flush()
    expect(shape(usePad.getState().rows)).toBe('--- Ideas')
    expect(all()[id]).toMatchObject({ divider: false, text: '--- Ideas' })
    expect(await mem.dirtyIds()).toContain(id)
    expect(usePad.getState().past).toEqual([])
  })

  it('a first visit puts the welcome lines in the Inbox, with one pad beside it and a line each in Today, this hour and Later', async () => {
    resetStore()
    await loadPad()
    expect(listPads(all()).map((p) => p.text)).toEqual([SAMPLE_PAD])
    expect(usePad.getState().padId).toBeNull()
    expect(isFirstRun()).toBe(true)
    expect(shape(usePad.getState().rows).split('\n')[0]).toBe(SAMPLE_OUTLINE.split('\n')[0])
    const row = (text: string) => Object.values(all()).find((r) => r.text === text)!
    const { day } = dayNow()
    expect(row(SAMPLE_TODAY_LINE).slot).toBe(day)
    expect(row(SAMPLE_HOUR_LINE).slot).toBe(slotKey(todayKey(), new Date().getHours()))
    expect(row(SAMPLE_LATER_LINE)).toMatchObject({ due: shiftDay(day, 7), slot: null })
    // Today holds the day's line and the hour's.
    openToday()
    expect(Object.values(usePad.getState().rows).map((r) => r.text).sort()).toEqual([SAMPLE_TODAY_LINE, SAMPLE_HOUR_LINE].sort())
  })

  it('Today is not remembered (it is Hours\' screen since 2026-12-04): a device that had it as its tab opens the Inbox, and closeToday gives the pad back', async () => {
    const mem = resetStore()
    await mem.setMeta(PAD_KEY, TODAY_TAB)
    expect(TODAY_TAB).toBe('@today')
    await loadPad()
    expect(todayShown()).toBe(false)
    expect(usePad.getState().dayId).toBeNull()
    expect(usePad.getState().padId).toBeNull()
    // Opening it writes no key: the pad under it is the one remembered.
    const work = cmdNewPad('Work')
    expect(await mem.getMeta(PAD_KEY)).toBe(work)
    openToday()
    expect(todayShown()).toBe(true)
    expect(usePad.getState().dayId).toBe(`${dayNow().day}@${dayNow().start}:today`)
    expect(await mem.getMeta(PAD_KEY)).toBe(work)
    closeToday()
    expect(todayShown()).toBe(false)
    expect(usePad.getState()).toMatchObject({ dayId: null, padId: work })
  })

  it('a device with a Today pad (from before 2026-11-29) gets its lines at the top of the Inbox, given to today, and Today is no pad and no name to take', async () => {
    const ctx = testCtx()
    let rows = createPad({}, ctx, 'Today').rows
    const pad = Object.values(rows)[0]!.id
    const day = dayNow().day
    const plain = insertAt(rows, ctx, { parentId: pad, afterId: null }, 'plain')
    const sub = insertAt(plain.rows, ctx, { parentId: plain.newId, afterId: null }, 'under plain')
    const timed = insertAt(sub.rows, ctx, { parentId: pad, afterId: plain.newId }, 'timed')
    rows = { ...timed.rows, [timed.newId]: { ...timed.rows[timed.newId]!, slot: `${day}T09` } }
    rows = insertAt(rows, ctx, { parentId: pad, afterId: timed.newId }, 'last').rows
    rows = insertAt(rows, ctx, { parentId: null, afterId: null }, 'mine').rows
    const mem = createMemoryStore(Object.values(rows))
    await mem.setMeta(PAD_KEY, pad)
    configureLocalStore(mem)
    usePad.setState({ all: {}, rows: {}, padId: null, dayId: null, partId: null, load: 'loading', past: [], future: [] })
    await loadPad()
    const line = (text: string) => Object.values(all()).find((r) => r.text === text)!
    // Its lines are on top of the Inbox, in their order, none lost.
    expect(tableShape()).toBe('plain\n  under plain\ntimed\nlast\nmine')
    // The ones with no hour are given to today; an hour is kept; what is under a line is left alone.
    expect(line('plain')).toMatchObject({ parentId: null, slot: day, deletedAt: null })
    expect(line('last')).toMatchObject({ parentId: null, slot: day, deletedAt: null })
    expect(line('timed')).toMatchObject({ parentId: null, slot: `${day}T09`, deletedAt: null })
    expect(line('under plain')).toMatchObject({ parentId: line('plain').id, slot: null })
    expect(line('mine').slot).toBeNull()
    // The row stays, alive and empty, and is no tab. The pad it was open on is gone: the Inbox opens.
    expect(all()[pad]).toMatchObject({ text: 'Today', pad: true, parentId: null, deletedAt: null })
    expect(Object.values(all()).some((r) => r.parentId === pad && r.deletedAt === null)).toBe(false)
    expect(padList(all()).map((p) => [p.id, p.name])).toEqual([[null, 'Today'], [null, 'Inbox'], [null, 'Later']])
    expect(listPads(all())).toEqual([])
    expect(usePad.getState().past).toHaveLength(0)
    // The day's view holds them: its own first, then the one with an hour.
    openToday()
    expect(shape(usePad.getState().rows)).toBe('plain\n  under plain\nlast\ntimed')
    // Its name is still taken.
    const work = cmdNewPad('Work')
    cmdRenamePad(work, 'today')
    expect(all()[work]!.text).toBe('Work')
    // The hidden row is not a place in the order of the tabs: the pads move past it.
    const ideas = cmdNewPad('Ideas')
    expect(cmdMovePad(work, -1)).toBe(false)
    expect(cmdMovePad(ideas, -1)).toBe(true)
    expect(padList(all()).map((p) => p.name)).toEqual(['Today', 'Inbox', 'Later', 'Ideas', 'Work'])
    expect(cmdMovePad(ideas, -1)).toBe(false)
    expect(cmdMovePad(ideas, 1)).toBe(true)
    expect(padList(all()).map((p) => p.name)).toEqual(['Today', 'Inbox', 'Later', 'Work', 'Ideas'])
    expect(all()[pad]).toMatchObject({ text: 'Today', pad: true, deletedAt: null })
  })

  it('a device with a Later pad (from before 2026-11-29) gets its lines at the root, each with a reminder, and Later is a view and no name to take', async () => {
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
    // They wait for their days: the Inbox has them under its other lines until then, and Later lists them.
    expect(shape(usePad.getState().rows).split('\n')[0]).toBe('mine')
    expect(inboxShelf()!.size).toBe(2)
    expect(laterOrder(all(), week).map((r) => r.text)).toEqual(['plain', 'out'])
    // The row stays, alive and empty, and is no tab: Later's tab is the view.
    expect(all()[later]).toMatchObject({ text: 'Later', pad: true, parentId: null, deletedAt: null })
    expect(Object.values(all()).some((r) => r.parentId === later && r.deletedAt === null)).toBe(false)
    expect(padList(all()).map((p) => p.name)).toEqual(['Today', 'Inbox', 'Later'])
    expect(usePad.getState().past).toHaveLength(0)
    // Its name is still taken: no rename to it and no new pad.
    const work = cmdNewPad('Work')
    cmdRenamePad(work, ' LATER ')
    expect(all()[work]!.text).toBe('Work')
    const live = () => Object.values(all()).filter((r) => r.pad && r.deletedAt === null).map((r) => r.text).sort()
    expect(live()).toEqual(['Later', 'Work'])
    cmdNewPad('Later')
    expect(live()).toEqual(['Later', 'Work'])
    expect(padList(all()).map((p) => p.name)).toEqual(['Today', 'Inbox', 'Later', 'Work'])
  })
})
