import { describe, expect, it } from 'vitest'
import { hideScheduled, isScheduled, overdueHours, scheduleHead, scheduledCount, staleHead, unscheduledCount, upcomingHead } from './schedule'
import { dedent, insertAt, moveNodes, remove, setDone, setSlot } from './ops'
import { buildIndex, childrenOf, flatten } from './tree'
import { createPad } from './pads'
import { dayKey, scopeSlot, unscopeSlot } from './slot'
import { changedRows } from './sync/store'
import { togglePinned } from './pins'
import { idOf, pad, testCtx } from './testing'
import type { NodeRow, Rows } from './types'

const DAY = '2026-11-27'
const KEY = dayKey(DAY, 0)

// The Inbox with the lines given, each one given to the day: "text@HH" in that hour of it,
// "text" with no hour.
function table(lines: string) {
  const ctx = testCtx()
  let rows = pad('', ctx)
  let after: string | null = null
  for (const line of lines.split(' ')) {
    const [text = '', hour] = line.split('@')
    const res = insertAt(rows, ctx, { parentId: null, afterId: after }, text)
    rows = { ...res.rows, [res.newId]: { ...res.rows[res.newId]!, slot: hour ? `${DAY}T${hour}` : DAY } }
    after = res.newId
  }
  return { ctx, rows, id: (text: string) => idOf(rows, text) }
}

// The day's top-level lines as its view has them, the scheduled ones with their hour.
function view(rows: Rows, key = KEY): string {
  return childrenOf(buildIndex(scopeSlot(rows, key).rows), null)
    .map((r) => (r.pinned ? '^' : '') + r.text + (r.slot && r.slot.length > 10 ? `@${r.slot.slice(11)}` : ''))
    .join(' ')
}
// The Inbox's lines as the table has them.
const inbox = (rows: Rows) => childrenOf(buildIndex(rows), null).map((r) => r.text).join(' ')
// An op run on the day's view, written back to the table as the store does it.
function edit(rows: Rows, op: (shown: Rows) => Rows, key = KEY): Rows {
  const shown = scopeSlot(rows, key)
  const back = unscopeSlot(rows, key, shown, changedRows(shown.rows, op(shown.rows)))
  return { ...rows, ...Object.fromEntries(back.map((r) => [r.id, r])) }
}
const patch = (rows: Rows, id: string, over: Partial<NodeRow>): Rows => ({ ...rows, [id]: { ...rows[id]!, ...over } })

describe('the order of the day\'s view', () => {
  it('puts the lines with an hour under the day\'s own, earliest first, and leaves the table as it was', () => {
    const { rows } = table('a b@11 c d@09 e f@10+2')
    expect(view(rows)).toBe('a c e d@09 f@10+2 b@11')
    // Nothing is kept by rank: the Inbox reads as it did.
    expect(inbox(rows)).toBe('a b c d e f')
    expect(scopeSlot(rows, KEY)).toBe(scopeSlot(rows, KEY))
  })

  it('is the day\'s own lines as their pad has them when none has an hour', () => {
    const { rows } = table('a b c')
    expect(view(rows)).toBe('a b c')
  })

  it('lists a line of a later day last, and a line in several hours goes by the first', () => {
    const { rows, id } = table('a@09 b@08 c')
    expect(view(rows)).toBe('c b@08 a@09')
    const later = patch(rows, id('b'), { slot: '2026-11-28T08' })
    expect(view(later)).toBe('c a@09 b@08')
    // Its parts leave it out; the part of what is to come holds it alone.
    expect([view(later, dayKey(DAY, 0, 'own')), view(later, dayKey(DAY, 0, 'scheduled')), view(later, dayKey(DAY, 0, 'upcoming'))]).toEqual(['c', 'a@09', 'b@08'])
    const apart = patch(rows, id('a'), { slot: `${DAY}T07,${DAY}T14` })
    // Its own line first, then the one whose first hour is the earliest.
    expect(view(apart).startsWith('c a@')).toBe(true)
  })

  // The day is one list (2026-12-10): a line moved past a line of another group joins it.
  it('a line with an hour dragged up among the day\'s own loses its hour; one of the day\'s own dropped among the hours takes the hour of the line it passed', () => {
    const { ctx, rows, id } = table('a b c@09 d@10 e@11')
    let next = edit(rows, (shown) => moveNodes(shown, ctx, [id('e')], { parentId: null, afterId: null }))
    expect(view(next)).toBe('e a b c@09 d@10')
    expect(next[id('e')]!.slot).toBe(DAY)
    next = edit(rows, (shown) => moveNodes(shown, ctx, [id('a')], { parentId: null, afterId: id('d') }))
    expect(view(next)).toBe('b c@09 d@10 a@10 e@11')
    // Up past the first line of an hour: that hour, before it.
    next = edit(rows, (shown) => moveNodes(shown, ctx, [id('e')], { parentId: null, afterId: id('c') }))
    expect(view(next)).toBe('a b c@09 e@10 d@10')
    // Nothing moved in the Inbox.
    expect(inbox(next)).toBe('a b c d e')
  })

  it('a Tonight line sits after every hour, and dragged up it is the day\'s or an hour\'s; a line dropped after it is tonight\'s', () => {
    const { ctx, rows: base, id } = table('a b@09 n m c@22')
    const rows = patch(patch(base, id('n'), { slot: `${DAY}N` }), id('m'), { slot: `${DAY}N` })
    const words = (r: Rows) => childrenOf(buildIndex(scopeSlot(r, KEY).rows), null).map((x) => `${x.text}:${x.slot === DAY ? 'day' : x.slot === `${DAY}N` ? 'night' : x.slot!.slice(11)}`).join(' ')
    expect(words(rows)).toBe('a:day b:09 c:22 n:night m:night')
    let next = edit(rows, (shown) => moveNodes(shown, ctx, [id('m')], { parentId: null, afterId: null }))
    expect(words(next)).toBe('m:day a:day b:09 c:22 n:night')
    next = edit(rows, (shown) => moveNodes(shown, ctx, [id('m')], { parentId: null, afterId: id('b') }))
    expect(words(next)).toBe('a:day b:09 m:22 c:22 n:night')
    next = edit(rows, (shown) => moveNodes(shown, ctx, [id('a')], { parentId: null, afterId: id('n') }))
    expect(words(next)).toBe('b:09 c:22 n:night a:night m:night')
    // Among tonight's own, a move is only a move.
    next = edit(rows, (shown) => moveNodes(shown, ctx, [id('m')], { parentId: null, afterId: id('c') }))
    expect(words(next)).toBe('a:day b:09 c:22 m:night n:night')
    // Its parts: the night is one of its own.
    expect(view(rows, dayKey(DAY, 0, 'tonight'))).toBe('n@ m@')
    expect(view(rows, dayKey(DAY, 0, 'own'))).toBe('a')
    // The day after, a Tonight line left open is late.
    expect(view(rows, dayKey('2026-11-28', 0, 'own'))).toBe('a b@09 n@ m@ c@22')
  })

  it('lines in the same hour go as their pad has them until one is moved there: then the day keeps its own order', () => {
    const { ctx, rows, id } = table('x c@09 d@09')
    expect(view(rows)).toBe('x c@09 d@09')
    const next = moveNodes(rows, ctx, [id('d')], { parentId: null, afterId: id('x') })
    expect(view(next)).toBe('x d@09 c@09')
    // Moved in the view, the line stays where it is in its pad.
    const up = edit(rows, (shown) => moveNodes(shown, ctx, [id('d')], { parentId: null, afterId: id('x') }))
    expect(view(up)).toBe('x d@09 c@09')
    expect(inbox(up)).toBe('x c d')
    // And the hour's own view has the same order.
    expect(childrenOf(buildIndex(scopeSlot(up, `${DAY}T09`).rows), null).map((r) => r.text).join(' ')).toBe('d c')
    // A line given the hour later goes last; given another hour, a line forgets its place.
    const more = setSlot(up, ctx, [id('x')], `${DAY}T09`)
    expect(view(more)).toBe('d@09 c@09 x@09')
    expect(setSlot(up, ctx, [id('d')], `${DAY}T10`)[id('d')]!.slotRank).toBeNull()
  })

  it('a new line in the section takes the hour of the line above it; a sub item dedented does too', () => {
    const { ctx, rows, id } = table('a c@09 d@10')
    const made = edit(rows, (shown) => insertAt(shown, ctx, { parentId: null, afterId: id('c') }, 'new').rows)
    expect(view(made)).toBe('a c@09 new@09 d@10')
    const sub = insertAt(rows, ctx, { parentId: id('d'), afterId: null }, 'sub')
    const out = edit(sub.rows, (shown) => dedent(shown, ctx, [sub.newId]))
    expect(view(out)).toBe('a c@09 d@10 sub@10')
    // A new line under one of the day's own is given the day alone.
    const own = edit(rows, (shown) => insertAt(shown, ctx, { parentId: null, afterId: id('a') }, 'mine').rows)
    expect(view(own)).toBe('a mine c@09 d@10')
    expect(own[idOf(own, 'mine')]!.slot).toBe(DAY)
  })

  it('a line whose hour is taken off for the day alone goes up among the day\'s own, and one given an hour goes down', () => {
    const { ctx, rows, id } = table('a b c@09 d@10')
    expect(view(setSlot(rows, ctx, [id('d')], DAY))).toBe('a b d c@09')
    expect(view(setSlot(rows, ctx, [id('a')], `${DAY}T12`))).toBe('b c@09 d@10 a@12')
    // With no slot at all it is not in the day.
    expect(view(setSlot(rows, ctx, [id('d')], null))).toBe('a b c@09')
  })

  it('leaves a line under another line of the day where it is, and takes the lines of every pad', () => {
    const { ctx, rows: base, id } = table('a b')
    const sub = insertAt(base, ctx, { parentId: id('a'), afterId: null }, 'sub')
    const work = createPad(sub.rows, ctx, 'Work')
    const w = insertAt(work.rows, ctx, { parentId: work.padId, afterId: null }, 'w')
    let rows = patch(w.rows, sub.newId, { slot: `${DAY}T09` })
    rows = patch(rows, w.newId, { slot: `${DAY}T08` })
    // The sub item has an hour and is still under its line, not in the section.
    expect(view(rows)).toBe('a b w@08')
    expect(scopeSlot(rows, KEY).rows[sub.newId]!.parentId).toBe(id('a'))
  })
})

describe('scheduleHead', () => {
  it('is the first scheduled top-level row of the view, or null', () => {
    const { rows, id } = table('a b@09 c@10')
    const shown = scopeSlot(rows, KEY).rows
    expect(scheduleHead(flatten(buildIndex(shown), true), shown, KEY)).toBe(id('b'))
    // The part with the hours starts with it; the day's own part has none.
    const part = scopeSlot(rows, dayKey(DAY, 0, 'scheduled')).rows
    expect(scheduleHead(flatten(buildIndex(part), true), part, dayKey(DAY, 0, 'scheduled'))).toBe(id('b'))
    const own = scopeSlot(rows, dayKey(DAY, 0, 'own')).rows
    expect(scheduleHead(flatten(buildIndex(own), true), own, dayKey(DAY, 0, 'own'))).toBeNull()
    const none = table('a b')
    const plain = scopeSlot(none.rows, KEY).rows
    expect(scheduleHead(flatten(buildIndex(plain), true), plain, KEY)).toBeNull()
    // No day on screen, or an hour's key: no heading.
    expect(scheduleHead(flatten(buildIndex(shown), true), shown, null)).toBeNull()
    expect(scheduleHead(flatten(buildIndex(shown), true), shown, `${DAY}T09`)).toBeNull()
  })

  it('skips a scheduled line that sits under another line', () => {
    const { ctx, rows: base, id } = table('a b@10')
    const sub = insertAt(base, ctx, { parentId: id('a'), afterId: null }, 'sub')
    const rows = patch(sub.rows, sub.newId, { slot: `${DAY}T09` })
    const shown = scopeSlot(rows, KEY).rows
    expect(scheduleHead(flatten(buildIndex(shown), false), shown, KEY)).toBe(id('b'))
  })
})

describe('upcomingHead', () => {
  it('is the first top-level row of the view given to a later day, or null', () => {
    const { rows: base, id } = table('a b@09 c d')
    const rows = patch(patch(base, id('c'), { slot: '2026-11-29' }), id('d'), { slot: '2026-11-28T10' })
    const shown = scopeSlot(rows, KEY).rows
    const flat = flatten(buildIndex(shown), true)
    // d is for the day before c's, so it is listed first.
    expect(upcomingHead(flat, shown, KEY)).toBe(id('d'))
    expect(scheduleHead(flat, shown, KEY)).toBe(id('b'))
    // Its own part starts with it; the other parts have none.
    const key = (part: 'own' | 'scheduled' | 'upcoming') => dayKey(DAY, 0, part)
    const heads = (['own', 'scheduled', 'upcoming'] as const).map((part) => {
      const rs = scopeSlot(rows, key(part)).rows
      return upcomingHead(flatten(buildIndex(rs), true), rs, key(part))
    })
    expect(heads).toEqual([null, null, id('d')])
    // None to come, no day on screen, or an hour's key: no heading.
    const plain = scopeSlot(base, KEY).rows
    expect(upcomingHead(flatten(buildIndex(plain), true), plain, KEY)).toBeNull()
    expect(upcomingHead(flat, shown, null)).toBeNull()
    expect(upcomingHead(flat, shown, `${DAY}T09`)).toBeNull()
  })

  it('skips a line to come that sits under another line', () => {
    const { ctx, rows: base, id } = table('a b')
    const sub = insertAt(base, ctx, { parentId: id('a'), afterId: null }, 'sub')
    const rows = patch(patch(sub.rows, sub.newId, { slot: '2026-11-28' }), id('b'), { slot: '2026-11-30' })
    const shown = scopeSlot(rows, KEY).rows
    expect(upcomingHead(flatten(buildIndex(shown), false), shown, KEY)).toBe(id('b'))
  })
})

describe('staleHead', () => {
  it('lists the late lines after the day\'s list: its own and the ones with an hour', () => {
    const { rows: base, id } = table('a old b@09 late c')
    // `old` was given to the day before; `late` to an hour of it.
    const rows = patch(patch(base, id('old'), { slot: '2026-11-26' }), id('late'), { slot: '2026-11-25T10' })
    expect(view(rows)).toBe('a c b@09 old late@10')
    const shown = scopeSlot(rows, KEY).rows
    const flat = flatten(buildIndex(shown), true)
    expect(staleHead(flat, shown, KEY)).toBe(id('old'))
    expect(scheduleHead(flat, shown, KEY)).toBe(id('b'))
    // Unscheduled has it too; the part with the hours does not.
    const own = scopeSlot(rows, dayKey(DAY, 0, 'own')).rows
    expect(staleHead(flatten(buildIndex(own), true), own, dayKey(DAY, 0, 'own'))).toBe(id('old'))
    const hours = scopeSlot(rows, dayKey(DAY, 0, 'scheduled')).rows
    expect(staleHead(flatten(buildIndex(hours), true), hours, dayKey(DAY, 0, 'scheduled'))).toBeNull()
    // Nothing late, no day, or an hour's key: no heading.
    const plain = scopeSlot(base, KEY).rows
    expect(staleHead(flatten(buildIndex(plain), true), plain, KEY)).toBeNull()
    expect(staleHead(flat, shown, null)).toBeNull()
    expect(staleHead(flat, shown, `${DAY}T09`)).toBeNull()
  })
})

describe('overdueHours', () => {
  it('counts the open lines left in the day\'s earlier hours, and where the first one starts', () => {
    const { ctx, rows: base, id } = table('a b@08 c@09 d@11 e@10 f@07')
    // f is done; e runs on into the hour it is now; a has no hour.
    let rows = setDone(base, ctx, [id('f')], true)
    rows = patch(rows, id('e'), { slot: `${DAY}T09+3` })
    expect(overdueHours(rows, DAY, 0, `${DAY}T10`)).toEqual({ count: 2, first: `${DAY}T08` })
    // An archived one, or one in yesterday's hours, is not counted.
    rows = patch(patch(rows, id('b'), { deletedAt: '2026-11-27T09:00:00.000Z' }), id('c'), { slot: '2026-11-26T09' })
    expect(overdueHours(rows, DAY, 0, `${DAY}T10`)).toEqual({ count: 0, first: null })
    // The day starts at 6: 5am is the day before's.
    const early = patch(base, id('b'), { slot: `${DAY}T05` })
    expect(overdueHours(early, DAY, 6, `${DAY}T10`)).toEqual({ count: 2, first: `${DAY}T07` })
  })
})

describe('hideScheduled', () => {
  const texts = (rows: Rows) => Object.values(rows).map((r) => r.text).sort().join(' ')

  it('leaves out the top-level lines the day holds, with what is under them', () => {
    const { ctx, rows: base, id } = table('plain today timed@09 late up donepast out parent typing')
    let rows = patch(base, id('plain'), { slot: null })
    rows = patch(rows, id('late'), { slot: '2026-11-25T09' })
    rows = patch(rows, id('up'), { slot: '2026-11-29' })
    // Crossed out on its own day: no day holds it any more.
    rows = patch(rows, id('donepast'), { slot: '2026-11-25', done: true, doneAt: '2026-11-25T10:00:00.000Z' })
    // A reminder changes nothing here: a line with an hour in the day is the day's.
    rows = patch(rows, id('out'), { due: '2026-12-05' })
    rows = patch(rows, id('parent'), { slot: null })
    // A sub item with an hour under a line with none stays with its line.
    const kid = insertAt(rows, ctx, { parentId: id('parent'), afterId: null }, 'kid')
    rows = patch(kid.rows, kid.newId, { slot: `${DAY}T10` })
    // What is under a line the day holds goes with it, with or without a slot.
    const under = insertAt(rows, ctx, { parentId: id('today'), afterId: null }, 'under')
    const deep = insertAt(under.rows, ctx, { parentId: under.newId, afterId: null }, 'deep')
    rows = deep.rows
    const shown = hideScheduled(rows, KEY, id('typing'))
    expect(texts(shown)).toBe('donepast kid parent plain typing')
    // The rows it keeps are the table's own, and the table is as it was.
    expect(shown[id('plain')]).toBe(rows[id('plain')])
    expect(id('today') in rows).toBe(true)
    // Without the line to keep, that one goes too. A part's key asks for the whole day.
    expect(texts(hideScheduled(rows, KEY))).toBe('donepast kid parent plain')
    expect(texts(hideScheduled(rows, dayKey(DAY, 0, 'own')))).toBe('donepast kid parent plain')
    // A late line crossed out during the day is still the day's.
    const [y, m, d] = DAY.split('-').map(Number)
    const during = patch(rows, id('donepast'), { doneAt: new Date(y!, m! - 1, d!, 9).toISOString() })
    expect(texts(hideScheduled(during, KEY))).toBe('kid parent plain')
  })

  it('gives the same rows back when nothing is hidden, or the key is no day', () => {
    const { rows: base, id } = table('a b')
    const none = patch(patch(base, id('a'), { slot: null }), id('b'), { slot: null })
    expect(hideScheduled(none, KEY)).toBe(none)
    expect(hideScheduled(base, KEY)).toEqual({})
    expect(hideScheduled(base, `${DAY}T09`)).toBe(base)
    // Only the line being typed in has a slot.
    const one = patch(base, id('a'), { slot: null })
    expect(hideScheduled(one, KEY, id('b'))).toBe(one)
  })
})

describe('isScheduled', () => {
  it('knows a line with an hour in the day from one of the day\'s own', () => {
    const { rows, id } = table('a b@09')
    expect(isScheduled(rows[id('b')], KEY)).toBe(true)
    expect(isScheduled(rows[id('a')], KEY)).toBe(false)
    // An hour of the day before is late: one of the day's own.
    expect(isScheduled({ ...rows[id('b')]!, slot: '2026-11-26T09' }, KEY)).toBe(false)
    expect(isScheduled({ ...rows[id('b')]!, slot: '2026-11-26' }, KEY)).toBe(false)
    // A line to come is under a heading too: an hour of a later day, or a later day alone.
    expect(isScheduled({ ...rows[id('b')]!, slot: '2026-11-28T09' }, KEY)).toBe(true)
    expect(isScheduled({ ...rows[id('b')]!, slot: '2026-11-28' }, KEY)).toBe(true)
    expect(isScheduled({ ...rows[id('b')]!, slot: null }, KEY)).toBe(false)
    expect(isScheduled(undefined, KEY)).toBe(false)
    expect(isScheduled(rows[id('b')], null)).toBe(false)
    expect(isScheduled(rows[id('b')], `${DAY}T09`)).toBe(false)
  })
})

describe('unscheduledCount', () => {
  it('counts the day\'s own open lines: no pins, done lines, dividers, blanks, archived lines or lines with an hour', () => {
    const { ctx, rows: base, id } = table('a b c@09 pin done rule blank gone late')
    let rows = togglePinned(base, ctx, [id('pin')])
    rows = setDone(rows, ctx, [id('done')], true)
    rows = patch(rows, id('rule'), { divider: true })
    rows = patch(rows, id('blank'), { text: '  ' })
    rows = remove(rows, ctx, [id('gone')])
    rows = patch(rows, id('late'), { slot: '2026-11-25' })
    // A sub item is its line's, not counted for itself.
    const sub = insertAt(rows, ctx, { parentId: id('a'), afterId: null }, 'sub')
    rows = patch(sub.rows, sub.newId, { slot: DAY })
    // Nor a line to come.
    const up = insertAt(rows, ctx, { parentId: null, afterId: null }, 'up')
    rows = patch(up.rows, up.newId, { slot: '2026-11-28' })
    const soon = insertAt(rows, ctx, { parentId: null, afterId: null }, 'soon')
    rows = patch(soon.rows, soon.newId, { slot: '2026-11-28T09' })
    expect(unscheduledCount(rows, KEY)).toBe(3) // a, b and the late one
    // The same with a part's key, and nothing for a key that is no day.
    expect(unscheduledCount(rows, dayKey(DAY, 0, 'scheduled'))).toBe(3)
    expect(unscheduledCount(rows, dayKey(DAY, 0, 'own'))).toBe(3)
    expect(unscheduledCount(rows, dayKey(DAY, 0, 'upcoming'))).toBe(3)
    expect(unscheduledCount(rows, `${DAY}T09`)).toBe(0)
    expect(unscheduledCount(rows, dayKey('2026-11-20', 0))).toBe(0)
  })

  it('scheduledCount counts the day\'s open lines with an hour in it', () => {
    const { ctx, rows: base, id } = table('a b@09 c@10 d@11 gone@12')
    let rows = setDone(base, ctx, [id('c')], true)
    rows = remove(rows, ctx, [id('gone')])
    expect(scheduledCount(rows, KEY)).toBe(2) // b and d
    expect(scheduledCount(rows, dayKey(DAY, 0, 'own'))).toBe(2)
    expect(scheduledCount(rows, `${DAY}T09`)).toBe(0)
    expect(scheduledCount(rows, dayKey('2026-11-20', 0))).toBe(0)
  })

  it('counts the lines of every pad', () => {
    const { ctx, rows: base } = table('a')
    const work = createPad(base, ctx, 'Work')
    const w = insertAt(work.rows, ctx, { parentId: work.padId, afterId: null }, 'w')
    expect(unscheduledCount(patch(w.rows, w.newId, { slot: DAY }), KEY)).toBe(2)
  })
})
