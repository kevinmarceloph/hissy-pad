import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  buildIndex, childrenOf, retireDividers, compareSiblings, dayKey, fromWire, isBlank, listPads, padCounts, padLines, parseDayKey, dayPlace, scopePad, scopeSlot,
  shelveTimed, slotHolds, slotLabel, slotOpenTops, type NodeRow, type Rows, type WireNode,
} from '@hissypad/core'

// The Apple Watch repeats core's rules in Swift (apps/mobile/targets/watch/Rows.swift): which
// lines Today, the hour it is now and a pad list, in what order, and how a slot is said.
// This holds the two together. `cases.json` (apps/mobile/watch-tests) is a table of rows as
// the server sends them, a moment, and what core answers for it; the Swift test beside it
// feeds the same rows to the watch's code and expects the same answers. This test makes the
// file's contents again from core and fails when they differ, so a change to a rule here
// shows up as a failing Swift test until Rows.swift follows.
// To write the file after a change: WATCH_CASES=write pnpm --filter @hissypad/web test watch
const FILE = join(process.cwd(), '../mobile/watch-tests/Tests/WatchRowsTests/cases.json')

const NOW = { day: '2026-12-24', start: 6, hour: '2026-12-24T14' }
const STAMP = '2026-12-24T01:00:00.000Z'

let n = 0
function row(id: string, parent: string | null, text: string, more: Partial<WireNode> = {}): WireNode {
  n++
  return {
    id, parent_id: parent, rank: `a${String(n).padStart(2, '0')}`, text, done: false, collapsed: false, numbered: false,
    updated_at: STAMP, deleted_at: null, synced_at: STAMP, ...more,
  }
}

const WIRE: WireNode[] = [
  // The Inbox.
  row('i01', null, 'Buy milk'),
  row('i02', null, 'Given to today', { slot: '2026-12-24' }),
  row('i03', null, 'In the hour it is now', { slot: '2026-12-24T14' }),
  row('i03a', 'i03', 'Under it, in the same hour', { slot: '2026-12-24T14' }),
  row('i03b', 'i03', 'Under it, with no time'),
  row('i04', null, 'A run this morning, placed first', { slot: '2026-12-24T09+2', slot_rank: 'a5' }),
  row('i05', null, 'At 2am: still today, with days that start at 6', { slot: '2026-12-25T02' }),
  row('i06', null, 'Tonight', { slot: '2026-12-24N' }),
  row('i07', null, 'From yesterday', { slot: '2026-12-23' }),
  row('i08', null, 'Three days late', { slot: '2026-12-21T10' }),
  row('i09', null, 'For tomorrow', { slot: '2026-12-25' }),
  row('i10', null, 'A reminder for tomorrow', { later_until: '2026-12-25' }),
  row('i11', null, 'A reminder that has come', { later_until: '2026-12-24' }),
  row('i12', null, 'A recurring item', { later_until: '9999-12-31' }),
  row('i13', null, 'Errands', { divider: true }),
  row('i14', null, 'Work', { header: true }),
  row('i14a', 'i14', 'Under the header'),
  row('i14b', 'i14', 'Under the header, done', { done: true, done_at: STAMP }),
  row('i15', null, 'Done today', { slot: '2026-12-24', done: true, done_at: STAMP }),
  row('i16', null, '   '),
  row('i17', null, 'A checkbox', { checkbox: true }),
  row('i18', null, 'Doing, in two hours that are apart, placed', { doing: true, slot: '2026-12-24T14,2026-12-24T16', slot_rank: 'a2' }),
  row('i19', null, 'Tomorrow night', { slot: '2026-12-25N' }),
  row('i20', null, 'Archived, in this hour', { slot: '2026-12-24T14', deleted_at: STAMP }),
  row('i21', null, 'Last night', { slot: '2026-12-23N' }),
  row('i22', null, '', { slot: '2026-12-24' }),
  row('i23', null, 'A blank line with a line under it would be kept'),
  row('i24', null, 'Next week, two days', { slot: '2026-12-30T09,2026-12-31T22+3' }),
  // A pad with an icon.
  row('p1', null, 'Home', { pad: true, icon: '🏠' }),
  row('h1', 'p1', 'Water the plants'),
  row('h2', 'p1', 'In this hour, placed first', { slot: '2026-12-24T14', slot_rank: 'a1' }),
  row('h2a', 'h2', 'Under it'),
  row('h3', 'p1', 'Given to today, in a pad', { slot: '2026-12-24' }),
  row('h4', 'p1', 'A sub-pad', { header: true }),
  row('h4a', 'h4', 'In the sub-pad, this hour', { slot: '2026-12-24T14' }),
  // A hidden pad: left out of the list, its lines still in Today.
  row('p2', null, 'Secret', { pad: true, hidden: true }),
  row('s1', 'p2', 'In a hidden pad, today', { slot: '2026-12-24' }),
  // The old Today and Later pad rows: out of sight.
  row('p3', null, 'Today', { pad: true }),
  row('p4', null, 'Later', { pad: true }),
  // A pad with nothing left to do.
  row('p5', null, '', { pad: true }),
  row('e1', 'p5', 'Done', { done: true, done_at: STAMP }),
]

const SLOTS = ['2026-12-24', '2026-12-23', '2026-12-25', '2026-12-28', '2026-12-24N', '2026-12-23N', '2026-12-25N', '2026-12-28N', '2026-12-24T14', '2026-12-24T09+2', '2026-12-25T02', '2026-12-24T00', '2026-12-24T23+3', '2026-12-24T14,2026-12-24T16', '2026-12-30T09,2026-12-31T22+3', '2026-12-21T10', '9999-01-01T09+2']

function answers() {
  const all: Record<string, NodeRow> = {}
  for (const w of WIRE) all[w.id] = fromWire(w).row
  // A row that still says it is a divider is a plain line there, as the store settles it.
  const rows: Rows = retireDividers(all, { now: () => all.i13!.updatedAt, newId: () => 'x' } as never)
  const index = buildIndex(rows)
  const whole = dayKey(NOW.day, NOW.start)
  const day = parseDayKey(whole)!
  const kept = (r: NodeRow) => !r.done && (!isBlank(r) || childrenOf(index, r.id).length > 0)

  // Today, as the Today screen lists it: the open lines at the top of the day's view, in its order.
  // (An archived line stays in the day's view in the apps; the watch lists live lines only.)
  const { rows: view, archived } = scopeSlot(rows, dayKey(NOW.day, NOW.start, 'today'))
  const today = Object.values(view).filter((r) => r.parentId === null).sort(compareSiblings).filter((r) => !r.done && !isBlank(r) && !archived.has(r.id))
    .map((r) => {
      const p = dayPlace(rows[r.id], day)!
      return { id: r.id, part: p.late > 0 ? 'stale' : p.part === 'own' ? '' : p.part }
    })

  const pad = (id: string | null) => {
    const { rows: shown, shelved } = shelveTimed(scopePad(rows, id, 'shown'), whole, NOW.day)
    const tops = Object.values(shown).filter((r) => r.parentId === null).sort(compareSiblings).filter((r) => kept(rows[r.id]!))
    const count = id === null ? padLines(index, null, true, NOW.day).filter((r) => !slotHolds(r, whole)).length : padCounts(rows, NOW.day).get(id) ?? 0
    return {
      own: tops.filter((r) => !shelved.has(r.id)).map((r) => r.id),
      timed: tops.filter((r) => shelved.get(r.id) === 'timed').map((r) => r.id),
      count,
    }
  }

  return {
    today,
    hour: slotOpenTops(rows, NOW.hour).map((r) => r.id),
    pads: listPads(rows).filter((p) => !p.hidden).map((p) => p.id),
    inbox: pad(null),
    p1: pad('p1'),
    p5: pad('p5'),
    labels: Object.fromEntries(SLOTS.map((s) => [s, slotLabel(s, NOW.day, NOW.start)])),
  }
}

describe('the watch: the same answers as core', () => {
  it('cases.json is what core says', () => {
    const made = JSON.stringify({ now: NOW, rows: WIRE, expect: answers() }, null, 1) + '\n'
    if (process.env.WATCH_CASES === 'write') writeFileSync(FILE, made)
    expect(readFileSync(FILE, 'utf8')).toBe(made)
  })
})
