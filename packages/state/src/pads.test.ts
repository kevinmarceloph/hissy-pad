import { resetStore } from './testing'
import { beforeEach, describe, expect, it } from 'vitest'
import { shape, idOf, listPads, placeOf, setListed, lookKey, setDone, setSlot } from '@hissypad/core'
import { apply, applyAll, dayNow, dayHeads, heldTo, getLocalStore, loadPad, openPad, todayShown, usePad } from './store'
import { initPrefs } from './prefs'
import { cmdBoomerang } from './boomerang'
import { redo, undo } from './history'
import { clearSelection, edit, select, stopEditing } from './selection'
import './hours/line-categories'
import { cmdSetKind, cmdDeleteDone, cmdDeleteSelection, cmdDedent, cmdIndent, cmdSetText, cmdSplit } from './commands'
import { archiveNameFor, subScreen, padName, cmdDeletePad, cmdFreshStart, cmdLineToPad, cmdRaisePad, cmdUnlist, cmdPadToLine, cmdMoveTo, moveSaid, moveList, moveFace, homeSaid, openSubPad, placeList, placeFromKey, cmdMovePad, padCandidate, cmdMoveToPad, cmdNewPad, cmdRenamePad, cmdSetLook, cmdSetPadCount, cmdSetPadHidden, cmdSetPadType, padSections, padMoves, hiddenPadCount, jumpList, setHiddenPadsShown, tabList, isPadItemOpen, openPadItem, padKey, padList, subName, PLACE_ARROW, MAIN_PAD_NAME } from './pads'
import { importOutline } from './store'
import { lineAbilities } from './actions'

const reset = resetStore

const shown = () => shape(usePad.getState().rows)
const main = () => shape(usePad.getState().rows)

describe('pads in the store', () => {
  let mem: ReturnType<typeof reset>
  beforeEach(async () => {
    mem = reset('A\nB\n  B1\nC')
    await loadPad()
  })

  it('a new pad opens empty, is listed after the fixed tabs, and edits in it land under the pad node', async () => {
    const w = cmdNewPad('Work')
    expect(usePad.getState().padId).toBe(w)
    expect(shown()).toBe('') // one blank line, being edited
    expect(Object.keys(usePad.getState().rows)).toHaveLength(1)
    expect(usePad.getState().editing?.id).toBe(Object.keys(usePad.getState().rows)[0])
    expect(padList(usePad.getState().all).map((p) => p.name)).toEqual(['Today', 'Inbox', 'Later', 'Work'])
    const ids = importOutline('one\n\ttwo', 'top')
    expect(shown()).toBe('one\n  two\n')
    // In table terms the top line hangs under the pad node.
    expect(usePad.getState().all[ids[0]!]!.parentId).toBe(w)
    await Promise.resolve()
    expect(mem.rows.get(ids[0]!)!.parentId).toBe(w)
    expect(await mem.getMeta('pad.current')).toBe(w)
    openPad(null)
    expect(main()).toBe('A\nB\n  B1\nC')
    expect(await mem.getMeta('pad.current')).toBe('')
  })

  it('ops inside a pad stay inside it: indent, split, Delete done, delete the last line', () => {
    cmdNewPad('Work')
    const blank = Object.keys(usePad.getState().rows)[0]!
    const ids = importOutline('x\ny', 'top')
    select([blank], blank)
    cmdDeleteSelection()
    expect(shown()).toBe('x\ny')
    select([ids[1]!], ids[1]!)
    cmdIndent()
    expect(shown()).toBe('x\n  y')
    cmdSplit(ids[0]!, 1) // the tail becomes the first child, since x shows children
    expect(shown()).toBe('x\n  \n  y')
    select([ids[0]!], ids[0]!)
    cmdDeleteSelection()
    expect(shown()).toBe('')
    // The whole pad gone leaves one blank line to type into, inside the pad.
    const left = Object.values(usePad.getState().rows)
    expect(left).toHaveLength(1)
    expect(usePad.getState().all[left[0]!.id]!.parentId).toBe(usePad.getState().padId)
    cmdSetText(left[0]!.id, 'done one')
    expect(cmdDeleteDone()).toBe(0)
    openPad(null)
    expect(main()).toBe('A\nB\n  B1\nC')
  })

  it('the list of pads is grouped by type: Projects, Lists, Habits, and everything from before is a Project', () => {
    const work = cmdNewPad('Work')
    const shop = cmdNewPad('Groceries')
    const run = cmdNewPad('Run', 'habit')
    const trip = cmdNewPad('Trip')
    const sections = () => padSections(tabList(usePad.getState().all)).sections.map((g) => [g.title, ...g.pads.map((p) => p.name)])
    expect(padSections(tabList(usePad.getState().all)).fixed.map((p) => p.name)).toEqual(['Inbox'])
    expect(sections()).toEqual([['Projects', 'Work', 'Groceries', 'Trip'], ['Habits', 'Run']])
    cmdSetPadType(shop, 'list')
    expect(sections()).toEqual([['Projects', 'Work', 'Trip'], ['Lists', 'Groceries'], ['Habits', 'Run']])
    // Move to… lists the places in the same order.
    expect(placeList(usePad.getState().all).map((p) => p.label)).toEqual(['Inbox', 'Work', 'Trip', 'Groceries', 'Run'])
    // A pad moves among its own type only.
    expect(padMoves(tabList(usePad.getState().all), trip)).toEqual({ up: true, down: false })
    expect(padMoves(tabList(usePad.getState().all), shop)).toEqual({ up: false, down: false })
    expect(cmdMovePad(trip, 1)).toBe(false)
    expect(cmdMovePad(trip, -1)).toBe(true)
    expect(sections()[0]).toEqual(['Projects', 'Trip', 'Work'])
    // One undo step each, and the type is a row's, so it is saved and synced.
    undo()
    undo()
    expect(sections()).toEqual([['Projects', 'Work', 'Groceries', 'Trip'], ['Habits', 'Run']])
    redo()
    expect(usePad.getState().all[shop]!.padType).toBe('list')
    expect(usePad.getState().all[work]!.padType).toBeNull()
    expect(usePad.getState().all[run]!.padType).toBe('habit')
  })

  it('rename and delete; archiving the open pad falls back to the Inbox; undo brings it back', () => {
    const w = cmdNewPad('Work')
    importOutline('w1\nw2', 'top')
    cmdRenamePad(w, 'Werk')
    expect(padList(usePad.getState().all).map((p) => p.name)).toEqual(['Today', 'Inbox', 'Later', 'Werk'])
    expect(padList(usePad.getState().all).map((p) => p.count)).toEqual([0, 3, 0, 2]) // Today; A, B, C; w1, w2 (B1 is nested, the blank line is not counted)
    expect(cmdDeletePad(w)).toBe(2) // w1 and w2; the blank first line is not counted
    expect(usePad.getState().padId).toBeNull()
    expect(listPads(usePad.getState().all).map((p) => p.text)).toEqual([])
    undo()
    expect(listPads(usePad.getState().all).map((r) => r.text)).toEqual(['Werk'])
    expect(openPad(w)).toBe(true)
    expect(shown()).toBe('w1\nw2\n')
    redo()
    expect(usePad.getState().padId).toBeNull() // setAll via undo keeps us on main
  })

  it('a pad\'s emoji typed in front of a line moves it there with a reminder for now, once the line is let go of', () => {
    const cook = cmdNewPad('Cook')
    cmdSetLook(cook, { icon: '🍳' })
    openPad(null)
    const b = idOf(usePad.getState().rows, 'B')
    edit(b)
    cmdSetText(b, '🍳 B')
    const st = usePad.getState()
    expect(st.all[b]).toMatchObject({ text: 'B', parentId: cook, due: dayNow().day })
    // Still under the caret, with what is under it, and a chip that says where it went.
    const due = `>${dayNow().day} `
    expect(shown()).toBe(`A\n${due}B\n  B1\nC`)
    expect(heldTo(st, b)).toBe('Cook · Later')
    // More typing is an edit to the line in Cook.
    cmdSetText(b, 'Bee')
    expect(usePad.getState().all[b]).toMatchObject({ text: 'Bee', parentId: cook })
    expect(shown()).toBe(`A\n${due}Bee\n  B1\nC`)
    stopEditing()
    expect(shown()).toBe('A\nC')
    openPad(cook)
    expect(shown()).toBe(`${due}Bee\n  B1\n`)
    // One undo per step: the typing, then the move with its emoji.
    undo()
    undo()
    expect(usePad.getState().all[b]).toMatchObject({ text: 'B', parentId: null, due: null })
  })

  it('a line moved from the end of the Inbox is held over the bottom sections, not in one', () => {
    const w = cmdNewPad('Work')
    openPad(null)
    const a = idOf(usePad.getState().rows, 'A')
    cmdBoomerang('2099-01-01', [a])
    clearSelection()
    expect(shown().split('\n').map((l) => l.slice(-1))).toEqual(['B', '1', 'C', 'A'])
    // C is the last line over the sections; moved to a pad, it is drawn where it was until
    // it is let go of, over Later's heading still.
    const c = idOf(usePad.getState().rows, 'C')
    select([c], c)
    cmdMoveToPad(w)
    expect(usePad.getState().all[c]!.parentId).toBe(w)
    expect(heldTo(usePad.getState(), c)).toBe('Work')
    expect(shown().split('\n').map((l) => l.slice(-1))).toEqual(['B', '1', 'C', 'A'])
    expect([...dayHeads()!.keys()]).toEqual([a])
    clearSelection()
    expect(shown().split('\n').map((l) => l.slice(-1))).toEqual(['B', '1', 'A'])
  })

  it('move to pad gives a sub item the pad and leaves it under its line', () => {
    const w = cmdNewPad('Work')
    cmdSetLook(w, { icon: '💻' })
    openPad(null)
    const b = idOf(usePad.getState().rows, 'B')
    const b1 = idOf(usePad.getState().rows, 'B1')
    select([b1], b1)
    expect(moveList().map((p) => p.label)).toEqual(['No pad', 'Work'])
    expect(cmdMoveToPad(w)).toBe(1)
    expect(usePad.getState().all[b1]).toMatchObject({ parentId: b, home: w })
    expect(lookKey(usePad.getState().all, b1)).toBe(w)
    expect(heldTo(usePad.getState(), b1)).toBeNull()
    expect(homeSaid(usePad.getState(), b1)).toBeNull() // Work has an icon to say it
    clearSelection()
    expect(main()).toBe('A\nB\n  B1\nC')
    // The same pad again changes nothing; the pad shown is offered now, and takes it off.
    select([b1], b1)
    expect(cmdMoveToPad(w)).toBe(0)
    expect(moveList().map((p) => p.label)).toEqual(['No pad', 'Inbox', 'Work'])
    expect(cmdMoveToPad(null)).toBe(1)
    expect(usePad.getState().all[b1]).toMatchObject({ parentId: b, home: null })
    undo()
    expect(usePad.getState().all[b1]!.home).toBe(w)
    // Its line moves as ever, and takes it along, still of its own pad.
    const g = cmdNewPad('Garden')
    openPad(null)
    select([b, b1], b)
    expect(cmdMoveToPad(g)).toBe(2)
    clearSelection()
    expect(usePad.getState().all[b]).toMatchObject({ parentId: g, home: null })
    expect(usePad.getState().all[b1]).toMatchObject({ parentId: b, home: w })
    // Garden has no icon, so a sub item given it says it in words.
    openPad(w)
    importOutline('w1\n\tw2', 'top')
    const w2 = idOf(usePad.getState().rows, 'w2')
    select([w2], w2)
    cmdMoveToPad(g)
    expect(homeSaid(usePad.getState(), w2)).toBe('Garden')
    expect(usePad.getState().all[w2]!.parentId).toBe(idOf(usePad.getState().rows, 'w1'))
  })

  it('a sub-pad is made a pad of its own at the top level, with what is under it', () => {
    const w = cmdNewPad('Work')
    importOutline('trip\n\tflights\nother', 'top')
    const trip = idOf(usePad.getState().rows, 'trip')
    select([trip], trip)
    expect(lineAbilities(usePad.getState().rows, [trip]).listed).toBe(false)
    expect(cmdRaisePad()).toBe('trip') // any one line can be, though the toolbar offers it for a sub-pad
    const all = usePad.getState().all
    expect(all[trip]).toMatchObject({ parentId: null, pad: true, listed: true })
    expect(listPads(all).map((p) => p.text)).toEqual(['Work', 'trip'])
    expect(all[idOf(all, 'flights')]!.parentId).toBe(trip)
    expect(usePad.getState().padId).toBe(w)
    expect(shape(usePad.getState().rows).trim()).toBe('other')
    expect(cmdRaisePad()).toBeNull()
    undo()
    expect(usePad.getState().all[trip]).toMatchObject({ parentId: w, pad: false })
  })

  it('No pad leaves a line where it is and takes its pad off it, and its own pad gives it back', () => {
    const w = cmdNewPad('Work')
    cmdSetLook(w, { icon: '💻' })
    importOutline('w1\n\tw2', 'top')
    const w1 = idOf(usePad.getState().rows, 'w1')
    const w2 = idOf(usePad.getState().rows, 'w2')
    const none = moveList().find((p) => p.none)!
    select([w1], w1)
    expect(moveFace(usePad.getState().all, [w1])).toMatchObject({ label: 'Work', category: w })
    expect(cmdMoveTo(none)).toBe(1)
    expect(moveSaid(1, none.label)).toBe('1 line now of no pad, where it was.')
    expect(usePad.getState().all[w1]).toMatchObject({ parentId: w, home: 'none' })
    expect(lookKey(usePad.getState().all, w1)).toBeNull()
    expect(lookKey(usePad.getState().all, w2)).toBeNull()
    expect(moveFace(usePad.getState().all, [w1])).toMatchObject({ label: 'No pad', category: null })
    expect(moveFace(usePad.getState().all, [w2])).toMatchObject({ label: 'No pad', category: null })
    expect(cmdMoveTo(none)).toBe(0)
    // The pad shown is a choice now: it takes "no pad" off, and the line does not move.
    expect(moveList().map((p) => p.label)).toEqual(['No pad', 'Inbox', 'Work'])
    expect(cmdMoveToPad(w)).toBe(2) // with the line under it
    expect(usePad.getState().all[w1]).toMatchObject({ parentId: w, home: null })
    expect(lookKey(usePad.getState().all, w1)).toBe(w)
    undo()
    expect(usePad.getState().all[w1]!.home).toBe('none')
    // Moved to another pad it is of that pad.
    const g = cmdNewPad('Garden')
    openPad(w)
    select([w1], w1)
    cmdMoveToPad(g)
    clearSelection()
    expect(usePad.getState().all[w1]).toMatchObject({ parentId: g, home: null })
  })

  it('Move to… says where the lines are: the pad and its icon, the Inbox, or mixed', () => {
    const w = cmdNewPad('Work')
    cmdSetLook(w, { icon: '💻' })
    const g = cmdNewPad('Garden')
    openPad(null)
    const { all } = usePad.getState()
    const [a, b, b1, c] = ['A', 'B', 'B1', 'C'].map((t) => idOf(usePad.getState().rows, t)) as [string, string, string, string]
    expect(moveFace(all, [a, b1])).toEqual({ label: 'Inbox', category: null, mixed: false })
    expect(moveFace(all, [])).toEqual({ label: 'Inbox', category: null, mixed: false })
    select([b1], b1)
    cmdMoveToPad(w)
    select([c], c)
    cmdMoveToPad(g)
    clearSelection()
    const now = usePad.getState().all
    expect(moveFace(now, [b1])).toEqual({ label: 'Work', category: w, mixed: false }) // a sub item's own pad
    expect(moveFace(now, [b])).toEqual({ label: 'Inbox', category: null, mixed: false })
    expect(moveFace(now, [c])).toEqual({ label: 'Garden', category: null, mixed: false }) // no look: its name, the Inbox's icon
    expect(moveFace(now, [a, b1])).toEqual({ label: '(mixed)', category: null, mixed: true })
    expect(moveFace(now, [a, c])).toEqual({ label: '(mixed)', category: null, mixed: true })
  })

  it('a sub item brought to the top level is of the pad it is in', () => {
    const w = cmdNewPad('Work')
    openPad(null)
    const b1 = idOf(usePad.getState().rows, 'B1')
    select([b1], b1)
    cmdMoveToPad(w)
    cmdDedent()
    expect(usePad.getState().all[b1]).toMatchObject({ parentId: null, home: null })
    undo()
    expect(usePad.getState().all[b1]).toMatchObject({ parentId: idOf(usePad.getState().rows, 'B'), home: w })
  })

  it('move to pad takes the selection with subtrees to the top of the other pad', () => {
    const w = cmdNewPad('Work')
    importOutline('w1', 'top')
    openPad(null)
    const b = idOf(usePad.getState().rows, 'B')
    select([b], b)
    expect(cmdMoveToPad(w)).toBe(2)
    // The move waits for the focus to leave: the row is in Work already, and still drawn
    // here, selected, with a chip that says where it went.
    expect(usePad.getState().all[b]!.parentId).toBe(w)
    expect(shown()).toBe('A\nB\n  B1\nC')
    expect(usePad.getState().selection).toEqual([b])
    expect(heldTo(usePad.getState(), b)).toBe('Work')
    expect(heldTo(usePad.getState(), idOf(usePad.getState().rows, 'A'))).toBeNull()
    // An edit to it meanwhile stays an edit to the line in Work.
    apply((rows, ctx) => setDone(rows, ctx, [b], true))
    expect(usePad.getState().all[b]).toMatchObject({ parentId: w, done: true })
    apply((rows, ctx) => setDone(rows, ctx, [b], false))
    clearSelection()
    expect(main()).toBe('A\nC')
    expect(heldTo(usePad.getState(), b)).toBeNull()
    openPad(w)
    expect(shown()).toBe('B\n  B1\nw1\n')
    // Back to main, at the top.
    const w1 = idOf(usePad.getState().rows, 'w1')
    select([w1], w1)
    expect(cmdMoveToPad(null)).toBe(1)
    openPad(null)
    expect(main()).toBe('w1\nA\nC')
    // Same pad: nothing happens.
    select([w1], w1)
    expect(cmdMoveToPad(null)).toBe(0)
    // Moving everything out leaves one blank line behind.
    const vis = Object.keys(usePad.getState().rows)
    select(vis, vis[0]!, vis.at(-1)!)
    expect(cmdMoveToPad(w)).toBe(3)
    clearSelection()
    expect(Object.values(usePad.getState().rows).map((r) => r.text)).toEqual([''])
  })

  it('fresh start keeps the right side here, archives the left into a dated pad, one undo step', () => {
    const rows = usePad.getState().rows
    const sides = { right: new Set([idOf(rows, 'B')]), left: new Set<string>() }
    const name = archiveNameFor(usePad.getState().all, null, new Date('2026-11-02T10:00:00+08:00'))
    expect(name).toBe('Before 2 Nov 2026')
    const res = cmdFreshStart(sides, name)
    expect(res.moved).toBe(2)
    expect(main()).toBe('B\n  B1')
    expect(padList(usePad.getState().all).map((p) => p.name)).toEqual(['Today', 'Inbox', 'Later', 'Before 2 Nov 2026'])
    openPad(res.archiveId)
    expect(shown()).toBe('A\nC')
    openPad(null)
    undo()
    expect(main()).toBe('A\nB\n  B1\nC')
    expect(listPads(usePad.getState().all).map((p) => p.text)).toEqual([])
  })

  it('a remembered pad reopens on load; a missing one falls back to the Inbox', async () => {
    const w = cmdNewPad('Work')
    importOutline('w1', 'top')
    await Promise.resolve()
    usePad.setState({ all: {}, rows: {}, padId: null, load: 'loading', past: [], future: [] })
    await loadPad()
    expect(usePad.getState().padId).toBe(w)
    expect(shown()).toBe('w1\n')
    await mem.setMeta('pad.current', 'gone')
    usePad.setState({ all: {}, rows: {}, padId: null, load: 'loading' })
    await loadPad()
    expect(usePad.getState().padId).toBeNull()
  })

  it('pads reorder one place at a time, undoably, and the open pad stays open', () => {
    const a = cmdNewPad('One')
    const b = cmdNewPad('Two')
    const names = () => padList(usePad.getState().all).map((p) => p.name)
    expect(cmdMovePad(b, -1)).toBe(true)
    expect(names()).toEqual(['Today', 'Inbox', 'Later', 'Two', 'One'])
    expect(usePad.getState().padId).toBe(b)
    expect(cmdMovePad(b, -1)).toBe(false)
    expect(cmdMovePad(a, 1)).toBe(false)
    undo()
    expect(names()).toEqual(['Today', 'Inbox', 'Later', 'One', 'Two'])
  })

  it('Fold into turns a pad back into a line of another pad, opens that pad if the folded one was shown, and undoes', () => {
    const w = cmdNewPad('Work')
    importOutline('one\n\ttwo', 'top')
    expect(cmdPadToLine(w, { padId: w, subId: null })).toBeNull()
    expect(cmdPadToLine(w, { padId: 'nope', subId: null })).toBeNull()
    expect(cmdPadToLine(w, { padId: null, subId: null })).toBe('Work')
    expect(usePad.getState().padId).toBeNull()
    expect(padList(usePad.getState().all).map((p) => p.name)).toEqual(['Today', 'Inbox', 'Later'])
    expect(main()).toBe('Work\n  one\n    two\n  \nA\nB\n  B1\nC')
    undo()
    expect(padList(usePad.getState().all).map((p) => p.name)).toEqual(['Today', 'Inbox', 'Later', 'Work'])
    expect(main()).toBe('A\nB\n  B1\nC')
    // From another pad: the pad shown stays.
    const x = cmdNewPad('X')
    expect(cmdPadToLine(w, { padId: null, subId: null })).toBe('Work')
    expect(usePad.getState().padId).toBe(x)
  })

  it('a sub-pad is listed by the text before an em dash; the rest is a description', () => {
    const id = (t: string) => idOf(usePad.getState().all, t)
    cmdSetText(id('B'), '\u{1F525} \u2014 urgent things')
    select([id('\u{1F525} \u2014 urgent things')], id('\u{1F525} \u2014 urgent things'))
    cmdSetKind('header')
    cmdLineToPad()
    const all = usePad.getState().all
    expect(padList(all).find((p) => p.fixed === 'Inbox')!.subs.map((s) => s.name)).toEqual(['\u{1F525}'])
    expect(placeList(all).map((p) => p.label)).toContain(`${MAIN_PAD_NAME} ${PLACE_ARROW} \u{1F525}`)
    expect(subName('\u2014 all dash')).toBe('\u2014 all dash')
    expect(subName('a - b')).toBe('a - b')
    expect(subName('')).toBe('Untitled')
  })

  it('a top-level header is a sub-pad: listed as "Pad → Sub-pad", a target for a move, and a place to jump to', () => {
    const id = (t: string) => idOf(usePad.getState().all, t)
    select([id('B')], id('B'))
    cmdSetKind('header')
    // A header is only a type of line: it is a sub-pad once it is listed.
    expect(placeList(usePad.getState().all).map((p) => p.label)).toEqual(['Inbox'])
    cmdLineToPad()
    const w = cmdNewPad('Work')
    importOutline('w1\nw2', 'top')
    select([id('w2')], id('w2'))
    cmdSetKind('header')
    cmdLineToPad()
    const all = () => usePad.getState().all
    // Today is a view, not a place a line is moved to.
    expect(placeList(all()).map((p) => p.label)).toEqual(['Inbox', 'Inbox → B', 'Work', 'Work → w2'])
    expect(padList(all()).map((p) => p.subs.map((s) => `${s.name}:${s.count}`))).toEqual([[], ['B:1'], [], ['w2:0']])
    expect(placeFromKey(all(), 'main')).toEqual({ padId: null, subId: null })
    expect(placeFromKey(all(), id('B'))).toEqual({ padId: null, subId: id('B') })
    // From Work, send w1 to Main → B: it lands at the top of B's lines.
    select([id('w1')], id('w1'))
    expect(cmdMoveTo({ padId: null, subId: id('B') })).toBe(1)
    expect(heldTo(usePad.getState(), id('w1'))).toBe('Inbox → B')
    clearSelection()
    expect(shown()).toBe('#w2\n')
    // A sub-pad of the pad shown is a target too; the pad itself is not.
    openPad(null)
    expect(main()).toBe('A\n#B\n  w1\n  B1\nC')
    select([id('A'), id('C')], id('A'))
    expect(cmdMoveTo({ padId: null, subId: null })).toBe(0)
    expect(cmdMoveTo({ padId: null, subId: id('B') })).toBe(2)
    // Held where they were until they are let go of, in the same pad too; an undo ends the hold.
    expect(main()).toBe('A\n#B\n  w1\n  B1\nC')
    expect(heldTo(usePad.getState(), id('A'))).toBe('Inbox → B')
    clearSelection()
    expect(main()).toBe('#B\n  A\n  C\n  w1\n  B1')
    undo()
    expect(main()).toBe('A\n#B\n  w1\n  B1\nC')
    // A sub-pad opens as a screen of its own: its lines are what is under it.
    expect(openSubPad(id('B'))).toBe(true)
    expect(usePad.getState().padId).toBe(id('B'))
    expect(shown()).toBe('w1\nB1')
    expect(padName(usePad.getState().all, id('B'))).toBe('B')
    expect(subScreen(usePad.getState().all, id('B'))).toMatchObject({ name: 'B', up: { id: null, name: 'Inbox' } })
    expect(subScreen(usePad.getState().all, w)).toBeNull()
    expect(subScreen(usePad.getState().all, null)).toBeNull()
    // A line typed there is a line under it, and a move to the place on screen is none.
    importOutline('new', 'top')
    expect(usePad.getState().all[id('new')]!.parentId).toBe(id('B'))
    select([id('new')], id('new'))
    expect(cmdMoveTo({ padId: null, subId: id('B') })).toBe(0)
    clearSelection()
    // One listed under another: the way up is the nearest listed line.
    select([id('B1')], id('B1'))
    cmdLineToPad()
    expect(openSubPad(id('B1'))).toBe(true)
    expect(subScreen(usePad.getState().all, id('B1'))!.up).toEqual({ id: id('B'), name: 'B' })
    // Taken off the lists while it is on screen, the Inbox is.
    applyAll((all, ctx) => setListed(all, ctx, id('B1'), false))
    expect(usePad.getState().padId).toBeNull()
    expect(openSubPad(id('A'))).toBe(false)
    expect(openSubPad(id('w2'))).toBe(true)
    expect(usePad.getState().padId).toBe(id('w2'))
  })

  it('Make pad lists the one selected line where it is, whatever its depth and type, and undoes in one step', () => {
    const { rows } = usePad.getState()
    const all = () => usePad.getState().all
    select([idOf(rows, 'A'), idOf(rows, 'C')], idOf(rows, 'A'))
    expect(padCandidate()).toBeNull()
    expect(cmdLineToPad()).toBeNull()
    select([idOf(rows, 'B'), idOf(rows, 'B1')], idOf(rows, 'B')) // a line and its own child: still one line
    const res = cmdLineToPad()!
    expect(res).toMatchObject({ name: 'B', under: 'Inbox' })
    // No pad is made and nothing moves: the line is a place of the Inbox's.
    expect(padList(all()).map((p) => p.name)).toEqual(['Today', 'Inbox', 'Later'])
    expect(placeList(all()).map((p) => p.label)).toEqual(['Inbox', 'Inbox → B'])
    expect(main()).toBe('A\nB\n  B1\nC')
    expect(all()[res.padId]).toMatchObject({ pad: false, header: false, listed: true, parentId: null })
    expect(cmdLineToPad()).toBeNull() // listed already
    // A line under another is listed under the pad over it, in the order of the lines.
    select([idOf(rows, 'B1')], idOf(rows, 'B1'))
    expect(lineAbilities(usePad.getState().rows, [idOf(rows, 'B1')]).listed).toBe(false)
    cmdLineToPad()
    expect(placeList(all()).map((p) => p.label)).toEqual(['Inbox', 'Inbox → B', 'Inbox → B1'])
    expect(placeOf(all(), idOf(rows, 'B1'))).toEqual({ padId: null, subId: idOf(rows, 'B1') })
    expect(lineAbilities(usePad.getState().rows, [idOf(rows, 'B1')]).listed).toBe(true)
    // Lines are moved to it like to any sub-pad.
    select([idOf(rows, 'C')], idOf(rows, 'C'))
    cmdMoveTo({ padId: null, subId: idOf(rows, 'B1') })
    clearSelection()
    expect(main()).toBe('A\nB\n  B1\n    C')
    undo()
    // Not a pad: off the lists, the line stays.
    select([idOf(rows, 'B1')], idOf(rows, 'B1'))
    expect(cmdUnlist()).toBe('B1')
    expect(placeList(all()).map((p) => p.label)).toEqual(['Inbox', 'Inbox → B'])
    expect(cmdUnlist()).toBeNull()
    undo()
    undo()
    undo()
    expect(main()).toBe('A\nB\n  B1\nC')
    expect(placeList(all()).map((p) => p.label)).toEqual(['Inbox'])
  })

  it('a header from before is a sub-pad until it is taken off the lists; one made now is only a header', () => {
    const id = (t: string) => idOf(usePad.getState().all, t)
    // A row as a build from before left it: a header with nothing said of being listed.
    usePad.setState((s) => ({ all: { ...s.all, [id('A')]: { ...s.all[id('A')]!, header: true, listed: null } } }))
    expect(placeList(usePad.getState().all).map((p) => p.label)).toEqual(['Inbox', 'Inbox → A'])
    select([id('A')], id('A'))
    expect(cmdUnlist()).toBe('A')
    expect(usePad.getState().all[id('A')]).toMatchObject({ header: true, listed: false })
    expect(placeList(usePad.getState().all).map((p) => p.label)).toEqual(['Inbox'])
    select([id('C')], id('C'))
    cmdSetKind('header')
    expect(usePad.getState().all[id('C')]).toMatchObject({ header: true, listed: false })
    expect(placeList(usePad.getState().all).map((p) => p.label)).toEqual(['Inbox'])
  })
})

describe('the Today tab in the list of pads', () => {
  const all = () => usePad.getState().all
  const id = (t: string) => idOf(all(), t)
  const day = () => dayNow().day
  beforeEach(async () => {
    reset('A\nB\n  B1\nC')
    await loadPad()
  })

  it('is first, with no id, and counts the day\'s own open lines from every pad', () => {
    const work = cmdNewPad('Work')
    const ids = importOutline('w1\nw2', 'top')
    const today = () => padList(all())[0]!
    expect(today()).toEqual({ id: null, name: 'Today', fixed: 'Today', count: 0, subs: [], countShown: true, category: null, hidden: false, type: null })
    expect(padList(all()).map((p) => [p.name, p.fixed, p.id])).toEqual([['Today', 'Today', null], ['Inbox', 'Inbox', null], ['Later', 'Later', null], ['Work', null, work]])
    // A from the Inbox and w1 from Work are given to the day, and so is B1, a line under one
    // that is not: it is one of the day's own lines there. w2 has an hour in it.
    applyAll((rows, ctx) => setSlot(setSlot(rows, ctx, [id('A'), ids[0]!, id('B1')], day()), ctx, [ids[1]!], `${day()}T10`))
    expect(today().count).toBe(3)
    // Work counts its lines as before, given to a day or not. The Inbox leaves out the ones
    // the day holds (A), as its view does; B stays, with B1 under it.
    expect(padList(all()).map((p) => p.count)).toEqual([3, 2, 0, 2])
    // A pinned line is kept, not waiting: the Inbox and a pad leave it out of their counts.
    applyAll((rows) => ({ ...rows, [id('C')]: { ...rows[id('C')]!, pinned: true }, [ids[1]!]: { ...rows[ids[1]!]!, pinned: true } }))
    expect(padList(all()).map((p) => p.count)).toEqual([3, 1, 0, 1])
    applyAll((rows) => ({ ...rows, [id('C')]: { ...rows[id('C')]!, pinned: false }, [ids[1]!]: { ...rows[ids[1]!]!, pinned: false } }))
    // A header given to the day is no sub-pad of Today.
    select([id('B')], id('B'))
    openPad(null)
    select([id('B')], id('B'))
    cmdSetKind('header')
    applyAll((rows, ctx) => setSlot(rows, ctx, [id('B')], day()))
    expect(today().subs).toEqual([])
  })

  it('has a key of its own, is the open tab while the view is shown, and opens the view', () => {
    const work = cmdNewPad('Work')
    const [today, inbox, , pad] = padList(all())
    expect([today!, inbox!, pad!].map(padKey)).toEqual(['today', 'main', work])
    expect([today!, inbox!, pad!].map((p) => isPadItemOpen(p))).toEqual([false, false, true])
    openPadItem(today!)
    expect(todayShown()).toBe(true)
    // The pad under the view is not the open tab while Today is.
    expect(usePad.getState().padId).toBe(work)
    expect([today!, inbox!, pad!].map((p) => isPadItemOpen(p))).toEqual([true, false, false])
    openPadItem(inbox!)
    expect(todayShown()).toBe(false)
    expect(usePad.getState().padId).toBeNull()
    expect([today!, inbox!, pad!].map((p) => isPadItemOpen(p))).toEqual([false, true, false])
    openPadItem(pad!)
    expect(usePad.getState().padId).toBe(work)
  })

  it('is no place to move a line to, no pad to make, and no name to take', () => {
    const work = cmdNewPad('Work')
    expect(placeList(all()).map((p) => [p.label, p.key])).toEqual([['Inbox', 'main'], ['Work', work]])
    expect(placeFromKey(all(), 'today')).toBeNull()
    const rows = Object.keys(all()).length
    const steps = usePad.getState().past.length
    expect(cmdNewPad('Today')).toBe('')
    expect(todayShown()).toBe(true)
    expect(Object.keys(all())).toHaveLength(rows)
    expect(usePad.getState().past).toHaveLength(steps)
    expect(listPads(all()).map((p) => p.text)).toEqual(['Work'])
    cmdRenamePad(work, 'Today')
    cmdRenamePad(work, ' today ')
    expect(all()[work]!.text).toBe('Work')
    expect(padList(all()).map((p) => p.name)).toEqual(['Today', 'Inbox', 'Later', 'Work'])
  })
})

describe('a pad count on and off', () => {
  beforeEach(async () => {
    initPrefs({ get: () => null, set: () => {} })
    reset('A')
    await loadPad()
  })

  it('is a column on the pad row, written for sync and undoable; the fixed pads always show theirs', async () => {
    const w = cmdNewPad('Work')
    const before = usePad.getState().all[w]!.updatedAt
    cmdSetPadCount(w, false)
    const row = usePad.getState().all[w]!
    expect(row.countHidden).toBe(true)
    expect(row.updatedAt > before).toBe(true)
    await Promise.resolve()
    expect(await getLocalStore().dirtyIds()).toContain(w)
    expect(padList(usePad.getState().all).map((p) => [p.name, p.countShown])).toEqual([['Today', true], ['Inbox', true], ['Later', true], ['Work', false]])
    undo()
    expect(usePad.getState().all[w]!.countHidden).toBe(false)
    // Today and the Inbox are no rows: there is nothing to hide a count on.
    expect(padList(usePad.getState().all).slice(0, 2).map((p) => [p.fixed, p.id])).toEqual([['Today', null], ['Inbox', null]])
  })

  it('what a device hid before it synced moves onto the pad rows once, out of undo; fixed pads are skipped', async () => {
    const w = cmdNewPad('Work')
    await new Promise((r) => setTimeout(r, 0))
    const rows = Object.keys(usePad.getState().all).length
    const saved: Record<string, string> = { 'hissypad.prefs': JSON.stringify({ hiddenCounts: [w, 'Today', 'main', 'gone'] }) }
    initPrefs({ get: (k) => saved[k] ?? null, set: (k, v) => { if (v === null) delete saved[k]; else saved[k] = v } })
    usePad.setState({ all: {}, rows: {}, padId: null, load: 'loading', past: [], future: [] })
    await loadPad()
    expect(usePad.getState().all[w]!.countHidden).toBe(true)
    // What is no pad row is skipped: nothing is made for it, and the fixed tabs show theirs.
    expect(Object.keys(usePad.getState().all)).toHaveLength(rows)
    expect(padList(usePad.getState().all).map((p) => [p.name, p.countShown])).toEqual([['Today', true], ['Inbox', true], ['Later', true], ['Work', false]])
    expect(await getLocalStore().dirtyIds()).toContain(w)
    expect(usePad.getState().past).toHaveLength(0)
    expect(JSON.parse(saved['hissypad.prefs']!)).toEqual({})
  })
})

describe('a hidden pad', () => {
  beforeEach(async () => {
    initPrefs({ get: () => null, set: () => {} })
    reset('A')
    await loadPad()
  })

  it('is left out of the tabs and the jump list until the hidden ones are shown, stays while it is open, and is still a place to move to', () => {
    const sleep = cmdNewPad('Sleep')
    const work = cmdNewPad('Work')
    cmdSetPadHidden(sleep, true)
    const all = () => usePad.getState().all
    const names = () => tabList(all()).map((p) => p.name)
    expect(all()[sleep]!.hidden).toBe(true)
    expect(hiddenPadCount(all())).toBe(1)
    // Work is open: Sleep is out of the lists.
    expect(usePad.getState().padId).toBe(work)
    expect(names()).toEqual(['Inbox', 'Work'])
    expect(jumpList(all()).map((p) => p.label)).toEqual(['Inbox', 'Work'])
    // Move to… still offers it.
    expect(placeList(all()).map((p) => p.label)).toEqual(['Inbox', 'Sleep', 'Work'])
    // Open, it has its tab, so its sheet can be reached.
    openPad(sleep)
    expect(names()).toEqual(['Inbox', 'Sleep', 'Work'])
    expect(tabList(all()).find((p) => p.name === 'Sleep')!.hidden).toBe(true)
    openPad(null)
    expect(names()).toEqual(['Inbox', 'Work'])
    // The lists' "Hidden pads" entry shows them all.
    setHiddenPadsShown(true)
    expect(names()).toEqual(['Inbox', 'Sleep', 'Work'])
    expect(jumpList(all()).map((p) => p.label)).toEqual(['Inbox', 'Sleep', 'Work'])
    setHiddenPadsShown(false)
    cmdSetPadHidden(sleep, false)
    expect(hiddenPadCount(all())).toBe(0)
    expect(names()).toEqual(['Inbox', 'Sleep', 'Work'])
  })
})
