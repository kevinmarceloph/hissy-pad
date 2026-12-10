// The day's view in sections that fold (schedule.ts): where the headings go, which rows a
// folded section hides, and the setting as it is kept.
import { describe, expect, it } from 'vitest'
import { DAY_SECTIONS, FOLDED_DEFAULT, SECTION_TITLE, daySections, shelveTimed, shelfSections, formatFolded, hoursPlanned, parseFolded, type DaySection } from './schedule'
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

  it('are headed in order under the day\'s own lines, each with how many lines it holds', () => {
    expect(drawn(rows, [])).toBe('own [Hourly Items 2] first second [Tonight 1] night [Leftovers 1] late kid [Future Dates 1] soon [Recurring 1] every')
  })

  it('a folded section keeps its heading and loses its rows, the ones under its lines too', () => {
    expect(drawn(rows, ['stale'])).toBe('own [Hourly Items 2] first second [Tonight 1] night [Leftovers 1]- [Future Dates 1] soon [Recurring 1] every')
    expect(drawn(rows, ['tonight', 'upcoming'])).toBe('own [Hourly Items 2] first second [Tonight 1]- [Leftovers 1] late kid [Future Dates 1]- [Recurring 1] every')
  })

  it('the headings of folded sections with nothing shown after them go after the last row', () => {
    expect(drawn(rows, ['upcoming', 'recurring'])).toBe('own [Hourly Items 2] first second [Tonight 1] night [Leftovers 1] late kid [Future Dates 1]- [Recurring 1]-')
    expect(drawn(rows, DAY_SECTIONS)).toBe('own [Hourly Items 2]- [Tonight 1]- [Leftovers 1]- [Future Dates 1]- [Recurring 1]-')
  })

  it('a section with no lines has no heading, and the day\'s own lines never fold', () => {
    expect(drawn(table('own other'), DAY_SECTIONS)).toBe('own other')
    expect(drawn(table('own first@09'), DAY_SECTIONS)).toBe('own [Hourly Items 1]-')
  })

  it('a view that is not a day\'s has no headings and hides nothing', () => {
    const flat = flatten(buildIndex(rows), true)
    const res = daySections(flat, rows, null, DAY_SECTIONS)
    expect(res.shown).toEqual(flat)
    expect(res.heads.size).toBe(0)
  })
})

describe('the folded sections as a setting', () => {
  it('starts with Recurring and the Inbox\'s two folded, and is kept as names with commas between them', () => {
    expect(FOLDED_DEFAULT).toEqual(['recurring', 'timed', 'away'])
    expect(parseFolded(null)).toEqual(['recurring', 'timed', 'away'])
    // A setting kept before the Inbox had sections knows nothing of them: they are folded for it.
    expect(parseFolded('')).toEqual(['timed', 'away'])
    expect(parseFolded('recurring,stale')).toEqual(['stale', 'recurring', 'timed', 'away'])
    // One kept since says so, and is read as it stands.
    expect(parseFolded('inbox')).toEqual([])
    expect(parseFolded('recurring,stale,inbox')).toEqual(['stale', 'recurring'])
    expect(parseFolded('stale, nonsense, inbox')).toEqual(['stale'])
    expect(parseFolded('away,inbox')).toEqual(['away'])
    // The lines with an hour are a section again (2026-12-10): a kept fold of it holds.
    expect(parseFolded('scheduled,tonight,inbox')).toEqual(['scheduled', 'tonight'])
    expect(formatFolded(['recurring', 'stale'])).toBe('stale,recurring,inbox')
    expect(formatFolded([])).toBe('inbox')
    expect(parseFolded(formatFolded(['upcoming']))).toEqual(['upcoming'])
    expect(parseFolded(formatFolded([]))).toEqual([])
  })

  it('the titles are the ones on screen', () => {
    expect(SECTION_TITLE).toEqual({ scheduled: 'Hourly Items', tonight: 'Tonight', stale: 'Leftovers', upcoming: 'Future Dates', recurring: 'Recurring', timed: 'Scheduled', away: 'Later' })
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

// The Inbox draws its lines with a time in a section at its bottom (shelveTimed).
describe('the Inbox\'s bottom section', () => {
  const names = (rows: Rows) => flatten(buildIndex(rows), true).map((f) => rows[f.id]!.text).join(' ')

  it('puts the lines with a day, an hour, a night or a reminder ahead under the others, in the Inbox\'s order, and leaves their rows alone', () => {
    let rows = table('free a plain away b@09 -kid c< d> e~')
    const id = (text: string) => Object.values(rows).find((r) => r.text === text)!.id
    rows = { ...rows, [id('free')]: { ...rows[id('free')]!, slot: null }, [id('plain')]: { ...rows[id('plain')]!, slot: null }, [id('away')]: { ...rows[id('away')]!, slot: null, due: '2026-12-25' } }
    const out = shelveTimed(rows, KEY, DAY)
    // Scheduled first, then Later.
    expect(names(out.rows)).toBe('free plain a b kid c d e away')
    expect([...out.shelved].map(([i, sec]) => `${rows[i]!.text}:${sec}`).sort().join(' ')).toBe('a:timed away:away b:timed c:timed d:timed e:timed')
    // Only the view's rank differs, and only for the shelved lines.
    for (const i in rows) expect({ ...out.rows[i]!, rank: rows[i]!.rank }).toEqual(rows[i])
    expect(out.rows[id('plain')]).toBe(rows[id('plain')])
    // The same table gives the same row objects again.
    expect(shelveTimed(rows, KEY, DAY).rows[id('a')]).toBe(out.rows[id('a')])
    // A reminder whose day has come is no longer away: it is with the others (the rest are late by then).
    expect(names(shelveTimed(rows, dayKey('2026-12-25', 0), '2026-12-25').rows)).toBe('free plain away a b kid c d e')
  })

  it('keeps a line under the hand in place, and has nothing to do in an Inbox with no such line', () => {
    const rows = table('a b')
    const id = (text: string) => Object.values(rows).find((r) => r.text === text)!.id
    const out = shelveTimed(rows, KEY, DAY, new Set([id('a')]))
    expect(names(out.rows)).toBe('a b')
    expect([...out.shelved.keys()]).toEqual([id('b')])
    const none = { ...rows, [id('a')]: { ...rows[id('a')]!, slot: null }, [id('b')]: { ...rows[id('b')]!, slot: null } }
    expect(shelveTimed(none, KEY, DAY).rows).toBe(none)
  })

  it('has one heading, before its first line, and folds', () => {
    const rows = table('a b -kid')
    const id = (text: string) => Object.values(rows).find((r) => r.text === text)!.id
    const plain = { ...rows, [id('a')]: { ...rows[id('a')]!, slot: null } }
    const out = shelveTimed(plain, KEY, DAY)
    const flat = flatten(buildIndex(out.rows), true)
    const open = shelfSections(flat, out.shelved, [])
    expect(open.shown.map((f) => plain[f.id]!.text).join(' ')).toBe('a b kid')
    expect(open.heads.get(id('b'))).toEqual([{ section: 'timed', folded: false, count: 1 }])
    const shut = shelfSections(flat, out.shelved, ['timed'])
    expect(shut.shown.map((f) => plain[f.id]!.text).join(' ')).toBe('a')
    expect(shut.heads.get(null)).toEqual([{ section: 'timed', folded: true, count: 1 }])
    expect(shelfSections(flat, out.shelved, ['timed'], new Set([id('b')])).shown).toHaveLength(3)
  })
})
