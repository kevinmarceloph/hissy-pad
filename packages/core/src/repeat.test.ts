import { describe, expect, it } from 'vitest'
import {
  addUnits, comingRepeats, formatRepeat, deliverRepeats, derivedId, makeRepeat, nextAfter, nextRepeatDay, onOrAfter, parseRepeat, repeatLabel, repeatLink, repeatNote, repeatSlot,
  setRepeat, setRepeatSlot, settleRepeats, shiftSlot, spawnUpcoming, stopRepeat, unlinkRepeat, type RepeatChoice,
} from './repeat'
import { boomerang, clearLater, FOREVER } from './boomerang'
import { insertAt, moveNodes, remove, setDone, setSlot } from './ops'
import { dayKey, scopeSlot, slotKey, slotLabel, unscopeSlot } from './slot'
import { hideScheduled, scheduledCount } from './schedule'
import { createPad, padCounts, scopePad, settleFixedPads } from './pads'
import { idOf, pad, shape, testCtx } from './testing'
import type { NodeRow, OpCtx, Rows } from './types'

const TODAY = '2026-12-01' // a Tuesday
const weekly: RepeatChoice = { mode: 'every', n: 1, unit: 'w', keep: 'reuse' }

function table(outline: string) {
  const ctx = testCtx()
  const rows = settleFixedPads(pad(outline, ctx), ctx)
  return { ctx, rows }
}
// The top-level lines of a day's view (Today on that day), in its order, less the templates
// it lists last.
const dayTops = (rows: Rows, day: string) => Object.values(scopeSlot(rows, dayKey(day, 0)).rows).filter((r) => r.parentId === null && !r.repeat).sort((a, b) => (a.rank < b.rank ? -1 : 1))
const rule = (rows: Rows, id: string) => parseRepeat(rows[id]!.repeat)!
// A line made recurring, settled as the store does it.
function made(outline: string, choice: RepeatChoice, patch: Partial<NodeRow> = {}) {
  const { ctx, rows: base } = table(outline)
  const id = idOf(base, 'A')
  const res = makeRepeat({ ...base, [id]: { ...base[id]!, ...patch } }, ctx, id, choice, TODAY, 0)
  return { ctx, id, t: res.templateId, rows: settleRepeats(res.rows, ctx) }
}
const done = (rows: Rows, ctx: OpCtx, id: string, at: string): Rows => {
  const out = setDone(rows, ctx, [id], true)
  return { ...out, [id]: { ...out[id]!, doneAt: at } }
}

describe('days', () => {
  it('adds days, weeks, months and years, a short month taking its last day', () => {
    expect(addUnits('2026-12-30', 3, 'd')).toBe('2027-01-02')
    expect(addUnits('2026-12-01', 2, 'w')).toBe('2026-12-15')
    expect(addUnits('2027-01-31', 1, 'm')).toBe('2027-02-28')
    expect(addUnits('2028-02-29', 1, 'y')).toBe('2029-02-28')
  })

  it('counts from the start, so the 31st does not drift to the 28th', () => {
    const r = { from: '2027-01-31', n: 1, unit: 'm' as const }
    expect(nextAfter(r, '2027-01-31')).toBe('2027-02-28')
    expect(nextAfter(r, '2027-02-28')).toBe('2027-03-31')
    expect(onOrAfter(r, '2026-06-01')).toBe('2027-01-31')
    expect(onOrAfter({ from: '2026-12-01', n: 2, unit: 'w' }, '2027-03-01')).toBe('2027-03-09')
    expect(onOrAfter({ from: '2026-12-01', n: 3, unit: 'd' }, '2026-12-04')).toBe('2026-12-04')
  })

  it('moves a slot by whole days, a run over midnight included', () => {
    expect(shiftSlot('2026-12-01T09', 7)).toBe('2026-12-08T09')
    expect(shiftSlot('2026-12-01T23+2,2026-12-01T09', 1)).toBe('2026-12-02T09,2026-12-02T23+2')
    expect(shiftSlot(null, 3)).toBe(null)
  })

  it('says a rule in words', () => {
    expect(repeatLabel({ mode: 'every', n: 1, unit: 'd' })).toBe('Every day')
    expect(repeatLabel({ mode: 'every', n: 2, unit: 'w' })).toBe('Every 2 weeks')
    expect(repeatLabel({ mode: 'after', n: 3, unit: 'd' })).toBe('3 days after it is done')
    expect(repeatLabel({ mode: 'after', n: 1, unit: 'm' })).toBe('A month after it is done')
  })
})

describe('derivedId', () => {
  it('is the same for the same pair, differs for another, and is shaped like a uuid', () => {
    const a = derivedId('3f0c2d5e-1111-4222-8333-444455556666', '2026-12-08')
    expect(a).toBe(derivedId('3f0c2d5e-1111-4222-8333-444455556666', '2026-12-08'))
    expect(a).not.toBe(derivedId('3f0c2d5e-1111-4222-8333-444455556666', '2026-12-09'))
    expect(a).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/)
    const seen = new Set(Array.from({ length: 2000 }, (_, i) => derivedId('t', String(i))))
    expect(seen.size).toBe(2000)
  })
})

describe('makeRepeat', () => {
  it('copies the line and what is under it to a template right after it, and links the line to it', () => {
    const { rows, id, t } = made('A\n  a1\n  a2\nB', weekly)
    expect(shape(rows)).toBe(`A\n  a1\n  a2\n>${FOREVER} A\n  a1\n  a2\nB`)
    expect(rows[id]!.origin).toBe(t)
    expect(rule(rows, t)).toMatchObject({ mode: 'every', n: 1, unit: 'w', keep: 'reuse', from: TODAY, next: '2026-12-08', slot: null })
    expect(repeatLink(rows, id)).toMatchObject({ role: 'instance', templateId: t })
    expect(repeatLink(rows, t)).toMatchObject({ role: 'template', templateId: t })
    expect(repeatLink(rows, idOf(rows, 'B'))).toBe(null)
    // The template is in no pad's lines or count, like a line that is away, and not on
    // screen in its pad: its place is Today's Recurring section.
    expect(shape(scopePad(rows, null))).toBe('A\n  a1\n  a2\nB')
    expect(shape(scopePad(rows, null, 'shown'))).toBe('A\n  a1\n  a2\nB')
    expect(padCounts(rows).get(null)).toBe(2)
    expect(shape(scopePad(rows, null, true))).toBe(`A\n  a1\n  a2\n>${FOREVER} A\n  a1\n  a2\nB`)
  })

  it('makes the template in the line\'s pad, at the top level of its place, and its instances land there', () => {
    const base = table('X')
    const work = createPad(base.rows, base.ctx, 'Work')
    const a = insertAt(work.rows, base.ctx, { parentId: work.padId, afterId: null }, 'A')
    const k = insertAt(a.rows, base.ctx, { parentId: a.newId, afterId: null }, 'kid')
    const res = makeRepeat(k.rows, base.ctx, k.newId, { mode: 'every', n: 1, unit: 'd', keep: 'reuse' }, TODAY, 0)
    let rows = settleRepeats(res.rows, base.ctx)
    expect(rows[res.templateId]!.parentId).toBe(work.padId)
    expect(rows[res.templateId]!.repeat).not.toBe(null)
    expect(shape(scopePad(rows, work.padId, true))).toBe(`A\n  kid\n>${FOREVER} kid`)
    rows = remove(rows, base.ctx, [k.newId])
    rows = deliverRepeats(rows, base.ctx, '2026-12-02', 0)
    expect(shape(scopePad(rows, work.padId, 'shown'))).toBe('*kid\nA')
  })

  it('starts the count on the day of the line\'s hour and keeps the hours', () => {
    const { rows, t } = made('A', weekly, { slot: '2026-12-03T09+2' })
    expect(rule(rows, t)).toMatchObject({ from: '2026-12-03', next: '2026-12-10', slot: '2026-12-03T09+2', at: '2026-12-03' })
    expect(repeatSlot(rule(rows, t))).toBe('2026-12-10T09+2')
    expect(rows[t]!.slot).toBe(null)
  })

  it('leaves a crossed-out state, a pin and a pad row behind, and refuses a template', () => {
    const { rows, t, ctx } = made('A', weekly, { done: true, doneAt: '2026-12-01T03:00:00.000Z', pinned: true })
    expect([rows[t]!.done, rows[t]!.pinned]).toEqual([false, false])
    expect(makeRepeat(rows, ctx, t, weekly, TODAY, 0).rows).toBe(rows)
    const work = createPad(rows, ctx, 'Work')
    expect(makeRepeat(work.rows, ctx, work.padId, weekly, TODAY, 0).rows).toBe(work.rows)
  })

})

describe('deliverRepeats: every', () => {
  it('does nothing before the day', () => {
    const { rows, ctx } = made('A', weekly)
    expect(deliverRepeats(rows, ctx, '2026-12-07', 0)).toBe(rows)
    expect(nextRepeatDay(rows, 0)).toBe('2026-12-08')
  })

  it('reuse: the instance still open stays where it is, fresh, given to the day, and the rule moves on', () => {
    const { rows, ctx, id, t } = made('B\nA\n  a1', weekly)
    expect(shape(scopePad(rows, null))).toBe('B\nA\n  a1')
    const out = deliverRepeats(rows, ctx, '2026-12-08', 0)
    expect(shape(scopePad(out, null))).toBe('B\n*A\n  a1')
    // No hours in the rule: its slot is the day alone, so it is one of that day's own lines.
    expect(out[id]!.slot).toBe('2026-12-08')
    expect(dayTops(out, '2026-12-08').map((r) => r.id)).toEqual([id])
    expect(rule(out, t).next).toBe('2026-12-15')
    // Stamped just after its own last write, so an edit a device has not heard of wins over it.
    expect(out[id]!.updatedAt).toBe(new Date(new Date(rows[id]!.updatedAt).getTime() + 1).toISOString())
  })

  it('reuse: with the last one crossed out, a new copy is made from the template as it is now', () => {
    const { rows: base, ctx, id, t } = made('A\n  a1', weekly)
    let rows = done(base, ctx, id, '2026-12-02T03:00:00.000Z')
    const kid = Object.values(rows).find((r) => r.parentId === t)!
    rows = { ...rows, [kid.id]: { ...kid, text: 'a1 edited' } }
    const out = deliverRepeats(rows, ctx, '2026-12-08', 0)
    expect(shape(scopePad(out, null))).toBe('*A\n  a1 edited\n~A\n  a1')
    const copy = out[derivedId(t, '2026-12-08')]!
    expect([copy.origin, copy.done, copy.due, copy.repeat, copy.parentId, copy.slot]).toEqual([t, false, null, null, null, '2026-12-08'])
    expect(dayTops(out, '2026-12-08').map((r) => r.id)).toEqual([copy.id])
  })

  it('replace: the one still open is archived for a fresh copy', () => {
    const { rows, ctx, id, t } = made('A', { ...weekly, keep: 'replace' })
    const out = deliverRepeats(rows, ctx, '2026-12-08', 0)
    expect(out[id]!.deletedAt).not.toBe(null)
    expect(shape(scopePad(out, null))).toBe('*A')
    expect(out[derivedId(t, '2026-12-08')]).toMatchObject({ origin: t, parentId: null, slot: '2026-12-08' })
  })

  it('add: every missed day makes its own, the old ones left alone', () => {
    const { rows, ctx, id, t } = made('A', { mode: 'every', n: 1, unit: 'd', keep: 'add' })
    const out = deliverRepeats(rows, ctx, '2026-12-03', 0)
    // Each lands at the top, so the newest day is first; each is given to its own day.
    expect(shape(scopePad(out, null))).toBe('*A\n*A\nA')
    expect(Object.values(scopePad(out, null)).sort((a, b) => (a.rank < b.rank ? -1 : 1)).map((r) => r.slot)).toEqual(['2026-12-03', '2026-12-02', null])
    expect(out[id]).toBe(rows[id])
    // On the 3rd the one of the 2nd is a day late, and still in the day.
    expect(dayTops(out, '2026-12-03').map((r) => r.id)).toEqual([derivedId(t, '2026-12-03'), derivedId(t, '2026-12-02')])
    expect(rule(out, t).next).toBe('2026-12-04')
  })

  it('reuse: an instance reopened after the next was made ahead stays where it is, and the day has one', () => {
    const daily: RepeatChoice = { mode: 'every', n: 1, unit: 'd', keep: 'reuse' }
    const { rows: base, ctx, id, t } = made('A', daily, { slot: `${TODAY}T20` })
    // The 1st's is crossed out, so the 2nd's is made ahead; then the 1st's is reopened.
    const first = deliverRepeats(base, ctx, TODAY, 0)
    const ahead = spawnUpcoming(done(first, ctx, id, '2026-12-01T12:00:00.000Z'), ctx, TODAY, 0)
    const own = derivedId(t, '2026-12-02')
    expect(ahead[own]!.slot).toBe('2026-12-02T20')
    const reopened = setDone(ahead, ctx, [id], false)
    const out = deliverRepeats(reopened, ctx, '2026-12-02', 0)
    expect(out[id]!.slot).toBe('2026-12-01T20')
    const at8 = (rows: Rows, day: string) => Object.values(rows).filter((r) => r.origin === t && r.slot === `${day}T20`).map((r) => r.id)
    expect(at8(out, '2026-12-02')).toEqual([own])
    expect(rule(out, t).next).toBe('2026-12-03')
    // Both still open on the 3rd: one of them is used again (the latest), not both.
    const next = deliverRepeats(out, ctx, '2026-12-03', 0)
    expect(at8(next, '2026-12-03')).toEqual([own])
    expect(next[id]!.slot).toBe('2026-12-01T20')
    expect(next[derivedId(t, '2026-12-03')]).toBeUndefined()
    // With that one done, the one left open from the 1st is the 4th's.
    const last = deliverRepeats(done(next, ctx, own, '2026-12-03T12:00:00.000Z'), ctx, '2026-12-04', 0)
    expect(at8(last, '2026-12-04')).toEqual([id])
  })

  it('reuse and replace make up for missed days once', () => {
    const { rows, ctx, id, t } = made('A', { mode: 'every', n: 1, unit: 'd', keep: 'reuse' })
    const out = deliverRepeats(rows, ctx, '2026-12-20', 0)
    expect(shape(scopePad(out, null))).toBe('*A')
    expect(out[id]!.slot).toBe('2026-12-20')
    expect(rule(out, t).next).toBe('2026-12-21')
  })

  it('an instance lands under the pins of the Inbox', () => {
    const { rows: base, ctx, id, t } = made('P\nA', weekly)
    const p = idOf(base, 'P')
    const rows = done({ ...base, [p]: { ...base[p]!, pinned: true } }, ctx, id, '2026-12-02T03:00:00.000Z')
    const out = deliverRepeats(rows, ctx, '2026-12-08', 0)
    expect(shape(scopePad(out, null))).toBe('^P\n*A\n~A')
    expect(out[derivedId(t, '2026-12-08')]!.slot).toBe('2026-12-08')
  })

  it('writes the same rows on every device, and nothing the second time', () => {
    const { rows: base, ctx, id } = made('A\n  a1', { ...weekly, keep: 'add' })
    const rows = done(base, ctx, id, '2026-12-02T03:00:00.000Z')
    const one = deliverRepeats(rows, testCtx(), '2026-12-08', 0)
    const two = deliverRepeats(rows, testCtx(), '2026-12-09', 0)
    const fresh = (out: Rows) => Object.values(out).filter((r) => !(r.id in rows)).sort((a, b) => (a.id < b.id ? -1 : 1))
    expect(fresh(one)).toEqual(fresh(two))
    expect(fresh(one).length).toBe(2)
    // The copy is the 8th's on both, whatever day the device woke up on.
    expect(fresh(one).filter((r) => r.parentId === null).map((r) => r.slot)).toEqual(['2026-12-08'])
    expect(deliverRepeats(one, ctx, '2026-12-08', 0)).toBe(one)
  })

  it('loses to a crossing out it had not heard of, so the day has one instance and not two', () => {
    const { rows: shared, ctx, id, t } = made('A', { mode: 'every', n: 1, unit: 'd', keep: 'reuse' }, { slot: '2026-12-01T20' })
    // One device: crossed out on the evening of the 1st, and the 2nd's is made ahead.
    const evening = { ...ctx, now: () => '2026-12-01T21:00:00.000Z' }
    const here = spawnUpcoming(setDone(shared, evening, [id], true), evening, '2026-12-01', 0, [t], true)
    // Another, which has not synced since: the 2nd starts, and it uses the open one again.
    const there = deliverRepeats(shared, { ...ctx, now: () => '2026-12-02T07:00:00.000Z' }, '2026-12-02', 0)
    expect(there[id]).toMatchObject({ slot: '2026-12-02T20', done: false })
    // Last write wins, row by row, as the server has it.
    const merged: Record<string, NodeRow> = { ...there }
    for (const r of Object.values(here)) if (!merged[r.id] || r.updatedAt > merged[r.id]!.updatedAt) merged[r.id] = r
    const open = Object.values(merged).filter((r) => r.origin === t && !r.repeat && !r.done && r.deletedAt === null)
    expect(open.map((r) => r.id)).toEqual([derivedId(t, '2026-12-02')])
    expect(merged[id]).toMatchObject({ slot: '2026-12-01T20', done: true })
    // And two devices that use the same open one again write the same row.
    expect(deliverRepeats(shared, { ...ctx, now: () => '2026-12-02T09:00:00.000Z' }, '2026-12-02', 0)[id]).toEqual(there[id])
  })

  it('puts an instance with hours in them on its day, at the top of the Inbox: one of the day\'s scheduled lines', () => {
    const { rows: base, ctx, id, t } = made('A\nB', weekly, { slot: '2026-12-01T09' })
    const b = idOf(base, 'B')
    let rows: Rows = { ...base, [b]: { ...base[b]!, slot: '2026-12-08' } }
    rows = done(rows, ctx, id, '2026-12-01T10:00:00.000Z')
    const out = deliverRepeats(rows, ctx, '2026-12-08', 0)
    const copy = derivedId(t, '2026-12-08')
    expect(shape(scopePad(out, null))).toBe('*A\n~A\nB')
    expect(out[copy]).toMatchObject({ parentId: null, slot: '2026-12-08T09' })
    // The day lists its own line first, then the one with an hour.
    expect(dayTops(out, '2026-12-08').map((r) => r.id)).toEqual([b, copy])
    expect(scopeSlot(out, dayKey('2026-12-08', 0, 'scheduled')).rows[copy]).toBeDefined()
  })

  it('leaves an archived template and one with a broken rule alone', () => {
    const { rows, ctx, t } = made('A', weekly)
    const gone = remove(rows, ctx, [t])
    expect(deliverRepeats(gone, ctx, '2026-12-08', 0)).toBe(gone)
    const broken = { ...rows, [t]: { ...rows[t]!, repeat: '{"mode":"every"' } }
    expect(deliverRepeats(broken, ctx, '2026-12-08', 0)).toBe(broken)
  })
})

describe('spawnUpcoming: the next one, as soon as the last is done', () => {
  it('makes the next instance, given to its day, so the day\'s view lists it under Upcoming', () => {
    const { rows: base, ctx, id, t } = made('A\n  a1', weekly)
    expect(spawnUpcoming(base, ctx, TODAY, 0)).toBe(base)
    const rows = done(base, ctx, id, '2026-12-01T03:00:00.000Z')
    const out = spawnUpcoming(rows, ctx, TODAY, 0)
    const next = derivedId(t, '2026-12-08')
    expect(out[next]).toMatchObject({ origin: t, parentId: null, slot: '2026-12-08', done: false, fresh: false })
    expect(shape(scopePad(out, null))).toBe('A\n  a1\n~A\n  a1')
    const parts = scopeSlot(out, dayKey(TODAY, 0, 'upcoming')).rows
    expect(parts[next]).toBeDefined()
    // Once there, it is the open one: nothing more is made.
    expect(spawnUpcoming(out, ctx, TODAY, 0)).toBe(out)
  })

  it('the delivery takes the one made ahead as its day\'s instance, whatever the rule keeps', () => {
    for (const keep of ['reuse', 'replace', 'add'] as const) {
      const { rows: base, ctx, id, t } = made('A', { ...weekly, keep })
      const ahead = spawnUpcoming(done(base, ctx, id, '2026-12-01T03:00:00.000Z'), ctx, TODAY, 0)
      const next = derivedId(t, '2026-12-08')
      const out = deliverRepeats(ahead, ctx, '2026-12-08', 0)
      expect(out[next]).toMatchObject({ deletedAt: null, done: false, slot: '2026-12-08' })
      expect(Object.values(out).filter((r) => r.origin === t && r.deletedAt === null && !r.done)).toHaveLength(1)
      expect(rule(out, t).next).toBe('2026-12-15')
    }
  })

  it('the one made ahead, cancelled, done or archived before its day, makes the one after it', () => {
    for (const keep of ['reuse', 'replace', 'add'] as const) {
      for (const end of ['cancelled', 'done', 'archived'] as const) {
        const { rows: base, ctx, id, t } = made('A', { ...weekly, keep })
        const ahead = spawnUpcoming(done(base, ctx, id, '2026-12-01T03:00:00.000Z'), ctx, TODAY, 0)
        const first = derivedId(t, '2026-12-08')
        const second = derivedId(t, '2026-12-15')
        const ended = end === 'archived' ? remove(ahead, ctx, [first]) : setDone(ahead, ctx, [first], true, false, end === 'cancelled')
        const out = spawnUpcoming(ended, ctx, '2026-12-02', 0, [t], true)
        expect(out[second]).toMatchObject({ origin: t, slot: '2026-12-15', done: false, deletedAt: null, fresh: false })
        expect(out[first]).toBe(ended[first])
        expect(spawnUpcoming(out, ctx, '2026-12-02', 0)).toBe(out)
        // On the day of the one that was ended, the one after it stays for its own day.
        const on = deliverRepeats(out, ctx, '2026-12-08', 0)
        expect(on[second]).toMatchObject({ slot: '2026-12-15', done: false, deletedAt: null })
        expect(on[first]).toBe(ended[first])
        expect(rule(on, t).next).toBe('2026-12-15')
        expect(Object.values(on).filter((r) => r.origin === t && r.deletedAt === null && !r.done)).toHaveLength(1)
        // And on its own day it is that day's.
        const then = deliverRepeats(on, ctx, '2026-12-15', 0)
        expect(Object.values(then).filter((r) => r.origin === t && r.deletedAt === null && !r.done).map((r) => r.id)).toEqual([second])
      }
    }
  })

  it('weekly on Saturday: this Saturday\'s, cancelled and archived the day before, is not made again, and the next is next Saturday\'s', () => {
    // Kevin, 2027-01-01 (a Friday): the 2nd's was cancelled and archived ahead of its day.
    for (const keep of ['reuse', 'replace', 'add'] as const) {
      const { ctx, rows: base } = table('A')
      const id = idOf(base, 'A')
      const res = makeRepeat({ ...base, [id]: { ...base[id]!, slot: '2026-12-26T11+10' } }, ctx, id, { mode: 'every', n: 1, unit: 'w', keep, on: [6] }, '2026-12-26', 0)
      const t = res.templateId
      const sat = derivedId(t, '2027-01-02')
      const next = derivedId(t, '2027-01-09')
      const ahead = spawnUpcoming(done(settleRepeats(res.rows, ctx), ctx, id, '2026-12-26T12:00:00.000Z'), ctx, '2026-12-26', 0)
      expect(ahead[sat]).toMatchObject({ slot: '2027-01-02T11+10', done: false })
      // Cancelled, then archived: two edits, as the store hands them over.
      const cancelled = spawnUpcoming(setDone(ahead, ctx, [sat], true, false, true), ctx, '2027-01-01', 0, [t], true)
      const ended = spawnUpcoming(remove(cancelled, ctx, [sat]), ctx, '2027-01-01', 0, [t], true)
      const open = (rows: Rows) => Object.values(rows).filter((r) => r.origin === t && r.deletedAt === null && !r.done).map((r) => r.id)
      expect(open(ended)).toEqual([next])
      expect(ended[next]).toMatchObject({ slot: '2027-01-09T11+10', fresh: false })
      expect(ended[sat]).toMatchObject({ done: true, cancelled: true, trashed: false })
      expect(ended[sat]!.deletedAt).not.toBeNull()
      expect(repeatNote(ended, t, '2027-01-01', 0)).toBe('Every week on Sat, next Sat, Jan 9 at 11am-9pm')
      // Saturday's hours show nothing coming, and the Saturday after has its instance.
      expect(comingRepeats(ended, '2027-01-02', 0).size).toBe(0)
      expect(comingRepeats(ended, '2027-01-09', 0).size).toBe(0)
      expect(comingRepeats(ended, '2027-01-16', 0).size).toBe(10)
      // On Saturday, and on every day of the week after it, nothing is made for the 2nd.
      let rows = ended
      for (const day of ['2027-01-02', '2027-01-03', '2027-01-05', '2027-01-08']) {
        rows = deliverRepeats(rows, ctx, day, 0)
        expect(rows[sat]).toBe(ended[sat])
        expect(open(rows)).toEqual([next])
        expect(rows[next]!.slot).toBe('2027-01-09T11+10')
        expect(Object.values(rows).filter((r) => r.origin === t)).toHaveLength(3)
      }
      expect(rule(rows, t).next).toBe('2027-01-09')
      expect(open(deliverRepeats(rows, ctx, '2027-01-09', 0))).toEqual([next])
    }
  })

  it('a rule that waits: the one made ahead, cancelled the day the last was done, makes the one after it', () => {
    const { rows: base, ctx, id, t } = made('A', { mode: 'after', n: 3, unit: 'd', keep: 'reuse' })
    const ahead = spawnUpcoming(done(base, ctx, id, new Date(2026, 11, 4, 15).toISOString()), ctx, '2026-12-04', 0)
    const first = derivedId(t, '2026-12-07')
    expect(ahead[first]).toBeDefined()
    const cancelled = done(setDone(ahead, ctx, [first], true, false, true), ctx, first, new Date(2026, 11, 4, 16).toISOString())
    const out = spawnUpcoming(cancelled, ctx, '2026-12-04', 0, [t], true)
    expect(out[derivedId(t, '2026-12-10')]).toMatchObject({ origin: t, slot: '2026-12-10', done: false })
  })

  it('makes nothing for a day already due, nor for a template that was stopped', () => {
    const { rows: base, ctx, id, t } = made('A', weekly)
    const rows = done(base, ctx, id, '2026-12-01T03:00:00.000Z')
    expect(spawnUpcoming(rows, ctx, '2026-12-08', 0)).toBe(rows)
    const stopped = stopRepeat(rows, ctx, t)
    expect(spawnUpcoming(stopped, ctx, TODAY, 0)).toBe(stopped)
  })
})

describe('deliverRepeats: after', () => {
  const after: RepeatChoice = { mode: 'after', n: 3, unit: 'd', keep: 'reuse' }

  it('waits while the instance is open', () => {
    const { rows, ctx } = made('A', after)
    expect(deliverRepeats(rows, ctx, '2027-06-01', 0)).toBe(rows)
    expect(nextRepeatDay(rows, 0)).toBe(null)
  })

  it('makes the next one n days after the last was crossed out', () => {
    const { rows: base, ctx, id, t } = made('A', after)
    const rows = done(base, ctx, id, new Date(2026, 11, 4, 15).toISOString())
    expect(nextRepeatDay(rows, 0)).toBe('2026-12-07')
    // Before its day it is made ahead, given to the 7th (spawnUpcoming), and stays the one.
    const ahead = deliverRepeats(rows, ctx, '2026-12-06', 0)
    expect(ahead[derivedId(t, '2026-12-07')]).toMatchObject({ origin: t, slot: '2026-12-07', fresh: false })
    expect(deliverRepeats(ahead, ctx, '2026-12-07', 0)).toBe(ahead)
    const out = deliverRepeats(rows, ctx, '2026-12-07', 0)
    expect(shape(scopePad(out, null))).toBe('*A\n~A')
    expect(out[derivedId(t, '2026-12-07')]).toMatchObject({ origin: t, slot: '2026-12-07' })
    // That one is open, so nothing more comes.
    expect(deliverRepeats(out, ctx, '2026-12-30', 0)).toBe(out)
  })

  it('counts a day by the hour the day starts at', () => {
    const { rows: base, ctx, id } = made('A', after)
    // 2am on the 5th is still the 4th when the day starts at 6.
    const rows = done(base, ctx, id, new Date(2026, 11, 5, 2).toISOString())
    expect(nextRepeatDay(rows, 6)).toBe('2026-12-07')
  })

  it('counts an archived instance from the day it was archived', () => {
    const { rows: base, id } = made('A', after)
    const at = new Date(2026, 11, 2, 12).toISOString()
    const rows = remove(base, { now: () => at, newId: () => 'x' }, [id])
    expect(nextRepeatDay(rows, 0)).toBe('2026-12-05')
  })
})

describe('the rule', () => {
  it('changes from the template, the next day counted from today', () => {
    const { rows, ctx, t } = made('A', weekly)
    const out = setRepeat(rows, ctx, t, { mode: 'every', n: 2, unit: 'd', keep: 'add' }, '2026-12-04')
    expect(rule(out, t)).toMatchObject({ n: 2, unit: 'd', keep: 'add', from: TODAY, next: '2026-12-05' })
    expect(setRepeat(out, ctx, t, { mode: 'every', n: 2, unit: 'd', keep: 'add' }, '2026-12-04')).toBe(out)
    expect(rule(setRepeat(out, ctx, t, { mode: 'after', n: 1, unit: 'w', keep: 'reuse' }, '2026-12-04'), t)).toMatchObject({ mode: 'after', next: '2026-12-04' })
    expect(setRepeat(rows, ctx, idOf(rows, 'A'), weekly, TODAY)).toBe(rows)
  })

  it('takes hours from the hour picker: a day ahead moves the next instance to it', () => {
    const { rows, ctx, t } = made('A', weekly)
    const ahead = setRepeatSlot(rows, ctx, t, '2026-12-05T14', TODAY, 0)
    expect(rule(ahead, t)).toMatchObject({ from: '2026-12-05', next: '2026-12-05', slot: '2026-12-05T14' })
    const same = setRepeatSlot(rows, ctx, t, '2026-12-01T14', TODAY, 0)
    expect(rule(same, t)).toMatchObject({ from: TODAY, next: '2026-12-08' })
    expect(repeatSlot(rule(same, t))).toBe('2026-12-08T14')
    expect(rule(setRepeatSlot(same, ctx, t, null, TODAY, 0), t).slot).toBe(null)
  })

  it('says when the next one comes', () => {
    const { rows, t } = made('A', weekly)
    expect(repeatNote(rows, t, TODAY, 0)).toBe('Every week, next Tue, Dec 8')
    expect(repeatNote(rows, t, '2026-12-07', 0)).toBe('Every week, next tomorrow')
    const waiting = made('A', { mode: 'after', n: 1, unit: 'd', keep: 'reuse' })
    expect(repeatNote(waiting.rows, waiting.t, TODAY, 0)).toBe('A day after it is done')
  })

  it('stops: the template is a line of the Inbox again, and its instance an ordinary line', () => {
    const { rows, ctx, id, t } = made('A', weekly)
    const out = settleRepeats(stopRepeat(rows, ctx, t), ctx)
    expect(shape(scopePad(out, null))).toBe('A\nA')
    expect([out[t]!.repeat, out[t]!.due]).toEqual([null, null])
    expect(repeatLink(out, id)).toBe(null)
    expect(deliverRepeats(out, ctx, '2026-12-08', 0)).toBe(out)
  })

  it('unlinks an instance; an after rule then counts from today', () => {
    const { rows, ctx, id, t } = made('A', { mode: 'after', n: 2, unit: 'd', keep: 'reuse' })
    const out = unlinkRepeat(rows, ctx, [id], '2026-12-03')
    expect(out[id]!.origin).toBe(null)
    expect(rule(out, t).next).toBe('2026-12-05')
    const next = deliverRepeats(out, ctx, '2026-12-05', 0)
    expect(shape(scopePad(next, null))).toBe('*A\nA')
  })
})

describe('settleRepeats', () => {
  it('a template moved under another line is no template any more; in a pad or a sub-pad it still is', () => {
    const { rows, ctx, t } = made('A\nB', weekly)
    const moved = moveNodes(rows, ctx, [t], { parentId: idOf(rows, 'B'), afterId: null })
    const out = settleRepeats(moved, ctx, [t])
    expect([out[t]!.repeat, out[t]!.due]).toEqual([null, null])
    const work = createPad(rows, ctx, 'Work')
    const inPad = moveNodes(work.rows, ctx, [t], { parentId: work.padId, afterId: null })
    expect(settleRepeats(inPad, ctx, [t])).toBe(inPad)
  })

  it('keeps a template out for good, in no hour and on no pin, and a line with no rule is not', () => {
    const { rows, ctx, t } = made('A\nB', weekly)
    const b = idOf(rows, 'B')
    const bent = { ...rows, [t]: { ...rows[t]!, due: '2026-12-09', slot: '2026-12-01T09', pinned: true }, [b]: { ...rows[b]!, due: FOREVER } }
    const out = settleRepeats(bent, ctx)
    expect([out[t]!.due, out[t]!.slot, out[t]!.pinned, out[b]!.due]).toEqual([FOREVER, null, false, null])
    expect(settleRepeats(rows, ctx)).toBe(rows)
  })

  it('a reminder and its removal leave a template as it is', () => {
    const { rows, ctx, t } = made('A', weekly)
    expect(boomerang(rows, ctx, [t], '2026-12-09')).toBe(rows)
    expect(clearLater(rows, ctx, [t])).toBe(rows)
  })
})

describe('a template\'s hours', () => {
  it('are said after the day of the next one, and given to each new instance on its day', () => {
    const { rows: base, ctx, id, t } = made('A', weekly)
    const rows = setRepeatSlot(base, ctx, t, '2026-12-01T09+2,2026-12-01T15', TODAY, 0)
    expect(repeatNote(rows, t, TODAY, 0)).toBe('Every week, next Tue, Dec 8 at 9am-11am, 3pm')
    const out = deliverRepeats(done(rows, ctx, id, '2026-12-02T03:00:00.000Z'), ctx, '2026-12-08', 0)
    expect(out[derivedId(t, '2026-12-08')]!.slot).toBe('2026-12-08T09+2,2026-12-08T15')
    // The one after, a week on, by the same rule.
    const next = deliverRepeats(done(out, ctx, derivedId(t, '2026-12-08'), '2026-12-09T03:00:00.000Z'), ctx, '2026-12-15', 0)
    expect(next[derivedId(t, '2026-12-15')]!.slot).toBe('2026-12-15T09+2,2026-12-15T15')
  })

  it('are said without a day while the next one waits on the last', () => {
    const { rows: base, ctx, t } = made('A', { mode: 'after', n: 2, unit: 'd', keep: 'reuse' })
    const rows = setRepeatSlot(base, ctx, t, '2026-12-01T07', TODAY, 0)
    expect(repeatNote(rows, t, TODAY, 0)).toBe('2 days after it is done, at 7am')
  })
})

describe('hours on the lines under a template', () => {
  const kid = (rows: Rows, parent: string, text: string) => Object.values(rows).find((r) => r.parentId === parent && r.text === text)!

  it('are kept with no day when a line is made recurring, and each copy gets them on its day', () => {
    const { ctx, rows: base } = table('A\n  a1\n  a2')
    const a = idOf(base, 'A')
    const a1 = idOf(base, 'a1')
    const res = makeRepeat({ ...base, [a1]: { ...base[a1]!, slot: '2026-12-01T09+2' } }, ctx, a, weekly, TODAY, 0)
    const rows = settleRepeats(res.rows, ctx)
    const t = res.templateId
    expect(kid(rows, t, 'a1').slot).toBe('9999-01-01T09+2')
    expect(slotLabel(kid(rows, t, 'a1').slot!, TODAY)).toBe('9am-11am')
    // The first instance keeps its own.
    expect(rows[a1]!.slot).toBe('2026-12-01T09+2')
    const out = deliverRepeats(done(rows, ctx, a, '2026-12-02T03:00:00.000Z'), ctx, '2026-12-08', 0)
    const copy = derivedId(t, '2026-12-08')
    expect(kid(out, copy, 'a1').slot).toBe('2026-12-08T09+2')
    expect(kid(out, copy, 'a2').slot).toBe(null)
  })

  it('a line put in an hour under a template keeps the hours and not the day; out of it, it is in no hour', () => {
    const { rows, ctx, t } = made('A\n  a1\nB', weekly)
    const a1 = kid(rows, t, 'a1').id
    const put = settleRepeats(setSlot(rows, ctx, [a1], '2026-12-03T14,2026-12-03T16'), ctx, [a1])
    expect(put[a1]!.slot).toBe('9999-01-01T14,9999-01-01T16')
    expect(settleRepeats(put, ctx, [a1])).toBe(put)
    const moved = moveNodes(put, ctx, [a1], { parentId: null, afterId: null })
    expect(settleRepeats(moved, ctx, [a1])[a1]!.slot).toBe(null)
    // The template stops: what is under it is in no hour either.
    const stopped = settleRepeats(stopRepeat(put, ctx, t), ctx, [t])
    expect(stopped[a1]!.slot).toBe(null)
  })

  it('an hour before the day start belongs to the day before: 2am goes to the night of the copy\'s day', () => {
    const { rows, ctx, id, t } = made('A\n  a1', weekly)
    const a1 = kid(rows, t, 'a1').id
    const put = settleRepeats(setSlot(rows, ctx, [a1], '2026-12-02T02'), ctx, [a1])
    const out = deliverRepeats(done(put, ctx, id, new Date(2026, 11, 2, 12).toISOString()), ctx, '2026-12-08', 6)
    expect(kid(out, derivedId(t, '2026-12-08'), 'a1').slot).toBe('2026-12-09T02')
  })

  it('an instance used again takes its lines\' hours to the new day', () => {
    const { ctx, rows: base } = table('A\n  a1')
    const a = idOf(base, 'A')
    const a1 = idOf(base, 'a1')
    const res = makeRepeat({ ...base, [a]: { ...base[a]!, slot: '2026-12-01T08' }, [a1]: { ...base[a1]!, slot: '2026-12-01T09' } }, ctx, a, weekly, TODAY, 0)
    const rows = settleRepeats(res.rows, ctx)
    const out = deliverRepeats(rows, ctx, '2026-12-08', 0)
    expect([out[a]!.slot, out[a1]!.slot]).toEqual(['2026-12-08T08', '2026-12-08T09'])
  })
})

describe('the days a schedule falls on', () => {
  // 2026-12-01 is a Tuesday.
  it('weekdays: every week on Mon and Thu, the first one after today', () => {
    const { rows, ctx, id, t } = made('A', { ...weekly, on: [4, 1] })
    expect(rule(rows, t)).toMatchObject({ on: [1, 4], from: TODAY, next: '2026-12-03' })
    expect(repeatNote(rows, t, TODAY, 0)).toBe('Every week on Mon, Thu, next Thu, Dec 3')
    let out = deliverRepeats(done(rows, ctx, id, '2026-12-01T03:00:00.000Z'), ctx, '2026-12-03', 0)
    expect(rule(out, t).next).toBe('2026-12-07')
    out = deliverRepeats(out, ctx, '2026-12-07', 0)
    expect(rule(out, t).next).toBe('2026-12-10')
  })

  it('weekdays: every 2 weeks counts weeks from the one it started in, Monday first', () => {
    const r = { from: TODAY, n: 2, unit: 'w' as const, on: [0, 1] } // Sun, Mon
    // The Monday of the start's week is before the start; its Sunday is the 6th.
    expect(onOrAfter(r, TODAY)).toBe('2026-12-06')
    expect(nextAfter(r, '2026-12-06')).toBe('2026-12-14')
    expect(nextAfter(r, '2026-12-14')).toBe('2026-12-20')
    expect(onOrAfter(r, '2027-06-01')).toBe('2027-06-06')
  })

  it('days of the month: the 1st and the 31st, a short month taking its last day', () => {
    const r = { from: '2027-01-15', n: 1, unit: 'm' as const, on: [1, 31] }
    expect(onOrAfter(r, '2027-01-15')).toBe('2027-01-31')
    expect(nextAfter(r, '2027-01-31')).toBe('2027-02-01')
    expect(nextAfter(r, '2027-02-01')).toBe('2027-02-28')
    expect(nextAfter(r, '2027-02-28')).toBe('2027-03-01')
    const two = { from: '2027-01-15', n: 2, unit: 'm' as const, on: [10] }
    expect(onOrAfter(two, '2027-01-15')).toBe('2027-03-10')
    expect(nextAfter(two, '2027-03-10')).toBe('2027-05-10')
  })

  it('are said in words, and only a schedule in weeks or months keeps any', () => {
    expect(repeatLabel({ mode: 'every', n: 2, unit: 'w', on: [0, 3] })).toBe('Every 2 weeks on Wed, Sun')
    expect(repeatLabel({ mode: 'every', n: 1, unit: 'm', on: [1, 2, 3, 11, 22, 31] })).toBe('Every month on the 1st, 2nd, 3rd, 11th, 22nd, 31st')
    const { rows, ctx, t } = made('A', { ...weekly, on: [1, 9, 1.5] })
    expect(rule(rows, t).on).toEqual([1])
    expect(rule(setRepeat(rows, ctx, t, { mode: 'every', n: 1, unit: 'd', keep: 'reuse', on: [1] }, TODAY), t).on).toEqual([])
    expect(rule(setRepeat(rows, ctx, t, { mode: 'after', n: 1, unit: 'w', keep: 'reuse', on: [1] }, TODAY), t).on).toEqual([])
    // A rule written before there were days reads as none.
    expect(parseRepeat('{"mode":"every","n":1,"unit":"w","keep":"reuse","from":"2026-12-01","next":"2026-12-08","slot":null,"at":"2026-12-01"}')!.on).toEqual([])
  })

  it('the last day of the month, whatever the month, beside dates that take a short month\'s last', () => {
    const r = { from: '2027-01-15', n: 1, unit: 'm' as const, on: [-1] }
    expect(onOrAfter(r, '2027-01-15')).toBe('2027-01-31')
    expect(nextAfter(r, '2027-01-31')).toBe('2027-02-28')
    expect(nextAfter(r, '2027-02-28')).toBe('2027-03-31')
    expect(nextAfter(r, '2027-03-31')).toBe('2027-04-30')
    // The 30th and the last day are one day in April, two in March.
    const both = { from: '2027-03-01', n: 1, unit: 'm' as const, on: [30, -1] }
    expect(nextAfter(both, '2027-03-30')).toBe('2027-03-31')
    expect(nextAfter(both, '2027-03-31')).toBe('2027-04-30')
    expect(nextAfter(both, '2027-04-30')).toBe('2027-05-30')
  })

  it('weekdays of a month\'s weeks: the third Tuesday, the last Friday', () => {
    // December 2026 starts on a Tuesday: its Tuesdays are the 1st, 8th, 15th, 22nd, 29th.
    const third = { from: TODAY, n: 1, unit: 'm' as const, weeks: [3], days: [2] }
    expect(onOrAfter(third, TODAY)).toBe('2026-12-15')
    expect(nextAfter(third, '2026-12-15')).toBe('2027-01-19')
    expect(nextAfter(third, '2027-01-19')).toBe('2027-02-16')
    const last = { from: TODAY, n: 1, unit: 'm' as const, weeks: [-1], days: [5] }
    expect(onOrAfter(last, TODAY)).toBe('2026-12-25')
    expect(nextAfter(last, '2026-12-25')).toBe('2027-01-29')
    expect(nextAfter(last, '2027-01-29')).toBe('2027-02-26')
    // The first and the last Tuesday, every other month; a month with five has two of them.
    const two = { from: TODAY, n: 2, unit: 'm' as const, weeks: [1, -1], days: [2] }
    expect(onOrAfter(two, TODAY)).toBe('2026-12-01')
    expect(nextAfter(two, '2026-12-01')).toBe('2026-12-29')
    expect(nextAfter(two, '2026-12-29')).toBe('2027-02-02')
    expect(nextAfter(two, '2027-02-02')).toBe('2027-02-23')
  })

  it('a month\'s weeks are kept, said and written only with their weekdays', () => {
    const monthly = { mode: 'every' as const, n: 1, unit: 'm' as const, keep: 'reuse' as const }
    const { rows, ctx, t } = made('A', { ...monthly, weeks: [-1, 3, 3, 7], days: [5, 2] })
    expect(rule(rows, t)).toMatchObject({ on: [], weeks: [3, -1], days: [2, 5], next: '2026-12-15' })
    expect(repeatNote(rows, t, TODAY, 0)).toBe('Every month on the third, last Tue, Fri, next Tue, Dec 15')
    expect(rows[t]!.repeat).toContain('"weeks":[3,-1],"days":[2,5]')
    expect(repeatLabel({ ...monthly, on: [1, -1] })).toBe('Every month on the 1st, last day')
    expect(repeatLabel({ ...monthly, on: [15], weeks: [1], days: [1] })).toBe('Every month on the 15th and the first Mon')
    // One list without the other is nothing, and so is either outside a schedule in months.
    expect(rule(setRepeat(rows, ctx, t, { ...monthly, weeks: [3] }, TODAY), t)).toMatchObject({ weeks: [], days: [] })
    expect(rule(setRepeat(rows, ctx, t, { ...weekly, weeks: [3], days: [2] }, TODAY), t)).toMatchObject({ weeks: [], days: [] })
    // A rule from before has neither, and is written as it was.
    const old = '{"mode":"every","n":1,"unit":"m","keep":"reuse","on":[1],"from":"2026-12-01","next":"2027-01-01","slot":null,"at":"2026-12-01"}'
    expect(parseRepeat(old)).toMatchObject({ weeks: [], days: [] })
    expect(formatRepeat(parseRepeat(old)!)).toBe(old)
  })

  it('changing the days moves the next one', () => {
    const { rows, ctx, t } = made('A', weekly)
    expect(rule(rows, t).next).toBe('2026-12-08')
    expect(rule(setRepeat(rows, ctx, t, { ...weekly, on: [5] }, TODAY), t).next).toBe('2026-12-04')
  })
})

describe('hours set on an instance', () => {
  const kid = (rows: Rows, parent: string, text: string) => Object.values(rows).find((r) => r.parentId === parent && r.text === text)!

  // Kevin, 2026-12-03: the template keeps the hours it was given, whatever an instance's
  // hours become.
  it('are that one\'s alone: the template and the next copy keep the original hours', () => {
    const { rows: base, ctx, id, t } = made('A\n  a1\n  a2', weekly, { slot: `${TODAY}T09` })
    let rows = settleRepeats(setSlot(base, ctx, [kid(base, t, 'a1').id], '2026-12-01T10'), ctx)
    rows = setSlot(rows, ctx, [id], '2026-12-01T15+2')
    rows = setSlot(rows, ctx, [kid(rows, id, 'a1').id], '2026-12-01T16')
    rows = setSlot(rows, ctx, [kid(rows, id, 'a2').id], '2026-12-01T17')
    expect(rule(rows, t).slot).toBe(`${TODAY}T09`)
    expect([kid(rows, t, 'a1').slot, kid(rows, t, 'a2').slot]).toEqual(['9999-01-01T10', null])
    const out = deliverRepeats(done(rows, ctx, id, '2026-12-02T03:00:00.000Z'), ctx, '2026-12-08', 0)
    const copy = derivedId(t, '2026-12-08')
    expect(out[copy]!.slot).toBe('2026-12-08T09')
    expect([kid(out, copy, 'a1').slot, kid(out, copy, 'a2').slot]).toEqual(['2026-12-08T10', null])
    expect(rule(out, t).slot).toBe(`${TODAY}T09`)
  })
})

describe('the Recurring section', () => {
  const tops = (rows: Rows, key: string) => Object.values(scopeSlot(rows, key).rows).filter((r) => r.parentId === null).sort((a, b) => (a.rank < b.rank ? -1 : 1))

  it('is Today\'s and the Schedule part\'s, under every other line, and not the Inbox\'s', () => {
    const { rows, id, t } = made('A\nB', weekly, { slot: `${TODAY}T09` })
    const b = idOf(rows, 'B')
    const later = { ...rows, [b]: { ...rows[b]!, slot: '2026-12-03' } }
    const whole = dayKey(TODAY, 0)
    expect(tops(later, whole).map((r) => r.id)).toEqual([id, b, t])
    expect(tops(later, dayKey(TODAY, 0, 'scheduled')).map((r) => r.id)).toEqual([id, t])
    expect(tops(later, dayKey(TODAY, 0, 'own'))).toEqual([])
    // Any day lists it, and the count of what is scheduled leaves it out.
    expect(tops(later, dayKey('2027-01-01', 0)).map((r) => r.id)).toContain(t)
    expect(scheduledCount(later, whole)).toBe(1)
    // The Inbox's view (its own lines, then the ones that are out) drops it.
    expect(Object.keys(hideScheduled(scopePad(later, null, true), whole))).not.toContain(t)
  })

  it('a line typed under a template there is the day\'s, at the root', () => {
    const { rows, ctx, t } = made('A', weekly)
    const key = dayKey(TODAY, 0)
    const view = scopeSlot(rows, key)
    const res = insertAt(view.rows, ctx, { parentId: null, afterId: t }, 'new')
    const [back] = unscopeSlot(rows, key, view, [res.rows[res.newId]!])
    expect(back).toMatchObject({ parentId: null, slot: TODAY })
  })
})

describe('comingRepeats', () => {
  it('gives the hours a schedule will fill on a later day it falls on', () => {
    const { rows, t } = made('A\n  a1', weekly, { slot: slotKey(TODAY, 9, 2) })
    const a1 = Object.values(rows).find((r) => r.parentId === t)!.id
    const table = { ...rows, [a1]: { ...rows[a1]!, slot: '9999-01-01T14' } }
    const next = comingRepeats(table, '2026-12-08', 0)
    expect([...next.keys()].sort()).toEqual(['2026-12-08T09', '2026-12-08T10', '2026-12-08T14'])
    expect(next.get('2026-12-08T09')!.id).toBe(t)
    expect(next.get('2026-12-08T14')!.id).toBe(a1)
    expect(comingRepeats(table, '2026-12-15', 0).size).toBe(3)
    // Not on a day it does not fall on, nor on one whose instance is made already.
    expect(comingRepeats(table, '2026-12-09', 0).size).toBe(0)
    expect(comingRepeats(table, TODAY, 0).size).toBe(0)
  })

  it('leaves out a rule that waits for the last one to be done', () => {
    const { rows } = made('A', { mode: 'after', n: 1, unit: 'w', keep: 'reuse' }, { slot: `${TODAY}T09` })
    expect(comingRepeats(rows, '2026-12-08', 0).size).toBe(0)
  })
})
