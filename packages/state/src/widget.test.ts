import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { idOf, listPads, setSlot } from '@hissypad/core'
import { shiftDay } from '@hissypad/core/hours'
import { applyAll, dayNow, loadPad, openArchive, openSlot, openToday, todayShown, usePad, zoomTo } from './store'
import { undo } from './history'
import { cmdNewPad, cmdMoveToPad } from './pads'
import { select } from './selection'
import { openPad } from './store'
import { cmdToggleDone } from './commands'
import { setSortTarget } from './sort'
import { loadBoomerangDistance } from './boomerang'
import { cmdWidgetGo, widgetLink, cmdAddToPad, cmdWidgetActions, widgetHourKey, widgetPadName, widgetSnapshot, WIDGET_HOUR, WIDGET_INBOX, WIDGET_MAIN, WIDGET_TODAY } from './widget'
import { resetStore, tableShape } from './testing'

const all = () => usePad.getState().all
const whole = () => tableShape()
const id = (text: string) => idOf(all(), text)
const empty = (padId: string) => ({ id: padId, count: 0, items: [] })
const day = () => dayNow().day

describe('the widget', () => {
  beforeEach(async () => {
    resetStore('A\nB\n  B1\n  B2\n\nC\nD')
    await loadPad()
    await loadBoomerangDistance()
  })

  it('the snapshot lists the pads in tab order with their open top-level lines; the Inbox (the root) is the default', () => {
    let snap = widgetSnapshot()
    // Today is a view, not a pad: it has a key of its own.
    expect(WIDGET_TODAY).toBe('today')
    expect(snap.pads).toEqual([
      { ...empty(WIDGET_TODAY), name: 'Today' },
      { id: WIDGET_MAIN, name: 'Inbox', count: 4, items: [
        { id: id('A'), text: 'A', subs: 0 }, { id: id('B'), text: 'B', subs: 2 }, { id: id('C'), text: 'C', subs: 0 }, { id: id('D'), text: 'D', subs: 0 },
      ] },
    ])
    expect(snap).toMatchObject({ v: 1, inbox: WIDGET_MAIN, left: 'Later', right: 'Today' })
    cmdNewPad('Work')
    openPad(null)
    select([id('C')], id('C'))
    cmdToggleDone()
    snap = widgetSnapshot()
    expect(snap.pads.map((p) => [p.name, p.count])).toEqual([['Today', 0], ['Inbox', 3], ['Work', 0]])
    expect(JSON.parse(JSON.stringify(snap))).toEqual(snap) // plain JSON, as it travels
  })

  it('Today in the snapshot is the day\'s view: its own lines from every pad, then the ones with an hour, and never the Inbox\'s other lines', () => {
    const work = cmdNewPad('Work')
    const w = cmdAddToPad(work, 'w1')
    openPad(null)
    applyAll((rows, ctx) => {
      let out = setSlot(rows, ctx, [id('B'), w], day())
      out = setSlot(out, ctx, [id('D')], `${day()}T15`)
      out = setSlot(out, ctx, [id('A')], `${day()}T09`)
      return setSlot(out, ctx, [id('C')], `${shiftDay(day(), 1)}T09`)
    }, { label: 'test' })
    // B is crossed out where it is shown: in Today.
    openToday()
    select([id('B')], id('B'))
    cmdToggleDone()
    openPad(null)
    const today = widgetSnapshot().pads[0]!
    expect(today).toEqual({ id: WIDGET_TODAY, name: 'Today', count: 3, items: [
      { id: id('B'), text: 'B', subs: 2, state: 'done' }, { id: w, text: 'w1', subs: 0 },
      { id: id('A'), text: 'A', subs: 0 }, { id: id('D'), text: 'D', subs: 0 },
    ] })
    // A pad still lists its lines that have a day; the Inbox leaves them out, as its view
    // in the app does, the one given to a later day too.
    expect(widgetSnapshot().pads.map((p) => [p.name, p.count])).toEqual([['Today', 3], ['Inbox', 0], ['Work', 1]])
    expect(widgetSnapshot().pads[1]!.items).toEqual([])
  })

  it('the Current hour\'s + makes a line at the top of the Inbox in the hour it is now: the first of the hour\'s', () => {
    const key = widgetHourKey()
    applyAll((rows, ctx) => setSlot(rows, ctx, [id('C')], key), { label: 'test' })
    const made = cmdAddToPad(WIDGET_HOUR, ' now ')
    expect(all()[made]).toMatchObject({ text: 'now', parentId: null, slot: key })
    expect(widgetPadName(WIDGET_HOUR)).toBe('This hour')
    const snap = widgetSnapshot()
    expect(snap.hours[key]!.items.map((i) => i.text)).toEqual(['now', 'C'])
    // Neither is the Inbox's to list.
    expect(snap.pads[1]!.items.map((i) => i.text)).toEqual(['A', 'B', 'D'])
  })

  it('Today\'s + makes a line at the top of the Inbox, given to today', () => {
    cmdNewPad('Work')
    const made = cmdAddToPad(WIDGET_TODAY, ' for today ')
    expect(all()[made]).toMatchObject({ text: 'for today', parentId: null, slot: day() })
    expect(whole()).toBe('for today\nA\nB\n  B1\n  B2\n\nC\nD\n@Work\n  ')
    expect(widgetPadName(WIDGET_TODAY)).toBe('Today')
    expect(widgetSnapshot().pads[0]).toMatchObject({ id: WIDGET_TODAY, count: 1, items: [{ id: made, text: 'for today' }] })
    expect(listPads(all()).map((p) => p.text)).toEqual(['Work'])
    undo()
    expect(all()[made]!.deletedAt).not.toBeNull()
  })

  it('long pads and long lines are cut to what a widget can show', () => {
    const many = Array.from({ length: 40 }, (_, i) => `line ${i}`).join('\n')
    resetStore(`${'x'.repeat(300)}\n${many}`)
    return loadPad().then(() => {
      const main = widgetSnapshot().pads.find((p) => p.id === WIDGET_MAIN)!
      expect(main.count).toBe(41)
      expect(main.items).toHaveLength(25)
      expect(main.items[0]!.text).toHaveLength(140)
      expect(main.items[0]!.text.endsWith('…')).toBe(true)
    })
  })

  it('the targets in the snapshot follow the Sort settings; right is always Today', () => {
    const work = cmdNewPad('Work')
    setSortTarget(work)
    expect(widgetSnapshot()).toMatchObject({ left: 'Work', right: 'Today' })
  })

  it('queued buttons apply in order, from whichever pad the line is in, one undo step each', () => {
    const work = cmdNewPad('Work')
    openPad(null)
    select([id('A'), id('B')], id('A'))
    cmdMoveToPad(work)
    const depth = usePad.getState().past.length
    expect(cmdWidgetActions([{ id: id('A'), dir: 'left' }, { id: id('B'), dir: 'up' }, { id: id('C'), dir: 'right' }])).toBe(3)
    // Left sends A out until tomorrow; up gives B to today, crossed out, where it is; right gives C to today.
    expect(whole()).toBe(`\nC\nD\n@Work\n  ~B\n    B1\n    B2\n  \n>${shiftDay(day(), 1)} A`)
    expect(all()[id('B')]).toMatchObject({ parentId: work, slot: day(), done: true })
    expect(all()[id('C')]).toMatchObject({ parentId: null, slot: day() })
    expect(usePad.getState().past).toHaveLength(depth + 3)
    expect(usePad.getState().padId).toBeNull() // the pad shown does not change
    undo()
    expect(all()[id('C')]).toMatchObject({ parentId: null, slot: null })
  })

  it('a press on a line that is gone, pressed twice, or malformed is skipped', () => {
    expect(cmdWidgetActions([{ id: 'missing', dir: 'left' }, { id: id('A'), dir: 'sideways' as 'left' }, null as never])).toBe(0)
    const depth = usePad.getState().past.length
    cmdWidgetActions([{ id: id('A'), dir: 'right' }, { id: id('A'), dir: 'right' }])
    cmdWidgetActions([{ id: id('A'), dir: 'up' }, { id: id('A'), dir: 'up' }])
    // The second press of each changed nothing: one undo step for right, one for up.
    expect(usePad.getState().past).toHaveLength(depth + 2)
    expect(whole()).toBe('~A\nB\n  B1\n  B2\n\nC\nD')
    expect(all()[id('A')]).toMatchObject({ done: true, slot: day(), parentId: null })
  })

  it('a second press of the same button is not counted as applied', () => {
    expect(cmdWidgetActions([{ id: id('A'), dir: 'right' }, { id: id('A'), dir: 'right' }])).toBe(1)
    expect(cmdWidgetActions([{ id: id('A'), dir: 'up' }, { id: id('A'), dir: 'up' }])).toBe(1)
    expect(cmdWidgetActions([{ id: id('B'), dir: 'left' }, { id: id('B'), dir: 'left' }])).toBe(1)
  })

  it('+ adds a line at the top of the pad the widget shows; Main, the old Inbox key or a pad that is gone mean the Inbox', () => {
    const work = cmdNewPad('Work')
    expect(cmdAddToPad(work, '  buy milk ')).not.toBe('')
    expect(cmdAddToPad(work, 'second')).not.toBe('')
    expect(cmdAddToPad(WIDGET_MAIN, 'top of main')).not.toBe('')
    expect(cmdAddToPad(WIDGET_INBOX, 'from siri')).not.toBe('')
    expect(cmdAddToPad('gone', 'also main')).not.toBe('')
    expect(cmdAddToPad(work, '   ')).toBe('')
    expect(whole()).toBe('also main\nfrom siri\ntop of main\nA\nB\n  B1\n  B2\n\nC\nD\n@Work\n  second\n  buy milk\n  ')
    expect([widgetPadName(work), widgetPadName(WIDGET_MAIN), widgetPadName(WIDGET_INBOX), widgetPadName('gone')]).toEqual(['Work', 'Inbox', 'Inbox', 'Inbox'])
    // Each add is one undo step, and none makes a pad.
    undo()
    expect(whole().startsWith('from siri\n')).toBe(true)
    expect(listPads(all()).map((p) => p.text)).toEqual(['Work'])
  })

  it('a line the watch also sends itself is made as the watch made it: its id, its rank, its stamp', () => {
    const given = '3c1f7c1e-8a52-4a51-9d0e-1c2d3e4f5a6b'
    const at = Date.parse('2026-12-04T03:00:00.123Z')
    expect(cmdWidgetActions([{ dir: 'add', id: given, pad: WIDGET_MAIN, text: 'paper bags', at, rank: 'Yzz' }])).toBe(1)
    // The same write as the watch's own, so the server keeps whichever came first and a
    // newer edit made elsewhere still wins over this one.
    expect(all()[given]).toMatchObject({ text: 'paper bags', parentId: null, rank: 'Yzz', updatedAt: '2026-12-04T03:00:00.123Z' })
    expect(whole().startsWith('paper bags\nA\n')).toBe(true)
    // Delivered again after the line is here (the watch's send got through and was pulled): nothing.
    expect(cmdWidgetActions([{ dir: 'add', id: given, pad: WIDGET_MAIN, text: 'paper bags', at, rank: 'Yzz' }])).toBe(0)
    // For a pad that is gone the line goes to the Inbox as a new write, not with the watch's rank.
    const other = '4d1f7c1e-8a52-4a51-9d0e-1c2d3e4f5a6b'
    expect(cmdWidgetActions([{ dir: 'add', id: other, pad: 'gone', text: 'elsewhere', at, rank: 'a5' }])).toBe(1)
    expect(all()[other]!.rank).not.toBe('a5')
    expect(all()[other]!.updatedAt).not.toBe('2026-12-04T03:00:00.123Z')
  })

  it('a line added through Siri keeps the id it was given, so a later press on it finds it', () => {
    const given = '0b6f7c1e-8a52-4a51-9d0e-1c2d3e4f5a6b'
    expect(cmdWidgetActions([
      { dir: 'add', id: given, pad: WIDGET_INBOX, text: ' call mum ' },
      { dir: 'up', id: given },
    ])).toBe(2)
    expect(all()[given]).toMatchObject({ text: 'call mum', done: true })
    // Up gives it to today where it is, in the Inbox.
    expect(all()[given]).toMatchObject({ parentId: null, slot: day() })
    // The same add delivered twice, a blank one and a malformed one do nothing; an id
    // that is not a uuid still adds the line, under a fresh id.
    expect(cmdWidgetActions([
      { dir: 'add', id: given, pad: WIDGET_INBOX, text: 'call mum' },
      { dir: 'add', id: '11111111-2222-4333-8444-555555555555', pad: WIDGET_INBOX, text: '   ' },
      { dir: 'add', id: 'x', pad: WIDGET_INBOX, text: 3 as unknown as string },
    ])).toBe(0)
    expect(cmdWidgetActions([{ dir: 'add', id: 'not-a-uuid', pad: WIDGET_MAIN, text: 'loose' }])).toBe(1)
    expect(all()['not-a-uuid']).toBeUndefined()
    expect(whole().startsWith('loose\n~call mum\nA\n')).toBe(true)
  })

  it('a line Siri was told a time or a pad for lands there: the slot as it was said, done when the time was over', () => {
    const work = cmdNewPad('Work')!
    openPad(null)
    const ids = ['1a6f7c1e-8a52-4a51-9d0e-1c2d3e4f5a6b', '2a6f7c1e-8a52-4a51-9d0e-1c2d3e4f5a6b', '3a6f7c1e-8a52-4a51-9d0e-1c2d3e4f5a6b', '4a6f7c1e-8a52-4a51-9d0e-1c2d3e4f5a6b'] as const
    expect(cmdWidgetActions([
      { dir: 'add', id: ids[0], pad: WIDGET_INBOX, text: 'for the day', slot: '2026-12-25' },
      { dir: 'add', id: ids[1], pad: work, text: 'at three', slot: '2026-12-25T15' },
      { dir: 'add', id: ids[2], pad: WIDGET_INBOX, text: 'this morning', slot: '2026-12-24T09', done: true },
      { dir: 'add', id: ids[3], pad: WIDGET_INBOX, text: 'tonight', slot: '2026-12-24N' },
    ])).toBe(4)
    expect(all()[ids[0]]).toMatchObject({ parentId: null, slot: '2026-12-25', done: false })
    // Time and pad are two things: the line is the pad's, with its hour.
    expect(all()[ids[1]]).toMatchObject({ parentId: work, slot: '2026-12-25T15', done: false })
    expect(all()[ids[2]]).toMatchObject({ parentId: null, slot: '2026-12-24T09', done: true })
    expect(all()[ids[2]]!.doneAt).not.toBeNull()
    expect(all()[ids[3]]).toMatchObject({ parentId: null, slot: '2026-12-24N' })
    // A slot that is no day, night or single hour is left off: the line is still added.
    const odd = '5a6f7c1e-8a52-4a51-9d0e-1c2d3e4f5a6b'
    expect(cmdWidgetActions([{ dir: 'add', id: odd, pad: WIDGET_INBOX, text: 'odd', slot: 'soon' }])).toBe(1)
    expect(all()[odd]).toMatchObject({ parentId: null, slot: null })
    // The snapshot says the day start, for Siri's own reading of "today".
    expect(widgetSnapshot().start).toBe(dayNow().start)
  })

  it('a Done from the watch crosses the line out where it is, once', () => {
    expect(cmdWidgetActions([{ dir: 'done', id: id('B') }, { dir: 'done', id: id('B') }, { dir: 'done', id: 'missing' }])).toBe(1)
    expect(whole()).toBe('A\n~B\n  B1\n  B2\n\nC\nD')
    expect(all()[id('B')]!.doneAt).not.toBeNull()
    // It stays in the list, crossed out, and is no longer counted.
    const main = widgetSnapshot().pads.find((p) => p.id === WIDGET_MAIN)!
    expect(main.items.map((i) => [i.text, i.state])).toEqual([['A', undefined], ['B', 'done'], ['C', undefined], ['D', undefined]])
    expect(main.count).toBe(3)
    undo()
    expect(all()[id('B')]!.done).toBe(false)
  })

  it('a bullet tapped on a widget puts the line in that state, one undo step each; the same state twice is skipped', () => {
    expect(cmdWidgetActions([
      { dir: 'state', id: id('A'), state: 'doing' },
      { dir: 'state', id: id('A'), state: 'doing' },
      { dir: 'state', id: id('C'), state: 'done' },
      { dir: 'state', id: 'missing', state: 'done' },
      { dir: 'state', id: id('D'), state: 'sideways' as 'done' },
    ])).toBe(2)
    expect(all()[id('A')]).toMatchObject({ doing: true, done: false })
    expect(all()[id('C')]).toMatchObject({ doing: false, done: true })
    const main = widgetSnapshot().pads.find((p) => p.id === WIDGET_MAIN)!
    // Doing gives A no hour, so it stays the Inbox's to list.
    expect(main.items.map((i) => [i.text, i.state ?? 'open'])).toEqual([['A', 'doing'], ['B', 'open'], ['C', 'done'], ['D', 'open']])
    expect(all()[id('A')]!.slot).toBeNull()
    expect(cmdWidgetActions([{ dir: 'state', id: id('C'), state: 'open' }])).toBe(1)
    expect(all()[id('C')]).toMatchObject({ done: false, doneAt: null })
    undo()
    expect(all()[id('C')]!.done).toBe(true)
  })

  afterEach(() => vi.useRealTimers())

  it('the snapshot holds each hour from this one on that has lines: the lines put in it and what is under them', () => {
    const now = new Date(2026, 10, 25, 14, 30)
    vi.useFakeTimers({ toFake: ['Date'] }).setSystemTime(now)
    const put = (text: string, slot: string) => applyAll((rows, ctx) => setSlot(rows, ctx, [id(text)], slot), { label: 'test' })
    put('B', '2026-11-25T14')
    put('D', '2026-11-25T14+2')
    put('A', '2026-11-25T13') // an hour that is over
    put('C', '2026-11-26T09')
    cmdWidgetActions([{ dir: 'state', id: id('B1'), state: 'done' }, { dir: 'state', id: id('D'), state: 'doing' }])
    const category = (cat: string) => (cat === 'deep' ? { label: 'Deep work', icon: '', light: '#111111', dark: '#eeeeee' } : undefined)
    const { hours } = widgetSnapshot(all(), { left: null, right: null }, { now, category })
    expect(widgetHourKey(now)).toBe('2026-11-25T14')
    expect(Object.keys(hours)).toEqual(['2026-11-25T14', '2026-11-25T15', '2026-11-26T09'])
    expect(hours['2026-11-25T14']).toEqual({
      items: [
        { id: id('B'), text: 'B', subs: 2 },
        { id: id('B1'), text: 'B1', subs: 0, state: 'done', depth: 1 },
        { id: id('B2'), text: 'B2', subs: 0, depth: 1 },
        { id: id('D'), text: 'D', subs: 0, state: 'doing' },
      ],
    })
    // The next hour starts with D, which has no category.
    expect(hours['2026-11-25T15']).toEqual({ items: [{ id: id('D'), text: 'D', subs: 0, state: 'doing' }] })
    // A line marked done stays in its hour.
    cmdWidgetActions([{ dir: 'state', id: id('B'), state: 'done' }])
    expect(widgetSnapshot(all(), { left: null, right: null }, { now }).hours['2026-11-25T14']!.items.map((i) => i.state ?? 'open')).toEqual(['done', 'done', 'open', 'doing'])
  })

  // ---- a tap on a widget ---------------------------------------------------------------

  it('reads a widget\'s links, and leaves the others alone', () => {
    expect(widgetLink('hissypad://pad?pad=today')).toEqual({ to: 'pad', pad: 'today' })
    expect(widgetLink('hissypad://pad')).toEqual({ to: 'pad', pad: WIDGET_MAIN })
    expect(widgetLink('hissypad://add?pad=hour')).toEqual({ to: 'add', pad: 'hour' })
    expect(widgetLink('hissypad://hours')).toEqual({ to: 'hours' })
    expect(widgetLink('hissypad://line?id=a%20b&pad=main')).toEqual({ to: 'line', id: 'a b', pad: 'main' })
    expect(widgetLink('hissypad://line?pad=x&id=y')).toEqual({ to: 'line', id: 'y', pad: 'x' })
    // A line's link with no line is the widget's own.
    expect(widgetLink('hissypad://line?pad=x')).toEqual({ to: 'pad', pad: 'x' })
    for (const other of ['hissypad://auth?code=1', 'hissypad://card?id=1', 'hissypad://expo-sharing', 'hissypad://padding', 'hissypad://hours-off', 'https://pad']) {
      expect(widgetLink(other)).toBeNull()
    }
  })

  it('a tap on a widget shows its pad, Today or Hours, from wherever the app was', () => {
    const work = cmdNewPad('Work')!
    openPad(null)
    const shown = () => usePad.getState()
    // From an open hour (the Hours mode) to a pad.
    openSlot('2026-11-25T14')
    expect(cmdWidgetGo({ to: 'pad', pad: work })).toBe('pad')
    expect(shown()).toMatchObject({ padId: work, slotId: null, dayId: null })
    // From the Archive, and from a line zoomed into (a card), to the Inbox.
    openArchive()
    expect(cmdWidgetGo({ to: 'pad', pad: WIDGET_MAIN })).toBe('pad')
    expect(shown()).toMatchObject({ padId: null, archive: false })
    zoomTo(id('B'))
    expect(cmdWidgetGo({ to: 'pad', pad: WIDGET_INBOX })).toBe('pad')
    expect(shown()).toMatchObject({ padId: null, zoomId: null })
    // A pad that is gone is the Inbox.
    openPad(work)
    expect(cmdWidgetGo({ to: 'pad', pad: 'no-such-pad' })).toBe('pad')
    expect(shown().padId).toBeNull()
    // Today is the day's view, Hours no view of the store's.
    expect(cmdWidgetGo({ to: 'pad', pad: WIDGET_TODAY })).toBe('today')
    expect(todayShown()).toBe(true)
    expect(cmdWidgetGo({ to: 'hours' })).toBe('hours')
    expect(cmdWidgetGo({ to: 'pad', pad: WIDGET_HOUR })).toBe('hours')
    expect(todayShown()).toBe(true)
    // An add ends on the screen the new item will be on.
    expect(cmdWidgetGo({ to: 'add', pad: work })).toBe('pad')
    expect(shown()).toMatchObject({ padId: work, dayId: null })
    expect(cmdWidgetGo({ to: 'add', pad: WIDGET_TODAY })).toBe('today')
    expect(cmdWidgetGo({ to: 'add', pad: WIDGET_HOUR })).toBe('hours')
  })

  it('a tap on a line of a widget goes to the line and selects it', () => {
    const work = cmdNewPad('Work')!
    openPad(null)
    select([id('C')], id('C'))
    cmdMoveToPad(work)
    openPad(null)
    const shown = () => usePad.getState()
    // A pad's line, from another pad.
    expect(cmdWidgetGo({ to: 'line', id: id('C'), pad: work })).toBe('pad')
    expect(shown()).toMatchObject({ padId: work, selection: [id('C')] })
    expect(shown().reveal?.id).toBe(id('C'))
    // Today's line stays in Today, though it lives in a pad.
    applyAll((rows, ctx) => setSlot(rows, ctx, [id('C'), id('A')], day()), { label: 'test' })
    openPad(null)
    expect(cmdWidgetGo({ to: 'line', id: id('C'), pad: WIDGET_TODAY })).toBe('today')
    expect(todayShown()).toBe(true)
    expect(shown().selection).toEqual([id('C')])
    // An Inbox line the widget was drawn with, given to today since: the Inbox still has it,
    // among its scheduled lines.
    openPad(work)
    expect(cmdWidgetGo({ to: 'line', id: id('A'), pad: WIDGET_MAIN })).toBe('pad')
    expect(shown()).toMatchObject({ padId: null, dayId: null, selection: [id('A')] })
    // The Current hour's line is in the hour Hours opens on.
    expect(cmdWidgetGo({ to: 'line', id: id('A'), pad: WIDGET_HOUR })).toBe('hours')
    // A line that is gone leaves the widget's pad, or Today.
    expect(cmdWidgetGo({ to: 'line', id: 'gone', pad: work })).toBe('pad')
    expect(shown()).toMatchObject({ padId: work, dayId: null, selection: [] })
    expect(cmdWidgetGo({ to: 'line', id: 'gone', pad: WIDGET_TODAY })).toBe('today')
    expect(shown().selection).toEqual([])
  })
})
