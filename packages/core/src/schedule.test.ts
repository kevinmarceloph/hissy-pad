import { describe, expect, it } from 'vitest'
import { isScheduled, scheduleHead, unscheduledCount } from './schedule'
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

  it('leaves out a line of a later day, and a line in several hours goes by the first', () => {
    const { rows, id } = table('a@09 b@08')
    expect(view(patch(rows, id('b'), { slot: '2026-11-28T08' }))).toBe('a@09')
    const apart = patch(rows, id('a'), { slot: `${DAY}T07,${DAY}T14` })
    expect(view(apart).startsWith('a@')).toBe(true)
  })

  it('a scheduled line dragged above the day\'s own stays in its place; one of the day\'s own dropped in the section stays with its own', () => {
    const { ctx, rows, id } = table('a b c@09 d@10 e@11')
    let next = edit(rows, (shown) => moveNodes(shown, ctx, [id('e')], { parentId: null, afterId: null }))
    expect(view(next)).toBe('a b c@09 d@10 e@11')
    next = edit(rows, (shown) => moveNodes(shown, ctx, [id('a')], { parentId: null, afterId: id('d') }))
    expect(view(next).endsWith('c@09 d@10 e@11')).toBe(true)
    expect(view(next).split(' ').slice(0, 2).sort()).toEqual(['a', 'b'])
  })

  it('lines in the same hour go as their pad has them', () => {
    const { ctx, rows, id } = table('x c@09 d@09')
    expect(view(rows)).toBe('x c@09 d@09')
    const next = moveNodes(rows, ctx, [id('d')], { parentId: null, afterId: id('x') })
    expect(view(next)).toBe('x d@09 c@09')
    // Moved in the view, the line moves in its pad.
    const up = edit(rows, (shown) => moveNodes(shown, ctx, [id('d')], { parentId: null, afterId: id('x') }))
    expect(view(up)).toBe('x d@09 c@09')
    expect(inbox(up)).toBe('x d c')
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

describe('isScheduled', () => {
  it('knows a line with an hour in the day from one of the day\'s own', () => {
    const { rows, id } = table('a b@09')
    expect(isScheduled(rows[id('b')], KEY)).toBe(true)
    expect(isScheduled(rows[id('a')], KEY)).toBe(false)
    // An hour of the day before is late: one of the day's own.
    expect(isScheduled({ ...rows[id('b')]!, slot: '2026-11-26T09' }, KEY)).toBe(false)
    expect(isScheduled({ ...rows[id('b')]!, slot: '2026-11-28T09' }, KEY)).toBe(false)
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
    expect(unscheduledCount(rows, KEY)).toBe(3) // a, b and the late one
    // The same with a part's key, and nothing for a key that is no day.
    expect(unscheduledCount(rows, dayKey(DAY, 0, 'scheduled'))).toBe(3)
    expect(unscheduledCount(rows, dayKey(DAY, 0, 'own'))).toBe(3)
    expect(unscheduledCount(rows, `${DAY}T09`)).toBe(0)
    expect(unscheduledCount(rows, dayKey('2026-11-20', 0))).toBe(0)
  })

  it('counts the lines of every pad', () => {
    const { ctx, rows: base } = table('a')
    const work = createPad(base, ctx, 'Work')
    const w = insertAt(work.rows, ctx, { parentId: work.padId, afterId: null }, 'w')
    expect(unscheduledCount(patch(w.rows, w.newId, { slot: DAY }), KEY)).toBe(2)
  })
})
