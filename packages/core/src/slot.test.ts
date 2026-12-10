import { describe, expect, it } from 'vitest'
import { REPEAT_DAY, nightKey, nightSlot, dayKey, dayPlace, daySlot, lateLabel, parseDayKey, parseSlot, slotDoingHour, slotHolds, slotCounts, slotsOpen, slotsUndone, slotCovers, slotDoneElsewhere, slotDoneExtra, slotHours, slotKey, slotOfHours, slotRuns, lineOrder, scopeSlot, slotChip, slotLabel, slotLeftovers, slotLines, slotProgress, slotCurrent, slotPast, slotShown, slotTops, unscopeSlot } from './slot'
import type { NodeRow, Rows } from './types'
import { buildIndex, homeNumbers, listNumbers } from './tree'
import { toOutline, toOutlineHtml } from './paste'
import { insertAt, moveNodes, setText } from './ops'
import { changedRows } from './sync/store'
import { idOf, pad, testCtx } from './testing'
import { flatten } from './tree'
import { hourCard } from './slot'

const row = (id: string, slot: string | null, done = false): NodeRow => ({
  id, parentId: null, rank: id, text: id, done, doneAt: null, doing: false, cancelled: false, collapsed: false, numbered: false, header: false, divider: false, pad: false,
  slot, pinned: false, countHidden: false, icon: null, color: null, hidden: false, laterRank: null, slotRank: null, due: null, fresh: false, repeat: null, origin: null, updatedAt: '2026-11-24T00:00:00.000Z', deletedAt: null, trashed: false,
})
const table = (...rs: NodeRow[]): Rows => Object.fromEntries(rs.map((r) => [r.id, r]))

describe('a run of hours', () => {
  it('writes a single hour as before and a run with how many hours', () => {
    expect(slotKey('2026-11-24', 14)).toBe('2026-11-24T14')
    expect(slotKey('2026-11-24', 14, 1)).toBe('2026-11-24T14')
    expect(slotKey('2026-11-24', 14, 3)).toBe('2026-11-24T14+3')
    expect(parseSlot('2026-11-24T14+3')).toEqual({ day: '2026-11-24', hour: 14, hours: 3 })
    expect(parseSlot('2026-11-24T14')).toEqual({ day: '2026-11-24', hour: 14, hours: 1 })
    expect(parseSlot('2026-11-24T14+0')).toBeNull()
    expect(parseSlot('2026-11-24T14+25')).toBeNull()
  })

  it('lists the hours it covers, past midnight and month end', () => {
    expect(slotHours('2026-11-24T14+3')).toEqual(['2026-11-24T14', '2026-11-24T15', '2026-11-24T16'])
    expect(slotHours('2026-11-30T22+3')).toEqual(['2026-11-30T22', '2026-11-30T23', '2026-12-01T00'])
    expect(slotCovers('2026-11-30T22+3', '2026-12-01T00')).toBe(true)
    expect(slotCovers('2026-11-30T22+3', '2026-12-01T01')).toBe(false)
    expect(slotCovers('2026-11-30T22', '2026-11-30T22')).toBe(true)
  })

  it('counts a line in every hour of its run and lists it there', () => {
    const all = table(row('a', '2026-11-24T14+2'), row('b', '2026-11-24T15', true))
    expect(slotCounts(all)).toEqual({
      '2026-11-24T14': { done: 0, open: 1 },
      '2026-11-24T15': { done: 1, open: 1 },
    })
    expect(slotLines(all, '2026-11-24T15').map((r) => r.id)).toEqual(['a', 'b'])
  })

  it('keeps an archived line in its hours, counted and listed', () => {
    const gone = { ...row('a', '2026-11-24T14', true), deletedAt: '2026-11-24T15:00:00.000Z' }
    const all = table(gone, row('b', '2026-11-24T14'))
    expect(slotCounts(all)).toEqual({ '2026-11-24T14': { done: 1, open: 1 } })
    // The hours with a line still to do.
    expect([...slotsOpen(all)]).toEqual(['2026-11-24T14'])
    // Where it was in its pad, not after the live ones, and as the row is stored.
    expect(slotLines(all, '2026-11-24T14').map((r) => r.id)).toEqual(['a', 'b'])
    expect(slotLines(all, '2026-11-24T14')[0]!.deletedAt).toBe('2026-11-24T15:00:00.000Z')
  })

  it('leaves a line being done out of the hours with a line left behind', () => {
    const all = table({ ...row('a', '2026-11-24T14'), doing: true }, row('b', '2026-11-24T15'), row('c', '2026-11-24T16', true))
    expect([...slotsOpen(all)]).toEqual(['2026-11-24T14', '2026-11-24T15'])
    expect([...slotsUndone(all)]).toEqual(['2026-11-24T15'])
  })

  it('reads to the hour it ends at', () => {
    expect(slotLabel('2026-11-24T14+3', '2026-11-24')).toBe('Today 2pm-5pm')
    expect(slotLabel('2026-11-24T22+4', '2026-11-24')).toBe('Today 10pm-2am')
    expect(slotLabel('2026-11-24T09', '2026-11-24')).toBe('Today 9am')
    expect(slotLabel('2026-11-24T09', '2026-11-24', 0, '2026-11-24T09')).toBe('Now 9am')
    expect(slotLabel('2026-11-24T14+3', '2026-11-24', 0, '2026-11-24T15')).toBe('Now 2pm-5pm')
    expect(slotLabel('2026-11-23T22+4', '2026-11-24', 0, '2026-11-24T01')).toBe('Now 10pm-2am')
    expect(slotLabel('2026-11-24T14', '2026-11-24', 0, '2026-11-24T15')).toBe('Today 2pm')
    expect(slotLabel('2026-11-24T09,2026-11-24T15', '2026-11-24', 0, '2026-11-24T15')).toBe('Today 9am, 3pm')
    expect(slotChip('2026-11-24T15', undefined, new Date(2026, 10, 24, 15, 20))).toBe('Now 3pm')
    expect(slotChip('2026-11-24', '2026-11-24', new Date(2026, 10, 24, 15, 20))).toBe('Today')
    expect(slotLabel('2026-11-23T09', '2026-11-24')).toBe('Yesterday 9am')
    expect(slotLabel('2026-11-25T14+2', '2026-11-24')).toBe('Tomorrow 2pm-4pm')
    // Across a month and a year end.
    expect(slotLabel('2026-12-01T09', '2026-11-30')).toBe('Tomorrow 9am')
    expect(slotLabel('2026-12-31T09', '2027-01-01')).toBe('Yesterday 9am')
  })

  it('holds hours that are apart as runs with commas between them', () => {
    // However they were picked: sorted, each once, neighbours joined, over midnight too.
    expect(slotOfHours(['2026-11-24T14', '2026-11-24T09', '2026-11-24T15', '2026-11-24T09'])).toBe('2026-11-24T09,2026-11-24T14+2')
    expect(slotOfHours(['2026-11-25T00', '2026-11-24T23'])).toBe('2026-11-24T23+2')
    expect(slotOfHours(['2026-11-24T09'])).toBe('2026-11-24T09')
    expect(slotOfHours([])).toBeNull()
    const apart = '2026-11-24T09,2026-11-24T14+2'
    expect(slotRuns(apart)).toEqual([{ day: '2026-11-24', hour: 9, hours: 1 }, { day: '2026-11-24', hour: 14, hours: 2 }])
    expect(slotHours(apart)).toEqual(['2026-11-24T09', '2026-11-24T14', '2026-11-24T15'])
    expect(slotCovers(apart, '2026-11-24T15')).toBe(true)
    expect(slotCovers(apart, '2026-11-24T10')).toBe(false)
    // It is not one hour or one run, and a part that does not read spoils the lot.
    expect(parseSlot(apart)).toBeNull()
    expect(slotRuns('2026-11-24T09,nonsense')).toEqual([])
    expect(slotLabel(apart, '2026-11-24')).toBe('Today 9am, 2pm-4pm')
    expect(slotLabel('2026-11-24T09,2026-11-24T14,2026-11-25T08', '2026-11-24')).toBe('Today 9am, 2pm; Tomorrow 8am')
  })
})

describe('lines crossed out during an hour', () => {
  // Local time, as the slots are: 2:10pm and 3:40pm on 24 Nov.
  const at = (h: number, m: number) => new Date(2026, 10, 24, h, m).toISOString()
  const done = (id: string, slot: string | null, when: string, extra: Partial<NodeRow> = {}): NodeRow =>
    ({ ...row(id, slot, true), doneAt: when, ...extra })

  it('counts them by the hour they were crossed out, cleared ones too, leaving out the ones assigned there', () => {
    const all = table(
      done('a', null, at(14, 10)),
      done('b', '2026-11-23T09', at(14, 50)),
      done('c', '2026-11-24T14', at(14, 20)),          // assigned to 2pm: already in 2pm's count
      done('d', '2026-11-24T13+2', at(14, 5)),         // a run that takes in 2pm: same
      done('e', null, at(15, 40), { deletedAt: at(16, 0) }), // cleared since: still counts
      done('f', null, at(15, 41), { text: '  ' }),     // blank: never
      done('g', null, at(15, 42), { pad: true }),      // a pad row: never
      { ...row('h', null, true), doneAt: null },       // crossed out before doneAt existed
      row('i', null),                                  // open
    )
    expect(slotDoneExtra(all)).toEqual({ '2026-11-24T14': 2, '2026-11-24T15': 1 })
    // The lines themselves, in the order they were crossed out.
    const lines = slotDoneElsewhere(all)
    expect(lines['2026-11-24T14']!.map((r) => r.id)).toEqual(['a', 'b'])
    expect(lines['2026-11-24T15']!.map((r) => r.id)).toEqual(['e'])
  })
})

describe("an hour's current item", () => {
  const H = '2026-11-24T14'
  it('is its first line left to do, and says how many are left', () => {
    const all = table(row('a', H, true), { ...row('b', H), divider: true }, row('c', H), row('d', H), row('e', '2026-11-24T15'))
    expect(slotCurrent(all, H)).toMatchObject({ line: { id: 'c' }, left: 2 })
    expect(slotCurrent(all, '2026-11-24T15')).toMatchObject({ line: { id: 'e' }, left: 1 })
  })
  it('is never an archived line, and is nothing once all are done', () => {
    const all = table({ ...row('a', H), deletedAt: '2026-11-24T01:00:00.000Z' }, row('b', H, true))
    expect(slotCurrent(all, H)).toEqual({ line: undefined, left: 0 })
    expect(slotCurrent(table(), H)).toEqual({ line: undefined, left: 0 })
  })
})

describe('an hour as a pad of its own', () => {
  const H = '2026-11-24T14'
  const under = (id: string, parentId: string, over: Partial<NodeRow> = {}): NodeRow => ({ ...row(id, null), parentId, ...over })

  it('lists a line that sits under another line of the same hour once, under it', () => {
    const all = table(row('a', H), under('a1', 'a', { slot: H }), row('b', H))
    expect(slotTops(all, H).map((r) => r.id)).toEqual(['a', 'b'])
    expect(slotTops(all, '2026-11-24T15')).toEqual([])
  })

  it('counts its own lines only, never what is under them', () => {
    const one = table(row('a', H), under('a1', 'a', { done: true }), under('a2', 'a'))
    expect(slotProgress(one, H)).toMatchObject({ top: { id: 'a' }, more: 0, count: { done: 0, open: 1 } })
    const many = table(row('a', H), under('a1', 'a', { done: true }), row('b', H, true), row('c', H, true))
    expect(slotProgress(many, H)).toMatchObject({ top: { id: 'a' }, more: 2, count: { done: 2, open: 1 } })
    // A divider is not an item: never the top, never counted.
    expect(slotProgress(table({ ...row('0', H), divider: true }, row('a', H), row('b', H)), H)).toMatchObject({ top: { id: 'a' }, more: 1 })
    // A line under another line of the same hour is listed under it, not counted beside it.
    expect(slotProgress(table(row('a', H), under('a1', 'a', { slot: H, done: true })), H).count).toEqual({ done: 0, open: 1 })
    expect(slotProgress(table(), H)).toEqual({ top: undefined, more: 0, count: { done: 0, open: 0 } })
  })
})

describe('the order of an hour\'s lines', () => {
  const H = '2026-11-24T14'
  const pad = (id: string, name: string, rank: string): NodeRow => ({ ...row(id, null), text: name, rank, pad: true })
  const inPad = (id: string, padId: string, rank: string): NodeRow => ({ ...row(id, H), parentId: padId, rank })

  it('goes by pad (the Inbox, then the pads as their tabs run), then down the pad', () => {
    const all = table(
      pad('ph', 'Home', 'a1'), pad('pe', 'Errands', 'a2'), pad('pw', 'Work', 'a3'),
      inPad('w1', 'pw', 'a0'), inPad('h1', 'ph', 'a0'), inPad('e2', 'pe', 'b0'), inPad('e1', 'pe', 'a0'),
      { ...row('i1', H), rank: 'z9' }, { ...row('i0', H, true), rank: 'a0' },
    )
    // A crossed-out line keeps its place: i0 is done and still comes before i1.
    expect(slotLines(all, H).map((r) => r.id)).toEqual(['i0', 'i1', 'h1', 'e1', 'e2', 'w1'])
    // The same table gives the same map, without walking it again.
    expect(lineOrder(all)).toBe(lineOrder(all))
  })

  it('makes a view of the hour: its lines at the root in that order, each with what is under it', () => {
    const all = table(
      pad('ph', 'Home', 'a2'), inPad('h1', 'ph', 'a0'), { ...row('h1a', null), parentId: 'h1' },
      { ...row('i1', H), rank: 'a0' }, { ...row('gone', H), deletedAt: '2026-11-24T10:00:00.000Z' }, { ...row('empty', H), text: '', rank: 'b0' },
    )
    const view = scopeSlot(all, H)
    const roots = Object.values(view.rows).filter((r) => r.parentId === null).sort((a, b) => (a.rank < b.rank ? -1 : 1))
    // An empty line is in the view (it may be about to be typed in), and so is an archived
    // one, alive, where it was in its pad: `archived` says which.
    expect(roots.map((r) => r.id)).toEqual(['i1', 'empty', 'gone', 'h1'])
    expect(view.rows['gone']!.deletedAt).toBeNull()
    expect([...view.archived]).toEqual(['gone'])
    expect(view.rows['h1a']!.parentId).toBe('h1')
    expect(view.homes.get('h1')).toEqual({ parentId: 'ph', rank: 'a0' })
    // An unchanged hour gives the same row objects back.
    expect(scopeSlot(all, H).rows['h1']).toBe(view.rows['h1'])
  })

  it('a new line in an empty hour lands at the top of the Inbox, in that hour', () => {
    const ctx = testCtx()
    const all = table(
      { ...row('i1', null), rank: 'a0' }, { ...row('i2', '2026-11-24T09'), rank: 'a1' },
      pad('ph', 'Home', 'a2'), { ...row('h1', null), parentId: 'ph', rank: 'a0' },
    )
    const view = scopeSlot(all, H)
    expect(view.rows).toEqual({})
    const made = insertAt(view.rows, ctx, { parentId: null, afterId: null }, 'new')
    const back = unscopeSlot(all, H, view, changedRows(view.rows, made.rows))
    expect(back.map((r) => [r.text, r.parentId, r.slot])).toEqual([['new', null, H]])
    expect(back[0]!.rank < 'a0').toBe(true)
    // Two made at once keep their order, both above what the Inbox holds.
    const two = insertAt(made.rows, ctx, { parentId: null, afterId: made.newId }, 'next')
    const both = unscopeSlot(all, H, view, changedRows(view.rows, two.rows))
    expect(both.map((r) => [r.text, r.parentId, r.slot])).toEqual([['new', null, H], ['next', null, H]])
    expect(both[0]!.rank < both[1]!.rank && both[1]!.rank < 'a0').toBe(true)
  })
})

describe('a day with no hour', () => {
  it('is the day alone, and reads as no hours', () => {
    expect(daySlot('2026-11-29')).toBe('2026-11-29')
    expect([daySlot('2026-11-29T09'), daySlot('2026-11-29T09+2'), daySlot(''), daySlot(null), daySlot(undefined), daySlot('soon')]).toEqual([null, null, null, null, null, null])
    expect(slotRuns('2026-11-29')).toEqual([])
    expect(slotHours('2026-11-29')).toEqual([])
    expect(parseSlot('2026-11-29')).toBeNull()
    expect(slotCovers('2026-11-29', '2026-11-29T09')).toBe(false)
    // It is in no hour's count and no hour's list.
    const all = table(row('a', '2026-11-29'))
    expect(slotCounts(all)).toEqual({})
    expect(slotLines(all, '2026-11-29T00')).toEqual([])
  })

  it('says Today, Yesterday, Tomorrow or the date', () => {
    expect(slotLabel('2026-11-29', '2026-11-29')).toBe('Today')
    expect(slotLabel('2026-11-28', '2026-11-29')).toBe('Yesterday')
    expect(slotLabel('2026-11-30', '2026-11-29')).toBe('Tomorrow')
    expect(slotLabel('2026-12-01', '2026-11-30')).toBe('Tomorrow')
    expect(slotLabel('2026-12-05', '2026-11-29')).toBe('Sat, Dec 5')
    expect(slotLabel('2026-11-29')).toBe('Sun, Nov 29')
  })

  it('words an hour by the day as Hours draws it', () => {
    const TODAY = '2026-11-29'
    // With days that start at 6am, 1am on the 30th is still the 29th's.
    expect(slotLabel('2026-11-30T01', TODAY, 6)).toBe('Today 1am')
    expect(slotLabel('2026-11-30T07', TODAY, 6)).toBe('Tomorrow 7am')
    expect(slotLabel('2026-11-29T02', TODAY, 6)).toBe('Yesterday 2am')
    expect(slotLabel('2026-11-29T06', TODAY, 6)).toBe('Today 6am')
    expect(slotLabel('2026-11-29T05,2026-11-29T09,2026-11-30T03', TODAY, 6)).toBe('Yesterday 5am; Today 9am, 3am')
    // A run over midnight is one day's; a day alone is the day it says.
    expect(slotLabel('2026-11-29T22+4', TODAY, 6)).toBe('Today 10pm-2am')
    expect(slotLabel('2026-11-30', TODAY, 6)).toBe('Tomorrow')
    // With no day start, by the calendar.
    expect(slotLabel('2026-11-30T01', TODAY)).toBe('Tomorrow 1am')
    expect(slotLabel('2026-11-30T01', TODAY, 0)).toBe('Tomorrow 1am')
  })

  it('words a run that crosses the day start by the day it starts in', () => {
    // 4am to 8am with days that start at 6am: it starts in today, so it is today's (sleep
    // from 2am to 9am is "Today 2am-9am").
    expect(slotLabel('2026-11-30T04+4', '2026-11-29', 6)).toBe('Today 4am-8am')
  })

  it('is past once the day after it has started', () => {
    const at = (d: number, h: number, m = 0) => new Date(2026, 10, d, h, m)
    expect(slotPast('2026-11-24', at(24, 23, 59))).toBe(false)
    expect(slotPast('2026-11-24', at(25, 0))).toBe(true)
    expect(slotPast('2026-11-25', at(24, 12))).toBe(false)
    // With a day that starts at 6, the night after still belongs to it.
    expect(slotPast('2026-11-24', at(25, 5, 59), 6)).toBe(false)
    expect(slotPast('2026-11-24', at(25, 6), 6)).toBe(true)
    expect(slotPast('2026-11-30', new Date(2026, 11, 1, 0))).toBe(true)
  })
})

describe('a day as a view', () => {
  const DAY = '2026-11-29'
  const K = parseDayKey(dayKey(DAY, 6))!
  const local = (d: number, h: number) => new Date(2026, 10, d, h).toISOString()

  it('has a key with the day, the hour it starts at and a part', () => {
    expect(dayKey(DAY, 6)).toBe('2026-11-29@6')
    expect(dayKey(DAY, 0, 'own')).toBe('2026-11-29@0:own')
    expect(parseDayKey('2026-11-29@6')).toEqual({ day: DAY, start: 6, part: null })
    expect(parseDayKey('2026-11-29@6:scheduled')).toEqual({ day: DAY, start: 6, part: 'scheduled' })
    expect([parseDayKey('2026-11-29T06'), parseDayKey('2026-11-29'), parseDayKey('2026-11-29@6:other'), parseDayKey(null), parseDayKey('')]).toEqual([null, null, null, null, null])
  })

  it('holds a line given to the day as one of its own, and a line with an hour in it as scheduled', () => {
    expect(dayPlace(row('a', DAY), K)).toEqual({ part: 'own', late: 0, first: '' })
    expect(dayPlace(row('a', `${DAY}T09`), K)).toEqual({ part: 'scheduled', late: 0, first: `${DAY}T09` })
    // A run that starts before the day: the first hour it has in the day.
    expect(dayPlace(row('a', `${DAY}T04+4`), K)).toEqual({ part: 'scheduled', late: 0, first: `${DAY}T06` })
    expect(dayPlace(row('a', `2026-11-28T09,${DAY}T14`), K)).toEqual({ part: 'scheduled', late: 0, first: `${DAY}T14` })
    // Crossed out or not, archived or not: the day it was given to keeps it.
    expect(dayPlace(row('a', DAY, true), K)).toEqual({ part: 'own', late: 0, first: '' })
    expect(dayPlace({ ...row('a', `${DAY}T09`), deletedAt: local(29, 10) }, K)?.part).toBe('scheduled')
    expect([dayPlace(row('a', null), K), dayPlace(undefined, K), dayPlace({ ...row('a', DAY), pad: true }, K), dayPlace(row('a', 'soon'), K)]).toEqual([null, null, null, null])
  })

  it('an hour before the day start belongs to the day before', () => {
    // 2am on the 30th is the night of the 29th when the day starts at 6.
    expect(dayPlace(row('a', '2026-11-30T02'), K)).toEqual({ part: 'scheduled', late: 0, first: '2026-11-30T02' })
    expect(slotHolds(row('a', '2026-11-30T02'), dayKey(DAY, 6))).toBe(true)
    // And 5am on the 29th is the 28th's: not this day's hour, a day late.
    expect(dayPlace(row('a', `${DAY}T05`), K)).toEqual({ part: 'own', late: 1, first: '|' })
    // On the 30th it is a day late, not one of that day's hours.
    expect(dayPlace(row('a', '2026-11-30T02'), parseDayKey(dayKey('2026-11-30', 6))!)).toEqual({ part: 'own', late: 1, first: '|' })
    // With a day that starts at midnight it is the 30th's: to come.
    expect(dayPlace(row('a', '2026-11-30T02'), parseDayKey(dayKey(DAY, 0))!)).toEqual({ part: 'upcoming', late: 0, first: '~2026-11-30T02' })
    expect(dayPlace(row('a', '2026-11-30T02'), parseDayKey(dayKey('2026-11-30', 0))!)?.part).toBe('scheduled')
  })

  it('keeps a late line that is still open as one of its own, and says how late', () => {
    const key = dayKey(DAY, 6)
    expect(dayPlace(row('a', '2026-11-28'), K)).toEqual({ part: 'own', late: 1, first: '|' })
    expect(dayPlace(row('a', '2026-11-26'), K)).toEqual({ part: 'own', late: 3, first: '|' })
    expect(dayPlace(row('a', '2026-11-26T09+2'), K)).toEqual({ part: 'own', late: 3, first: '|' })
    expect(lateLabel(row('a', '2026-11-28'), key)).toBe('Yesterday')
    expect(lateLabel(row('a', '2026-11-26'), key)).toBe('3 days late')
    expect(lateLabel(row('a', '2026-11-28T10'), key)).toBe('Yesterday')
    // Across a month end.
    expect(lateLabel(row('a', '2026-11-30'), dayKey('2026-12-02', 6))).toBe('2 days late')
    // Not late, not in the day, or no day asked for: nothing to say.
    expect([lateLabel(row('a', DAY), key), lateLabel(row('a', `${DAY}T09`), key), lateLabel(row('a', '2026-11-30'), key), lateLabel(row('a', '2026-11-28'), null), lateLabel(undefined, key), lateLabel(row('a', '2026-11-28'), `${DAY}T09`)]).toEqual(['', '', '', '', '', ''])
  })

  it('a late line crossed out before the day started is not in it; one crossed out during it is', () => {
    const late = (doneAt: string | null): NodeRow => ({ ...row('a', '2026-11-28', true), doneAt })
    expect(dayPlace(late(local(29, 5)), K)).toBeNull()
    expect(dayPlace(late(local(28, 20)), K)).toBeNull()
    expect(dayPlace(late(local(29, 6)), K)).toEqual({ part: 'own', late: 1, first: '|' })
    expect(dayPlace(late(local(29, 15)), K)).toEqual({ part: 'own', late: 1, first: '|' })
    // Crossed out before doneAt existed: not in it.
    expect(dayPlace(late(null), K)).toBeNull()
    expect(slotHolds(late(local(29, 5)), dayKey(DAY, 6))).toBe(false)
    expect(slotHolds(late(local(29, 15)), dayKey(DAY, 6))).toBe(true)
  })

  it('a late archived line is not in it, nor hours kept on the day that never comes', () => {
    expect(dayPlace({ ...row('a', '2026-11-28'), deletedAt: local(29, 9) }, K)).toBeNull()
    expect(dayPlace({ ...row('a', '2026-11-28T09'), deletedAt: local(29, 9) }, K)).toBeNull()
    expect(dayPlace(row('a', `${REPEAT_DAY}T09`), K)).toBeNull()
    expect(dayPlace(row('a', `${REPEAT_DAY}T23+3`), K)).toBeNull()
    expect(slotHolds(row('a', `${REPEAT_DAY}T09`), dayKey(DAY, 6))).toBe(false)
  })

  it('holds a line of a later day as one to come', () => {
    // A later day alone, and hours that are all after the day.
    expect(dayPlace(row('a', '2026-11-30'), K)).toEqual({ part: 'upcoming', late: 0, first: '~2026-11-30' })
    expect(dayPlace(row('a', '2026-11-30T06'), K)).toEqual({ part: 'upcoming', late: 0, first: '~2026-11-30T06' })
    expect(dayPlace(row('a', '2026-12-03T09+2'), K)).toEqual({ part: 'upcoming', late: 0, first: '~2026-12-03T09' })
    // Hours before the day and hours after it, none in it: to come, not late. It goes by
    // the first hour after the day.
    expect(dayPlace(row('a', '2026-11-27T09,2026-12-01T09'), K)).toEqual({ part: 'upcoming', late: 0, first: '~2026-12-01T09' })
    expect(lateLabel(row('a', '2026-11-27T09,2026-12-01T09'), dayKey(DAY, 6))).toBe('')
    // Crossed out or not: its day keeps it.
    expect(dayPlace(row('a', '2026-11-30', true), K)?.part).toBe('upcoming')
    expect(slotHolds(row('a', '2026-11-30'), dayKey(DAY, 6))).toBe(true)
  })

  it('orders the lines to come after every scheduled one, a day alone before that day\'s hours', () => {
    const first = (slot: string) => dayPlace(row('a', slot), K)!.first
    // The last hour of the day is 5am on the next calendar day: still before what is to come.
    expect(dayPlace(row('a', '2026-11-30T05'), K)?.part).toBe('scheduled')
    const order = ['', first(`${DAY}T06`), first(`${DAY}T23`), first('2026-11-30T05'), first('2026-11-30'), first('2026-11-30T06'), first('2026-11-30T14'), first('2026-12-01'), first('2026-12-01T09')]
    expect([...order].sort()).toEqual(order)
    expect(new Set(order).size).toBe(order.length)
  })

  it('each part holds only its own, and an hour\'s key still asks for the hour', () => {
    const own = row('a', DAY)
    const late = row('b', '2026-11-27')
    const timed = row('c', `${DAY}T09`)
    const other = row('d', '2026-11-30')
    const holds = (key: string) => [own, late, timed, other].filter((r) => slotHolds(r, key)).map((r) => r.id)
    expect(holds(dayKey(DAY, 6))).toEqual(['a', 'b', 'c', 'd'])
    expect(holds(dayKey(DAY, 6, 'own'))).toEqual(['a', 'b'])
    expect(holds(dayKey(DAY, 6, 'scheduled'))).toEqual(['c'])
    expect(holds(dayKey(DAY, 6, 'upcoming'))).toEqual(['d'])
    expect(parseDayKey('2026-11-29@6:upcoming')).toEqual({ day: DAY, start: 6, part: 'upcoming' })
    expect(holds(`${DAY}T09`)).toEqual(['c'])
    expect(holds(`${DAY}T10`)).toEqual([])
  })
})

describe('the day\'s view', () => {
  const DAY = '2026-11-29'
  const KEY = dayKey(DAY, 0)
  const pad = (id: string, name: string, rank: string): NodeRow => ({ ...row(id, null), text: name, rank, pad: true })
  const line = (id: string, parentId: string | null, rank: string, slot: string | null, over: Partial<NodeRow> = {}): NodeRow => ({ ...row(id, slot), parentId, rank, ...over })
  // The Inbox and two pads, Home before Work.
  const all = table(
    line('i1', null, 'a0', DAY), line('i2', null, 'a1', `${DAY}T10`), line('i3', null, 'a2', '2026-11-28'), line('i4', null, 'a3', null), line('i5', null, 'a4', '2026-11-30'),
    pad('ph', 'Home', 'b00'), pad('pw', 'Work', 'b01'),
    line('h1', 'ph', 'a0', DAY), line('h1a', 'h1', 'a0', DAY), line('h1b', 'h1', 'a1', null), line('h2', 'ph', 'a1', `${DAY}T08`), line('h3', 'ph', 'a2', null),
    line('w1', 'pw', 'a0', `${DAY}T09`), line('w2', 'pw', 'a1', DAY),
  )
  const roots = (rows: Rows) => Object.values(rows).filter((r) => r.parentId === null).sort((a, b) => (a.rank < b.rank ? -1 : 1)).map((r) => r.id)
  const merged = (back: NodeRow[]): Rows => ({ ...all, ...Object.fromEntries(back.map((r) => [r.id, r])) })

  it('lists its own lines first, in the order of their pads, then the scheduled ones by their first hour, then the late ones, then the ones to come', () => {
    const view = scopeSlot(all, KEY)
    expect(roots(view.rows)).toEqual(['i1', 'h1', 'w2', 'h2', 'w1', 'i2', 'i3', 'i5'])
    expect(view.homes.get('h1')).toEqual({ parentId: 'ph', rank: 'a0' })
    expect(view.homes.get('i1')).toEqual({ parentId: null, rank: 'a0' })
    // A line of no day is left out.
    expect(['i4', 'h3'].filter((id) => id in view.rows)).toEqual([])
    expect(scopeSlot(all, KEY)).toBe(view)
  })

  it('lists the lines to come last, by day: a day alone before its hours, lines of a day as their pads have them', () => {
    const more = merged([
      line('u1', 'pw', 'a5', '2026-12-02'), line('u2', 'ph', 'a5', '2026-11-30T07'), line('u3', null, 'a6', '2026-11-30'),
      line('u4', 'ph', 'a6', '2026-11-27T09,2026-12-01T09'), line('u5', 'ph', 'a7', '2026-11-30'),
    ])
    expect(roots(scopeSlot(more, KEY).rows)).toEqual(['i1', 'h1', 'w2', 'h2', 'w1', 'i2', 'i3', 'i5', 'u3', 'u5', 'u2', 'u4', 'u1'])
    expect(roots(scopeSlot(more, dayKey(DAY, 0, 'upcoming')).rows)).toEqual(['i5', 'u3', 'u5', 'u2', 'u4', 'u1'])
    // The other parts are as they were.
    expect(roots(scopeSlot(more, dayKey(DAY, 0, 'own')).rows)).toEqual(['i1', 'h1', 'w2', 'i3'])
    expect(roots(scopeSlot(more, dayKey(DAY, 0, 'scheduled')).rows)).toEqual(['h2', 'w1', 'i2'])
  })

  it('shows a line nested under another line of the day as its child, not twice', () => {
    const view = scopeSlot(all, KEY)
    expect(view.rows['h1a']!.parentId).toBe('h1')
    expect(view.rows['h1b']!.parentId).toBe('h1')
    expect(view.homes.has('h1a')).toBe(false)
    expect(slotTops(all, KEY).map((r) => r.id)).not.toContain('h1a')
    expect(roots(view.rows)).not.toContain('h1a')
  })

  it('each part is a view of its own lines only', () => {
    expect(roots(scopeSlot(all, dayKey(DAY, 0, 'own')).rows)).toEqual(['i1', 'h1', 'w2', 'i3'])
    expect(roots(scopeSlot(all, dayKey(DAY, 0, 'scheduled')).rows)).toEqual(['h2', 'w1', 'i2'])
    expect(roots(scopeSlot(all, dayKey(DAY, 0, 'upcoming')).rows)).toEqual(['i5'])
  })

  // As in an open hour: Return on a line opens the next one right under it there; the new
  // line has no pad, so it is the Inbox's, at its top.
  it('a new line after one of its own lines gets the day alone and is the Inbox\'s, shown after that line', () => {
    const ctx = testCtx()
    const view = scopeSlot(all, KEY)
    const made = insertAt(view.rows, ctx, { parentId: null, afterId: 'w2' }, 'new')
    const back = unscopeSlot(all, KEY, view, changedRows(view.rows, made.rows))
    const fresh = back.filter((r) => r.text === 'new')
    expect(fresh.map((r) => [r.text, r.parentId, r.slot])).toEqual([['new', null, DAY]])
    expect(fresh[0]!.rank < all['i1']!.rank).toBe(true)
    // The day's own lines are given their places in the day's order with it, where each is in its pad.
    expect(back.filter((r) => r.text !== 'new').map((r) => [r.id, r.parentId, r.rank])).toEqual([['i1', null, 'a0'], ['h1', 'ph', 'a0'], ['w2', 'pw', 'a1']])
    expect(roots(scopeSlot(merged(back), KEY).rows).slice(0, 4)).toEqual(['i1', 'h1', 'w2', made.newId])
  })

  it('a new line in a day with nothing in it lands at the top of the Inbox with the day alone', () => {
    const ctx = testCtx()
    // No line has a day: none is in it, none is late and none is to come.
    const bare = table(line('i4', null, 'a3', null), pad('ph', 'Home', 'b1'), line('h3', 'ph', 'a2', null))
    const key = dayKey('2026-11-20', 0)
    const view = scopeSlot(bare, key)
    expect(view.rows).toEqual({})
    const made = insertAt(view.rows, ctx, { parentId: null, afterId: null }, 'new')
    const back = unscopeSlot(bare, key, view, changedRows(view.rows, made.rows))
    expect(back.map((r) => [r.text, r.parentId, r.slot])).toEqual([['new', null, '2026-11-20']])
    expect(back[0]!.rank < 'a3').toBe(true)
  })

  it('a new line right after a scheduled line shares that line\'s slot', () => {
    const ctx = testCtx()
    const view = scopeSlot(all, KEY)
    const made = insertAt(view.rows, ctx, { parentId: null, afterId: 'w1' }, 'new')
    const back = unscopeSlot(all, KEY, view, changedRows(view.rows, made.rows))
    expect(back.filter((r) => r.text === 'new').map((r) => [r.text, r.slot])).toEqual([['new', `${DAY}T09`]])
    // It shows right under that line.
    expect(roots(scopeSlot(merged(back), KEY).rows)).toEqual(['i1', 'h1', 'w2', 'h2', 'w1', made.newId, 'i2', 'i3', 'i5'])
  })

  it('a new line right after a line to come shares that line\'s slot', () => {
    const ctx = testCtx()
    const view = scopeSlot(all, KEY)
    const made = insertAt(view.rows, ctx, { parentId: null, afterId: 'i5' }, 'new')
    const back = unscopeSlot(all, KEY, view, changedRows(view.rows, made.rows))
    // At the top of the Inbox, for that line's day, drawn right after it.
    const fresh = back.filter((r) => r.text === 'new')
    expect(fresh.map((r) => [r.text, r.parentId, r.slot])).toEqual([['new', null, '2026-11-30']])
    expect(fresh[0]!.rank < all['i1']!.rank).toBe(true)
    expect(roots(scopeSlot(merged(back), KEY).rows)).toEqual(['i1', 'h1', 'w2', 'h2', 'w1', 'i2', 'i3', 'i5', made.newId])
    // The same in the part of what is to come, and after one with an hour.
    const part = dayKey(DAY, 0, 'upcoming')
    const timed = merged([line('u2', 'ph', 'a5', '2026-11-30T07')])
    const shown = scopeSlot(timed, part)
    const next = insertAt(shown.rows, ctx, { parentId: null, afterId: 'u2' }, 'next')
    expect(unscopeSlot(timed, part, shown, changedRows(shown.rows, next.rows)).filter((r) => r.text === 'next').map((r) => [r.text, r.parentId, r.slot])).toEqual([['next', null, '2026-11-30T07']])
  })

  it('a text edit of a line from a pad goes back to that pad, in place', () => {
    const ctx = testCtx()
    const view = scopeSlot(all, KEY)
    const typed = setText(view.rows, ctx, 'h1', 'h1, again')
    const back = unscopeSlot(all, KEY, view, changedRows(view.rows, typed))
    expect(back).toEqual([{ ...all['h1']!, text: 'h1, again', updatedAt: typed['h1']!.updatedAt }])
    expect([back[0]!.parentId, back[0]!.rank, back[0]!.slot]).toEqual(['ph', 'a0', DAY])
    // A scheduled one of another pad, the same.
    const timed = setText(view.rows, ctx, 'w1', 'w1, again')
    expect(unscopeSlot(all, KEY, view, changedRows(view.rows, timed))).toEqual([{ ...all['w1']!, text: 'w1, again', updatedAt: timed['w1']!.updatedAt }])
  })

  it('a line moved past a line of another pad stays in its pad and takes its place in the day\'s own order', () => {
    const ctx = testCtx()
    const view = scopeSlot(all, KEY)
    // w2 (Work's) above i1 (the Inbox's).
    const up = moveNodes(view.rows, ctx, ['w2'], { parentId: null, afterId: null })
    const back = unscopeSlot(all, KEY, view, changedRows(view.rows, up))
    expect(back.map((r) => [r.id, r.parentId, r.rank, r.slot]).sort()).toEqual([['h1', 'ph', 'a0', DAY], ['i1', null, 'a0', DAY], ['w2', 'pw', 'a1', DAY]])
    expect(back.every((r) => r.slotRank !== null)).toBe(true)
    const next = merged(back)
    expect(roots(scopeSlot(next, KEY).rows)).toEqual(['w2', 'i1', 'h1', 'h2', 'w1', 'i2', 'i3', 'i5'])
    // Once the group has its order, a move writes the moved line alone.
    const shown = scopeSlot(next, KEY)
    const again = unscopeSlot(next, KEY, shown, changedRows(shown.rows, moveNodes(shown.rows, ctx, ['h1'], { parentId: null, afterId: null })))
    expect(again.map((r) => r.id)).toEqual(['h1'])
    expect(roots(scopeSlot({ ...next, h1: again[0]! }, KEY).rows).slice(0, 3)).toEqual(['h1', 'w2', 'i1'])
    // A late line moved up above the list stays late: Leftovers is not left by a move.
    const late = unscopeSlot(all, KEY, view, changedRows(view.rows, moveNodes(view.rows, ctx, ['i3'], { parentId: null, afterId: null })))
    expect(late.find((r) => r.id === 'i3')!.slot).toBe('2026-11-28')
    expect(roots(scopeSlot(merged(late), KEY).rows)).toEqual(['i1', 'h1', 'w2', 'h2', 'w1', 'i2', 'i3', 'i5'])
  })
})

describe('a numbered line in an hour', () => {
  const H = '2026-11-27T09'
  const num = (id: string, parentId: string | null, rank: string, slot: string | null = null): NodeRow => ({ ...row(id, slot), parentId, rank, numbered: true })
  // Inbox: one, [a pad row], two, three; in the pad: p1, p2, plain, p3.
  const all = table(
    num('one', null, 'a'), { ...row('pad', null), rank: 'b', pad: true }, num('two', null, 'c'), num('three', null, 'd', H),
    num('p1', 'pad', 'a'), num('p2', 'pad', 'b', H), { ...row('plain', null), parentId: 'pad', rank: 'c' }, num('p3', 'pad', 'd', H),
  )

  it('keeps the number it has in its own list', () => {
    const home = homeNumbers(all)
    // A pad row among Inbox's lines does not break their run; a plain line does.
    expect([home.get('one'), home.get('two'), home.get('three')]).toEqual([1, 2, 3])
    expect([home.get('p1'), home.get('p2'), home.get('p3')]).toEqual([1, 2, 1])
    expect(home.has('pad')).toBe(false)
    // The hour's own view would count them 1, 2, 3.
    const view = scopeSlot(all, H).rows
    expect([...listNumbers(buildIndex(view)).values()].sort()).toEqual([1, 2, 3])
  })

  it('copies with that number', () => {
    const view = scopeSlot(all, H).rows
    const numbers = homeNumbers(all)
    expect(toOutline(view, ['three'], { numbers })).toBe('3. three')
    expect(toOutlineHtml(view, ['three', 'p2'], undefined, numbers)).toContain('<li value="3">three</li>')
  })
})

describe('archived lines in an hour', () => {
  const H = '2026-11-24T14'
  const AT = '2026-11-24T15:00:00.000Z'
  const under = (id: string, parentId: string, over: Partial<NodeRow> = {}): NodeRow => ({ ...row(id, null), parentId, ...over })

  it('come with what was archived under them in the same archive, and nothing else', () => {
    const all = table(
      row('a', H), { ...row('b', H), deletedAt: AT }, under('b1', 'b', { deletedAt: AT }),
      // Archived on its own, an hour before: it stays out.
      under('b0', 'b', { deletedAt: '2026-11-24T14:00:00.000Z' }),
      // A blank tombstone with the hour on it (an undone Enter) is not a line of the hour.
      { ...row('x', H), text: '', deletedAt: AT },
    )
    expect([...slotShown(all, H).archived].sort()).toEqual(['b', 'b1'])
    const view = scopeSlot(all, H)
    expect(Object.keys(view.rows).sort()).toEqual(['a', 'b', 'b1'])
    expect(view.rows['b1']!.parentId).toBe('b')
    // An hour with none reads the table as it is.
    expect(slotShown(all, '2026-11-24T15').table).toBe(all)
  })

  it('stay archived through an edit, and take a line put under them along', () => {
    const all = table(row('a', H), { ...row('b', H, true), deletedAt: AT }, under('a1', 'a'))
    const view = scopeSlot(all, H)
    // The view's row is alive; the text changes, and the row goes back archived.
    const typed = { ...view.rows['b']!, text: 'b, again', updatedAt: '2026-11-24T16:00:00.000Z' }
    expect(unscopeSlot(all, H, view, [typed])).toEqual([{ ...all['b']!, text: 'b, again', updatedAt: '2026-11-24T16:00:00.000Z' }])
    // A live line moved in under it is archived with it.
    const moved = { ...view.rows['a1']!, parentId: 'b', updatedAt: '2026-11-24T16:00:00.000Z' }
    expect(unscopeSlot(all, H, view, [moved])).toEqual([{ ...moved, deletedAt: AT }])
  })

  it('are left where they are by a fresh start, which takes the open lines out of the hour', () => {
    const all = table(row('a', H), row('b', H, true), { ...row('c', H), deletedAt: AT }, row('d', `${H}+2`), row('e', '2026-11-24T09'))
    expect(slotLeftovers(all, H)).toEqual([{ id: 'a', slot: null }, { id: 'd', slot: '2026-11-24T15' }])
  })
})

describe('slotPast', () => {
  const at = (h: number, m = 0) => new Date(2026, 10, 24, h, m)
  it('is true once the last hour the slot covers has ended', () => {
    expect(slotPast('2026-11-24T14', at(14, 59))).toBe(false)
    expect(slotPast('2026-11-24T14', at(15))).toBe(true)
    expect(slotPast('2026-11-24T13+3', at(15, 30))).toBe(false)
    expect(slotPast('2026-11-23T22+4', at(1))).toBe(false)
    expect(slotPast('2026-11-23T22+4', at(2))).toBe(true)
    expect(slotPast(null, at(2))).toBe(false)
  })
})

describe('marking a line doing puts it in the hour it is now', () => {
  const ctx = { now: () => '2026-11-27T07:00:00.000Z', newId: () => 'x' }
  const NOW = '2026-11-27T15'

  it('gives a line with no hour this one, and adds it to the hours a line already has', () => {
    const rows = table(row('a', null), row('b', '2026-11-27T14'), row('c', '2026-11-27T09'))
    const out = slotDoingHour(rows, ctx, ['a', 'b', 'c'], NOW)
    expect(out.a!.slot).toBe(NOW)
    expect(out.b!.slot).toBe('2026-11-27T14+2')
    expect(out.c!.slot).toBe('2026-11-27T09,2026-11-27T15')
    expect(out.a!.updatedAt).toBe(ctx.now())
  })

  it('leaves a line already doing, already in the hour, blank, a divider or a pad row as it is', () => {
    const rows = table(
      { ...row('doing', null), doing: true },
      row('here', '2026-11-27T14+3'),
      { ...row('blank', null), text: ' ' },
      { ...row('rule', null), divider: true },
      { ...row('pad', null), pad: true, header: true },
      { ...row('gone', null), deletedAt: '2026-11-26T00:00:00.000Z' },
    )
    expect(slotDoingHour(rows, ctx, Object.keys(rows), NOW)).toBe(rows)
  })

  it('takes a done line going back to doing', () => {
    const rows = table(row('a', null, true))
    expect(slotDoingHour(rows, ctx, ['a'], NOW).a!.slot).toBe(NOW)
  })
})

describe('the card of an open hour', () => {
  const drawn = (rows: Rows) => flatten(buildIndex(rows), true).map(({ id, depth }) => ({ id, depth }))
  const said = (rows: Rows, skip?: Set<string>) => [...hourCard(drawn(rows), rows, skip)].map(([id, place]) => `${rows[id]!.text}:${place}`)
  const mark = (rows: Rows, text: string, patch: Partial<NodeRow>): Rows => ({ ...rows, [idOf(rows, text)]: { ...rows[idOf(rows, text)]!, ...patch } })

  it('holds the first line that is not done, with what is under it', () => {
    let rows = pad('a\nb\n  b1\n  b2\nc')
    expect(said(rows)).toEqual(['a:only'])
    rows = mark(rows, 'a', { done: true })
    expect(said(rows)).toEqual(['b:first', 'b1:mid', 'b2:last'])
    // A done line under it is still part of the card.
    expect(said(mark(rows, 'b2', { done: true }))).toEqual(['b:first', 'b1:mid', 'b2:last'])
  })

  it('passes over dividers, cancelled and archived lines, and is nothing when all is done', () => {
    let rows = pad('rule\ngone\ndropped\nlast')
    rows = mark(rows, 'rule', { divider: true })
    rows = mark(rows, 'dropped', { done: true, cancelled: true })
    expect(said(rows, new Set([idOf(rows, 'gone')]))).toEqual(['last:only'])
    expect(said(mark(rows, 'last', { done: true }), new Set([idOf(rows, 'gone')]))).toEqual([])
    expect(said({})).toEqual([])
  })
})

describe('a day\'s night', () => {
  it('is a slot of its own: no hours, no day alone, and worded by its day', () => {
    const night = nightKey('2026-11-29')
    expect(night).toBe('2026-11-29N')
    expect([nightSlot(night), nightSlot('2026-11-29'), nightSlot('2026-11-29T21'), nightSlot(null)]).toEqual(['2026-11-29', null, null, null])
    expect([daySlot(night), slotHours(night)]).toEqual([null, []])
    expect(slotLabel(night, '2026-11-29')).toBe('Tonight')
    expect(slotLabel(night, '2026-11-30')).toBe('Last night')
    expect(slotLabel(night, '2026-11-28')).toBe('Tomorrow night')
    expect(slotLabel(night, '2026-11-20')).toMatch(/, night$/)
  })

  it('is over when the day after starts, not by the clock before that', () => {
    const night = nightKey('2026-11-29')
    expect(slotPast(night, new Date(2026, 10, 29, 23, 30), 6)).toBe(false)
    expect(slotPast(night, new Date(2026, 10, 30, 2, 0), 6)).toBe(false)
    expect(slotPast(night, new Date(2026, 10, 30, 6, 0), 6)).toBe(true)
  })

  it('is part of its day after every hour, late the day after, and to come before it', () => {
    const k = (day: string) => parseDayKey(dayKey(day, 6))!
    const r = { ...row('n', nightKey('2026-11-29')) }
    expect(dayPlace(r, k('2026-11-29'))).toEqual({ part: 'tonight', late: 0, first: '{' })
    expect(dayPlace(r, k('2026-11-30'))).toEqual({ part: 'own', late: 1, first: '|' })
    expect(dayPlace(r, k('2026-11-28'))).toEqual({ part: 'upcoming', late: 0, first: '~2026-11-29U' })
    expect(slotHolds(r, dayKey('2026-11-29', 6, 'tonight'))).toBe(true)
    expect(slotHolds(r, dayKey('2026-11-29', 6, 'own'))).toBe(false)
  })
})

