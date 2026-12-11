import { describe, expect, it } from 'vitest'
import { boomerang, boomerangGroups, clearFresh, clearLater, dayStartAt, dueHeads, dueLabel, hideAway, isAway, isBack, laterOrder, NOW } from './boomerang'
import { scopeLater, unscopeLater } from './later'
import { dayKey, scopeSlot, unscopeSlot } from './slot'
import { slotByPrefix } from './hourprefix'
import { insertAt, moveNodes, setSlot, setText } from './ops'
import { buildIndex, flatten } from './tree'
import { changedRows } from './sync/store'
import { createPad, padCounts, scopePad, settleFixedPads } from './pads'
import { idOf, pad, shape, testCtx } from './testing'
import type { OpCtx, Rows } from './types'

const TODAY = '2026-12-09'
function table(outline: string) {
  const ctx = testCtx()
  const rows = settleFixedPads(createPad(pad(outline, ctx), ctx, 'Work').rows, ctx)
  return { ctx, rows }
}
const work = (rows: Rows) => idOf(rows, 'Work')
const texts = (rows: Rows, today = TODAY) => laterOrder(rows, today).map((r) => r.text).join(' ')
// An op run on Later's view, written back to the table as the store does it.
function edit(all: Rows, ctx: OpCtx, fn: (rows: Rows) => Rows, today = TODAY): Rows {
  const view = scopeLater(all, today)
  const next = fn(view.rows)
  const out: Record<string, Rows[string]> = { ...all }
  for (const r of unscopeLater(all, view, changedRows(view.rows, next), today, ctx.now)) out[r.id] = r
  return out
}
const later = (all: Rows, today = TODAY) => shape(scopeLater(all, today).rows)

describe('boomerang', () => {
  it('gives a line a day and leaves it where it is, with what is under it', () => {
    const { ctx, rows } = table('A\n  a1\nB')
    const out = boomerang(rows, ctx, [idOf(rows, 'A')], '2026-12-12', TODAY)
    expect(shape(out)).toBe('>2026-12-12 A\n  a1\nB\n@Work')
    expect(out[idOf(rows, 'A')]!.laterRank).not.toBe(null)
    // Away: Sort and the count leave it out; the pad as it is on screen keeps it.
    expect(shape(scopePad(out, null, false, TODAY))).toBe('B')
    expect(padCounts(out, TODAY).get(null)).toBe(1)
    expect(shape(scopePad(out, null, 'shown'))).toBe('>2026-12-12 A\n  a1\nB')
    // Once the day has come it is one of the pad's lines again, with nothing written.
    expect(shape(scopePad(out, null, false, '2026-12-12'))).toBe('>2026-12-12 A\n  a1\nB')
    expect(padCounts(out, '2026-12-12').get(null)).toBe(2)
    expect([isAway(out[idOf(rows, 'A')], TODAY), isBack(out[idOf(rows, 'A')], '2026-12-12')]).toEqual([true, true])
  })

  it('a line of another pad stays in that pad', () => {
    const { ctx, rows } = table('A')
    const made = insertAt(rows, ctx, { parentId: work(rows), afterId: null }, 'T')
    const out = boomerang(made.rows, ctx, [made.newId], '2026-12-12', TODAY)
    expect(out[made.newId]!.parentId).toBe(work(rows))
    expect(shape(scopePad(out, work(rows), 'shown'))).toBe('>2026-12-12 T')
    expect(shape(scopePad(out, work(rows), false, TODAY))).toBe('')
  })

  it('a reminder takes the line out of its hour, Now too: scheduled or in Later, never both', () => {
    const { ctx, rows: base } = table('A\nB\nC')
    const a = idOf(base, 'A')
    const b = idOf(base, 'B')
    const c = idOf(base, 'C')
    const rows: Rows = { ...base, [a]: { ...base[a]!, slot: '2026-12-09T09' }, [b]: { ...base[b]!, slot: '2026-12-09T10', slotRank: 'm' }, [c]: { ...base[c]!, slot: '2026-12-09N' } }
    const out = boomerang(boomerang(boomerang(rows, ctx, [a], '2026-12-12', TODAY), ctx, [b], TODAY, TODAY), ctx, [c], TODAY, TODAY)
    expect([out[a]!.slot, out[b]!.slot, out[b]!.slotRank, out[b]!.due, out[c]!.slot]).toEqual([null, null, null, TODAY, null])
  })

  it('a line given a day, an hour or a night is out of Later; taking a slot off leaves the reminder', () => {
    const { ctx, rows: base } = table('A\nB\nC\nD')
    const [a, b, c, d] = ['A', 'B', 'C', 'D'].map((t) => idOf(base, t)) as [string, string, string, string]
    const rows = boomerang(boomerang(base, ctx, [a, b, c], '2026-12-12', TODAY), ctx, [d], TODAY, TODAY)
    let out = setSlot(rows, ctx, [a], '2026-12-09T09')
    out = setSlot(out, ctx, [b], '2026-12-10')
    out = setSlot(out, ctx, [d], '2026-12-09N')
    expect([a, b, d].map((id) => [out[id]!.due, out[id]!.laterRank])).toEqual([[null, null], [null, null], [null, null]])
    expect(texts(out)).toBe('C')
    expect(setSlot(out, ctx, [c], null)[c]!.due).toBe('2026-12-12')
  })

  it('a line that had both from before keeps both until one of the two is set again', () => {
    const { ctx, rows: base } = table('A')
    const a = idOf(base, 'A')
    const both: Rows = { ...boomerang(base, ctx, [a], TODAY, TODAY) }
    const rows: Rows = { ...both, [a]: { ...both[a]!, slot: '2026-12-09T09' } }
    expect(setText(rows, ctx, a, 'A, again')[a]).toMatchObject({ slot: '2026-12-09T09', due: TODAY })
    expect(setSlot(rows, ctx, [a], '2026-12-09T09')).toBe(rows)
    expect(setSlot(rows, ctx, [a], '2026-12-09T11')[a]).toMatchObject({ slot: '2026-12-09T11', due: null })
    expect(boomerang(rows, ctx, [a], '2026-12-12', TODAY)[a]).toMatchObject({ slot: null, due: '2026-12-12' })
  })

  it('in Later, an hour typed in front of a line takes it out of Later and leaves it in its pad', () => {
    const { ctx, rows: base } = table('A\nB')
    const a = idOf(base, 'A')
    const b = idOf(base, 'B')
    const rows = boomerang(base, ctx, [a, b], '2026-12-12', TODAY)
    const out = edit(rows, ctx, (view) => slotByPrefix(setText(view, ctx, a, '9am A'), ctx, [a], TODAY, 0))
    expect(out[a]).toMatchObject({ text: 'A', slot: '2026-12-09T09', due: null, laterRank: null, parentId: rows[a]!.parentId, rank: rows[a]!.rank })
    expect(texts(out)).toBe('B')
  })

  it('in Later, a line brought up beside a line of Later takes its day in place of its own hour', () => {
    const { ctx, rows: base } = table('A\n  kid\nB')
    const a = idOf(base, 'A')
    const kid = idOf(base, 'kid')
    const sent = boomerang(base, ctx, [a], '2026-12-12', TODAY)
    const rows: Rows = { ...sent, [kid]: { ...sent[kid]!, slot: '2026-12-09T09' } }
    const out = edit(rows, ctx, (view) => moveNodes(view, ctx, [kid], { parentId: null, afterId: a }))
    expect(out[kid]).toMatchObject({ due: '2026-12-12', slot: null })
  })

  it('in Today, a line of Later moved into an hour is out of Later', () => {
    const { ctx, rows: base } = table('A\nB')
    const a = idOf(base, 'A')
    const b = idOf(base, 'B')
    const now = boomerang(base, ctx, [a], TODAY, TODAY)
    // (A line from before, with a reminder and the day both.)
    const rows: Rows = { ...now, [a]: { ...now[a]!, slot: TODAY }, [b]: { ...now[b]!, slot: '2026-12-09T15' } }
    const key = dayKey(TODAY, 0)
    const view = scopeSlot(rows, key)
    const next = moveNodes(view.rows, ctx, [a], { parentId: null, afterId: b })
    const back = unscopeSlot(rows, key, view, changedRows(view.rows, next)).find((r) => r.id === a)!
    expect(back).toMatchObject({ slot: '2026-12-09T15', due: null, laterRank: null })
  })

  it('refuses a day that is not one, a pad row, and leaves a line that has the day alone', () => {
    const { ctx, rows } = table('A')
    expect(boomerang(rows, ctx, [idOf(rows, 'A')], 'soon', TODAY)).toBe(rows)
    expect(boomerang(rows, ctx, [work(rows)], '2026-12-12', TODAY)).toBe(rows)
    const out = boomerang(rows, ctx, [idOf(rows, 'A')], '2026-12-12', TODAY)
    expect(boomerang(out, ctx, [idOf(rows, 'A')], '2026-12-12', TODAY)).toBe(out)
  })

  it('clearLater takes the reminder off', () => {
    const { ctx, rows } = table('A')
    const a = idOf(rows, 'A')
    const out = clearLater(boomerang(rows, ctx, [a], '2026-12-12', TODAY), ctx, [a])
    expect([out[a]!.due, out[a]!.laterRank]).toEqual([null, null])
    expect(clearLater(rows, ctx, [a])).toBe(rows)
  })
})

describe('the Inbox', () => {
  it('leaves out its own lines that are away, but not one that is held, nor one that is back', () => {
    const { ctx, rows: base } = table('A\n  a1\nB\nC')
    let rows = boomerang(base, ctx, [idOf(base, 'A')], '2026-12-12', TODAY)
    rows = boomerang(rows, ctx, [idOf(base, 'B')], TODAY, TODAY)
    const shown = scopePad(rows, null, 'shown')
    expect(shape(hideAway(shown, TODAY))).toBe(`>${TODAY} B\nC`)
    expect(shape(hideAway(shown, TODAY, new Set([idOf(base, 'A')])))).toBe(`>2026-12-12 A\n  a1\n>${TODAY} B\nC`)
    expect(shape(hideAway(shown, '2026-12-12'))).toBe(`>2026-12-12 A\n  a1\n>${TODAY} B\nC`)
    const none = scopePad(base, null, 'shown')
    expect(hideAway(none, TODAY)).toBe(none)
  })
})

describe('Later\'s order', () => {
  it('is Now first, then the days ahead; a line joins the end of a day, and the top of Now', () => {
    const { ctx, rows: base } = table('A\nB\nC\nD\nE')
    const id = (t: string) => idOf(base, t)
    let rows = boomerang(base, ctx, [id('A')], '2026-12-12', TODAY)
    rows = boomerang(rows, ctx, [id('B')], '2026-12-10', TODAY)
    rows = boomerang(rows, ctx, [id('C')], '2026-12-12', TODAY)
    rows = boomerang(rows, ctx, [id('D')], TODAY, TODAY)
    rows = boomerang(rows, ctx, [id('E')], TODAY, TODAY)
    expect(texts(rows)).toBe('E D B A C')
    // A day that comes puts its lines at the top of Now, in their order, with no write.
    expect(texts(rows, '2026-12-10')).toBe('B E D A C')
    expect(texts(rows, '2026-12-12')).toBe('A C B E D')
    expect(boomerangGroups(rows).map((g) => `${g.due}:${g.lines.map((r) => r.text).join('')}`)).toEqual([`${TODAY}:ED`, '2026-12-10:B', '2026-12-12:AC'])
  })

  it('lines with no rank (from a build before) come after those with one', () => {
    const { rows: base } = table('A\nB')
    const rows: Rows = { ...base, [idOf(base, 'A')]: { ...base[idOf(base, 'A')]!, due: '2026-12-01' }, [idOf(base, 'B')]: { ...base[idOf(base, 'B')]!, due: '2026-12-05' } }
    expect(texts(rows)).toBe('B A')
  })
})

describe('Later as a view', () => {
  function sample() {
    const { ctx, rows: base } = table('A\n  a1\nB\nC')
    const t = insertAt(base, ctx, { parentId: work(base), afterId: null }, 'T')
    let rows = boomerang(t.rows, ctx, [idOf(base, 'A')], TODAY, TODAY)
    rows = boomerang(rows, ctx, [t.newId], TODAY, TODAY)
    rows = boomerang(rows, ctx, [idOf(base, 'B')], '2026-12-12', TODAY)
    rows = boomerang(rows, ctx, [idOf(base, 'C')], '2026-12-12', TODAY)
    return { ctx, rows, id: (text: string) => idOf(rows, text) }
  }

  it('with the day, lists what else is ahead with its own lines: the later days over them, the templates under; an edit leaves each where it is', () => {
    const { ctx, rows: base } = table('A\nB\nC\n  c1\nD\nE')
    const key = dayKey(TODAY, 0)
    let rows = boomerang(base, ctx, [idOf(base, 'A')], '2026-12-12', TODAY)
    rows = setSlot(rows, ctx, [idOf(base, 'C')], '2026-12-11')
    rows = setSlot(rows, ctx, [idOf(base, 'B')], '2026-12-10T09')
    rows = setSlot(rows, ctx, [idOf(base, 'D')], TODAY)
    // Without the day's key it is Later's own lines only.
    expect(scopeLater(rows, TODAY).extra.size).toBe(0)
    const view = scopeLater(rows, TODAY, key)
    expect(Object.values(view.rows).filter((r) => r.parentId === null).sort((x, y) => (x.rank < y.rank ? -1 : 1)).map((r) => r.text)).toEqual(['B', 'C', 'A'])
    expect(view.groups.get(idOf(rows, 'A'))).toBe('2026-12-12')
    expect([...view.extra].map(([id, part]) => `${rows[id]!.text}:${part}`)).toEqual(['B:upcoming', 'C:upcoming'])
    expect(view.rows[idOf(rows, 'c1')]).toBeDefined()
    expect(view.tops).toEqual([idOf(rows, 'A')])
    expect(scopeLater(rows, TODAY, key)).toBe(view)
    // Today, asked for as the screen asks, has neither: the day and nothing after it.
    expect(Object.keys(scopeSlot(rows, dayKey(TODAY, 0, 'today')).rows).map((id) => rows[id]!.text)).toEqual(['D'])
    expect(Object.keys(scopeSlot(rows, key).rows)).toHaveLength(4)
    // Words change; the place in the pad and the slot stay, and Later's order is not touched.
    const b = rows[idOf(rows, 'B')]!
    const next = setText(view.rows, ctx, b.id, 'B2')
    const back = unscopeLater(rows, view, changedRows(view.rows, next), TODAY, ctx.now)
    expect(back).toHaveLength(1)
    expect(back[0]).toMatchObject({ id: b.id, text: 'B2', parentId: b.parentId, rank: b.rank, slot: b.slot, laterRank: null })
    // A line made under one given to a later day is the Inbox's, for that day.
    const made = insertAt(view.rows, ctx, { parentId: null, afterId: b.id }, 'new')
    const put = unscopeLater(rows, view, changedRows(view.rows, made.rows), TODAY, ctx.now)
    // It keeps the place it was made at, after that line: the two take the day's own order.
    expect(put).toHaveLength(2)
    expect(put[0]).toMatchObject({ id: made.newId, parentId: null, slot: b.slot, due: null })
    expect(put[0]!.rank < rows[idOf(rows, 'A')]!.rank).toBe(true)
    expect(put[1]).toMatchObject({ id: b.id, parentId: b.parentId, rank: b.rank, slot: b.slot })
    expect(put[1]!.slotRank! < put[0]!.slotRank!).toBe(true)
  })

  it('lists lines of every pad with what is under them, with a heading per group', () => {
    const { rows, id } = sample()
    expect(later(rows)).toBe(`>${TODAY} T\n>${TODAY} A\n  a1\n>2026-12-12 B\n>2026-12-12 C`)
    const view = scopeLater(rows, TODAY)
    expect([...view.heads]).toEqual([[id('T'), NOW], [id('B'), '2026-12-12']])
    expect(scopeLater(rows, TODAY)).toBe(view)
    const flat = flatten(buildIndex(view.rows), true)
    expect([...dueHeads(flat, view.rows, TODAY).values()]).toEqual([NOW, '2026-12-12'])
  })

  it('a line under one that has a reminder is listed under it only', () => {
    const { ctx, rows, id } = sample()
    const out = boomerang(rows, ctx, [id('a1')], '2026-12-20', TODAY)
    expect(later(out)).toBe(`>${TODAY} T\n>${TODAY} A\n  >2026-12-20 a1\n>2026-12-12 B\n>2026-12-12 C`)
  })

  it('an edit to a line is kept, and the line stays in its pad', () => {
    const { ctx, rows, id } = sample()
    const out = edit(rows, ctx, (v) => setText(v, ctx, id('T'), 'T2'))
    expect(out[id('T')]!.text).toBe('T2')
    expect(out[id('T')]!.parentId).toBe(work(rows))
    expect(out[id('T')]!.rank).toBe(rows[id('T')]!.rank)
  })

  it('a move within a group changes Later\'s order and nothing else', () => {
    const { ctx, rows, id } = sample()
    const out = edit(rows, ctx, (v) => moveNodes(v, ctx, [id('C')], { parentId: null, afterId: id('A') }))
    expect(later(out)).toBe(`>${TODAY} T\n>${TODAY} A\n  a1\n>2026-12-12 C\n>2026-12-12 B`)
    expect(shape(scopePad(out, null, 'shown'))).toBe(shape(scopePad(rows, null, 'shown')))
    expect(changedRows(rows, out).map((r) => r.text)).toEqual(['C'])
    // The ranks still run against the days: on the 12th C and B are on top of Now.
    expect(texts(out, '2026-12-12')).toBe('C B T A')
  })

  it('a line dragged out of its day is back at that day\'s near edge', () => {
    const { ctx, rows, id } = sample()
    const out = edit(rows, ctx, (v) => moveNodes(v, ctx, [id('C')], { parentId: null, afterId: null }))
    expect(later(out)).toBe(`>${TODAY} T\n>${TODAY} A\n  a1\n>2026-12-12 C\n>2026-12-12 B`)
    expect(out[id('C')]!.due).toBe('2026-12-12')
  })

  it('lines with no rank are all given one on the first move', () => {
    const { ctx, rows: base } = table('A\nB\nC')
    const due = (rows: Rows, t: string, d: string): Rows => ({ ...rows, [idOf(base, t)]: { ...rows[idOf(base, t)]!, due: d } })
    const rows = due(due(due(base, 'A', '2026-12-12'), 'B', '2026-12-12'), 'C', '2026-12-01')
    expect(later(rows)).toBe('>2026-12-01 C\n>2026-12-12 A\n>2026-12-12 B')
    const out = edit(rows, ctx, (v) => moveNodes(v, ctx, [idOf(base, 'B')], { parentId: null, afterId: idOf(base, 'C') }))
    expect(later(out)).toBe('>2026-12-01 C\n>2026-12-12 B\n>2026-12-12 A')
    expect(['A', 'B', 'C'].every((t) => out[idOf(base, t)]!.laterRank !== null)).toBe(true)
    expect(texts(out, '2026-12-12')).toBe('B A C')
  })

  it('a new line is the Inbox\'s, with the day of the line above it, shown right under that line', () => {
    const { ctx, rows, id } = sample()
    let made = ''
    const out = edit(rows, ctx, (v) => {
      const res = insertAt(v, ctx, { parentId: null, afterId: id('T') }, 'N')
      made = res.newId
      return res.rows
    })
    expect(out[made]!.parentId).toBeNull()
    expect(out[made]!.due).toBe(TODAY)
    expect(later(out)).toBe(`>${TODAY} T\n>${TODAY} N\n>${TODAY} A\n  a1\n>2026-12-12 B\n>2026-12-12 C`)
    expect(shape(scopePad(out, work(rows), 'shown'))).toBe(`>${TODAY} T`)
  })

  it('with nothing in Later, a new line is the Inbox\'s, for today', () => {
    const { ctx, rows } = table('A')
    let made = ''
    const out = edit(rows, ctx, (v) => {
      const res = insertAt(v, ctx, { parentId: null, afterId: null }, 'N')
      made = res.newId
      return res.rows
    })
    expect([out[made]!.parentId, out[made]!.due]).toEqual([null, TODAY])
    expect(shape(scopePad(out, null, 'shown'))).toBe(`>${TODAY} N\nA`)
  })
})

describe('the rest', () => {
  it('clearFresh takes the dot off', () => {
    const { ctx, rows: base } = table('A')
    const a = idOf(base, 'A')
    const rows: Rows = { ...base, [a]: { ...base[a]!, fresh: true } }
    expect(clearFresh(rows, ctx, [a])[a]!.fresh).toBe(false)
    expect(clearFresh(base, ctx, [a])).toBe(base)
  })

  it('says a day in words', () => {
    expect(dueLabel(NOW, TODAY)).toBe('Now')
    expect(dueLabel(TODAY, TODAY)).toBe('Today')
    expect(dueLabel('2026-12-10', TODAY)).toBe('Tomorrow')
    expect(dueLabel('2026-12-11', TODAY)).toBe('Fri, Dec 11')
    expect(dueLabel('2027-01-04', TODAY)).toBe('Mon, Jan 4, 2027')
  })

  it('a day starts at the day start, in local time', () => {
    expect(dayStartAt('2026-12-09', 6).getHours()).toBe(6)
  })
})
