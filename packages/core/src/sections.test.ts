// The day's view in sections that fold (schedule.ts): where the headings go, which rows a
// folded section hides, and the setting as it is kept.
import { describe, expect, it } from 'vitest'
import { DAY_SECTIONS, FOLDED_DEFAULT, SECTION_TITLE, daySections, formatFolded, hoursPlanned, parseFolded, type DaySection } from './schedule'
import { insertAt } from './ops'
import { buildIndex, flatten } from './tree'
import { dayKey, scopeSlot } from './slot'
import { FOREVER } from './boomerang'
import { pad, testCtx } from './testing'
import type { Rows } from './types'

const DAY = '2026-11-27'
const KEY = dayKey(DAY, 0)

// The Inbox: "text" given to the day, "text@HH" in that hour of it, "text<" given to the day
// before (late), "text>" to the day after, "text~" to the day's night, "text*" a recurring item's template; "kid" lines
// go under the line before them.
function table(lines: string): Rows {
  const ctx = testCtx()
  let rows = pad('', ctx)
  let after: string | null = null
  for (const line of lines.split(' ')) {
    const m = /^(-?)([a-z]+)(?:@(\d\d)|([<>*~]))?$/.exec(line)!
    const under = m[1] === '-'
    const res = insertAt(rows, ctx, under ? { parentId: after, afterId: null } : { parentId: null, afterId: after }, m[2]!)
    const slot = under ? null : m[3] ? `${DAY}T${m[3]}` : m[4] === '<' ? '2026-11-26' : m[4] === '>' ? '2026-11-28' : m[4] === '~' ? `${DAY}N` : m[4] === '*' ? null : DAY
    const template = m[4] === '*' ? { due: FOREVER, repeat: '{"mode":"every","n":1,"unit":"d"}' } : {}
    rows = { ...res.rows, [res.newId]: { ...res.rows[res.newId]!, slot, ...template } }
    if (!under) after = res.newId
  }
  return rows
}
// The view as it is drawn: the rows' words, with "[Title n]" where a heading goes ("[Title n]-"
// for a folded one).
function drawn(rows: Rows, folded: readonly DaySection[]): string {
  const shown = scopeSlot(rows, KEY).rows
  const flat = flatten(buildIndex(shown), true)
  const { shown: list, heads } = daySections(flat, shown, KEY, folded)
  const head = (id: string | null) => (heads.get(id) ?? []).map((h) => `[${SECTION_TITLE[h.section]} ${h.count}]${h.folded ? '-' : ''}`)
  return [...list.flatMap((f) => [...head(f.id), shown[f.id]!.text]), ...head(null)].join(' ')
}

describe('the sections of a day', () => {
  const rows = table('own late< -kid first@09 second@14 night~ soon> every*')

  it('are headed in order under the day\'s list (its own lines, then the ones with an hour), each with how many lines it holds', () => {
    expect(drawn(rows, [])).toBe('own first second [Tonight 1] night [Stale 1] late kid [Future Dates 1] soon [Recurring 1] every')
  })

  it('a folded section keeps its heading and loses its rows, the ones under its lines too', () => {
    expect(drawn(rows, ['stale'])).toBe('own first second [Tonight 1] night [Stale 1]- [Future Dates 1] soon [Recurring 1] every')
    expect(drawn(rows, ['tonight', 'upcoming'])).toBe('own first second [Tonight 1]- [Stale 1] late kid [Future Dates 1]- [Recurring 1] every')
  })

  it('the headings of folded sections with nothing shown after them go after the last row', () => {
    expect(drawn(rows, ['upcoming', 'recurring'])).toBe('own first second [Tonight 1] night [Stale 1] late kid [Future Dates 1]- [Recurring 1]-')
    expect(drawn(rows, DAY_SECTIONS)).toBe('own first second [Tonight 1]- [Stale 1]- [Future Dates 1]- [Recurring 1]-')
  })

  it('a section with no lines has no heading, and the day\'s list never folds', () => {
    expect(drawn(table('own other'), DAY_SECTIONS)).toBe('own other')
    expect(drawn(table('own first@09'), DAY_SECTIONS)).toBe('own first')
  })

  it('a view that is not a day\'s has no headings and hides nothing', () => {
    const flat = flatten(buildIndex(rows), true)
    const res = daySections(flat, rows, null, DAY_SECTIONS)
    expect(res.shown).toEqual(flat)
    expect(res.heads.size).toBe(0)
  })
})

describe('the folded sections as a setting', () => {
  it('starts with Recurring folded, and is kept as names with commas between them', () => {
    expect(FOLDED_DEFAULT).toEqual(['recurring'])
    expect(parseFolded(null)).toEqual(['recurring'])
    expect(parseFolded('')).toEqual([])
    expect(parseFolded('recurring,stale')).toEqual(['stale', 'recurring'])
    expect(parseFolded('stale, nonsense')).toEqual(['stale'])
    // The section the lines with an hour had until 2026-12-10 is no section any more.
    expect(parseFolded('scheduled,tonight')).toEqual(['tonight'])
    expect(formatFolded(['recurring', 'stale'])).toBe('stale,recurring')
    expect(formatFolded([])).toBe('')
    expect(parseFolded(formatFolded(['upcoming']))).toEqual(['upcoming'])
  })

  it('the titles are the ones on screen', () => {
    expect(SECTION_TITLE).toEqual({ tonight: 'Tonight', stale: 'Stale', upcoming: 'Future Dates', recurring: 'Recurring' })
  })
})

describe('the hours planned', () => {
  it('counts, of the hours from now on, the ones with a line to do', () => {
    const hours = ['2026-11-27T08', '2026-11-27T09', '2026-11-27T10', '2026-11-27T11']
    const open = new Set(['2026-11-27T08', '2026-11-27T10', '2026-11-28T09'])
    expect(hoursPlanned(hours, open, '2026-11-27T09')).toEqual({ planned: 1, left: 3 })
    expect(hoursPlanned(hours, open, '2026-11-27T06')).toEqual({ planned: 2, left: 4 })
    expect(hoursPlanned(hours, open, '2026-11-27T12')).toEqual({ planned: 0, left: 0 })
  })
})
