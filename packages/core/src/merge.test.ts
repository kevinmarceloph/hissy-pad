import { describe, expect, it } from 'vitest'
import { planMerge, lostFromInbox, type OldCategory } from './merge'
import { createPad, listPads } from './pads'
import { insertAt, setCategory, setSlot } from './ops'
import { buildIndex, childrenOf } from './tree'
import { lookKey } from './padlook'
import { changedRows } from './sync/store'
import { testCtx } from './testing'
import type { Rows } from './types'

const TODAY = '2026-12-09'
const MOMENT = '2026-12-09T04:00:00.000Z'
const cat = (id: string, label: string, icon: string, position: number): OldCategory => ({ id, label, icon, color: 'cobalt', position })
const CATS = [cat('c-cook', 'Cook', '🍳', 0), cat('c-work', 'Work', '💻', 1), cat('c-watch', 'Watch', '📺', 2), cat('c-sleep', 'Sleep', '😴', 3)]

function scene() {
  const ctx = testCtx()
  let all: Rows = {}
  const ids: Record<string, string> = {}
  const add = (text: string, parentId: string | null, category: string | null = null) => {
    const last = childrenOf(buildIndex(all), parentId).at(-1)
    const res = insertAt(all, ctx, { parentId, afterId: last?.id ?? null }, text)
    all = category ? setCategory(res.rows, ctx, [res.newId], category) : res.rows
    ids[text] = res.newId
    return res.newId
  }
  // The Inbox: two plain Cook lines, one with an hour, one of Work with a line under it, one of no category.
  add('adobo', null, 'c-cook')
  add('plain', null)
  add('sinigang', null, 'c-cook')
  add('dinner at 7', null, 'c-cook')
  all = setSlot(all, ctx, [ids['dinner at 7']!], '2026-12-09T19')
  add('ship it', null, 'c-work')
  add('nested cook', ids['ship it']!, 'c-cook')
  add('nap', null, 'c-sleep')
  // A pad that carries Work already, with a Cook line astray in it; and a pad to keep whole.
  const work = createPad(all, ctx, 'Office')
  all = setCategory(work.rows, ctx, [work.padId], 'c-work')
  ids.Office = work.padId
  add('standup', work.padId, 'c-work')
  add('buy rice', work.padId, 'c-cook')
  const q = createPad(all, ctx, 'Q')
  all = q.rows
  ids.Q = q.padId
  add('a book', q.padId, 'c-cook')
  return { all, ids, ctx }
}
const under = (rows: Rows, parentId: string | null) => childrenOf(buildIndex(rows), parentId).filter((r) => !r.pad).map((r) => r.text)

describe('the move from categories to pads', () => {
  it('by the general rule: a pad per category in use, Inbox lines to their pad with a reminder for now, astray lines home', () => {
    const { all, ids, ctx } = scene()
    const { rows, report } = planMerge(all, CATS, {}, ctx, TODAY, MOMENT)
    const pad = (name: string) => listPads(rows).find((p) => p.text === name)!
    // Office carried Work: it takes the look. Cook and Sleep are new pads, after the others. Watch is unused: nothing.
    expect(listPads(rows).map((p) => `${p.text} ${p.icon ?? ''}`)).toEqual(['Office 💻', 'Q ', 'Cook 🍳', 'Sleep 😴'])
    expect(report.padsMade).toEqual(['Cook', 'Sleep'])
    // The Inbox keeps its line of no category; the rest went to their pads, in the order they had.
    expect(under(rows, null)).toEqual(['plain'])
    expect(under(rows, pad('Cook').id)).toEqual(['adobo', 'sinigang', 'dinner at 7', 'buy rice', 'a book'])
    expect(under(rows, ids.Office!)).toEqual(['ship it', 'standup'])
    // Plain Inbox lines are in Later's Now; a scheduled one keeps its hour and gets no reminder; an astray one none.
    expect(rows[ids.adobo!]).toMatchObject({ due: TODAY })
    expect(rows[ids['dinner at 7']!]).toMatchObject({ due: null, slot: '2026-12-09T19' })
    expect(rows[ids['buy rice']!]!.due).toBeNull()
    // A line under another line stays, and now says its parent's pad.
    expect(rows[ids['nested cook']!]!.parentId).toBe(ids['ship it'])
    expect(lookKey(rows, ids['nested cook']!)).toBe(ids.Office)
    expect(report.inbox).toMatchObject({ plain: 4, scheduled: 1 })
    expect(report.moves.filter((m) => m.kind === 'misplaced').map((m) => m.text)).toEqual(['buy rice', 'a book'])
    expect(report.stayed.nested).toBe(1)
    // One stamp on everything that changed, and nothing lost from the Inbox.
    expect(new Set(changedRows(all, rows).map((r) => r.updatedAt))).toEqual(new Set([MOMENT]))
    expect(report.changed).toBe(changedRows(all, rows).length)
    expect(lostFromInbox(all, rows)).toEqual([])
    // Run again on its own result: nothing left to do.
    expect(planMerge(rows, CATS, {}, ctx, TODAY, MOMENT).report.changed).toBe(0)
  })

  it('with an account\'s exceptions: renames, sub-pads, a kept pad, a hidden pad, a line by name', () => {
    const { all, ids, ctx } = scene()
    const { rows, report } = planMerge(all, CATS, {
      pads: { Q: { rename: 'Queue', keep: true, look: 'Cook' } },
      categories: {
        Watch: { pad: 'Queue', sub: 'Watch' },
        Sleep: { hidden: true },
        Cook: { pad: 'Office', sub: 'Kitchen', icon: '🥘' },
      },
      lines: [{ text: 'plain', to: { pad: 'Queue', sub: 'Watch' } }, { text: 'sinigang', stay: true }, { text: 'not there', stay: true }],
    }, ctx, TODAY, MOMENT)
    const queue = listPads(rows).find((p) => p.text === 'Queue')!
    expect(queue.id).toBe(ids.Q)
    expect(queue.icon).toBe('🍳')
    const subs = (padId: string) => childrenOf(buildIndex(rows), padId).filter((r) => r.header).map((r) => `${r.text} ${r.icon ?? ''}`)
    expect(subs(queue.id)).toEqual(['Watch 📺'])
    expect(subs(ids.Office!)).toEqual(['Kitchen 🥘'])
    expect(listPads(rows).find((p) => p.text === 'Sleep')).toMatchObject({ hidden: true, icon: '😴' })
    const kitchen = childrenOf(buildIndex(rows), ids.Office!).find((r) => r.header)!
    // Cook's lines go to the sub-pad; the one named to stay stays, the one in the kept pad too.
    expect(under(rows, kitchen.id)).toEqual(['adobo', 'dinner at 7', 'buy rice'])
    expect(under(rows, null)).toEqual(['sinigang'])
    expect(rows[ids['a book']!]!.parentId).toBe(ids.Q)
    const watch = childrenOf(buildIndex(rows), queue.id).find((r) => r.header)!
    expect(rows[ids.plain!]).toMatchObject({ parentId: watch.id, due: null })
    expect(report.warnings).toEqual(['The mapping names a line "not there" that is not there.'])
    expect(report.renamed).toEqual(['Q → Queue'])
    expect(report.categories.map((c) => `${c.label} ${c.lines} ${c.to}`)).toEqual(['Cook 6 Office → Kitchen', 'Work 2 Office', 'Watch 0 Queue → Watch', 'Sleep 1 Sleep'])
    // "plain" left the Inbox with no reminder, by name: the check says so.
    expect(lostFromInbox(all, rows).map((r) => r.text)).toEqual(['plain'])
  })

  it('a line named loosely becomes a sub-pad or a pad: a dash in front, or a longer name after a dash', () => {
    const { all, ids, ctx } = scene()
    let rows = insertAt(all, ctx, { parentId: ids.Office!, afterId: null }, '— Meals').rows
    rows = insertAt(rows, ctx, { parentId: ids.Q!, afterId: null }, 'WC — House & Errands').rows
    const out = planMerge(rows, CATS, {
      categories: { Cook: { pad: 'Office', sub: 'Kitchen', from: 'Meals' } },
      promote: [{ pad: 'Q', line: 'WC', name: 'WC Housework' }],
    }, ctx, TODAY, MOMENT)
    const kitchen = childrenOf(buildIndex(out.rows), ids.Office!).find((r) => r.header)!
    expect(kitchen).toMatchObject({ text: 'Kitchen', icon: '🍳' })
    expect(out.report.subsMade).toEqual([])
    expect(under(out.rows, kitchen.id)).toEqual(['adobo', 'sinigang', 'dinner at 7', 'buy rice', 'a book'])
    expect(listPads(out.rows).map((p) => p.text)).toContain('WC Housework')
    expect(out.report.warnings).toEqual([])
  })
})
