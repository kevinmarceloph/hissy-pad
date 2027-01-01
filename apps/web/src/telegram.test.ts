import { beforeAll, describe, expect, it } from 'vitest'
import { compareRank, isValidRank, parseRepeat, ranksBetween, slotHours, slotRuns } from '@hissypad/core'
import { AGENT } from '../../../supabase/functions/telegram/agent'
import { EVAL, grade } from '../../../supabase/functions/telegram/eval'
import { addDays, DEMO_MARKER, demoId, demoRows, type DemoRow } from '../../../supabase/functions/telegram/demo'
import { categoryOf, dayOf, getLine, listLines, listPads, onDay, placeOf, runTool, search, slotDays, slotWords, table, wordsOf, type Line, type Table } from '../../../supabase/functions/telegram/lines'
import { chunks, command, nowLine, readStart, readUpdate, TEXT, todayIn } from '../../../supabase/functions/telegram/shape'

// The Telegram bot (supabase/functions/telegram) runs on Deno and has no test runner of
// its own, so its pure half is tested from here, like capture's: the demo pad's rows
// against core's own ranks, slots and rules, and the tools on those rows.
const USER = '11111111-1111-1111-1111-111111111111'
const TODAY = '2026-12-08'
const NOW = new Date('2026-12-08T06:00:00Z') // 14:00 in Manila
const TZ = 'Asia/Manila'

let rows: DemoRow[]
let t: Table
const texts = (found: { lines: { text: string }[] }) => found.lines.map((l) => l.text)

beforeAll(async () => {
  rows = await demoRows(USER, TODAY, NOW, ranksBetween)
  t = table(rows)
})

describe('telegram: the demo pad', () => {
  it('is rows the apps can read', () => {
    expect(rows.length).toBeGreaterThan(40)
    expect(new Set(rows.map((r) => r.id)).size).toBe(rows.length)
    const ids = new Set(rows.map((r) => r.id))
    for (const r of rows) {
      expect(r.id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/)
      expect(isValidRank(r.rank)).toBe(true)
      expect(r.parent_id === null || ids.has(r.parent_id)).toBe(true)
      if (r.slot) expect(r.slot === r.slot.slice(0, 10) || slotRuns(r.slot).length > 0).toBe(true)
      if (r.cancelled) expect(r.done).toBe(true)
      expect(r.done_at !== null).toBe(r.done)
    }
  })

  it('writes the same ids every time, and other ones for another account', async () => {
    const again = await demoRows(USER, addDays(TODAY, 1), NOW, ranksBetween)
    expect(again.map((r) => r.id)).toEqual(rows.map((r) => r.id))
    expect(await demoId('22222222-2222-2222-2222-222222222222', DEMO_MARKER)).not.toBe(await demoId(USER, DEMO_MARKER))
  })

  it('moves with the day it is written for', async () => {
    const marker = await demoId(USER, DEMO_MARKER)
    expect(rows.find((r) => r.id === marker)!.slot).toBe(TODAY)
    const next = await demoRows(USER, '2026-12-31', NOW, ranksBetween)
    expect(next.find((r) => r.id === marker)!.slot).toBe('2026-12-31')
    expect(next.find((r) => r.text.startsWith('Renew passport'))!.slot).toBe('2027-01-01T10+2')
  })

  it('keeps siblings in the order they are written in', () => {
    const roots = rows.filter((r) => r.parent_id === null)
    expect([...roots].sort((a, b) => compareRank(a.rank, b.rank))).toEqual(roots)
  })

  it('has a recurring item the apps take as one', () => {
    const template = rows.find((r) => r.repeat_rule)!
    expect(template.out_until).toBe('9999-12-31')
    expect(template.parent_id).toBeNull()
    expect(parseRepeat(template.repeat_rule)).toMatchObject({ mode: 'every', unit: 'd', n: 1 })
    expect(rows.find((r) => r.origin)!.origin).toBe(template.id)
  })
})

describe('telegram: the tools', () => {
  it('finds a line by its words, whatever the case or order', () => {
    expect(texts(search(t, { query: 'DENTIST tooth' }))).toEqual(['Call the dentist about the chipped tooth'])
    expect(texts(search(t, { query: 'no such thing here' }))).toEqual([])
    expect(wordsOf("Paolo's pull-request")).toEqual(['paolo', 's', 'pull', 'request'])
  })

  it('finds a line by what it is under, when a word of the line is asked for too', () => {
    expect(texts(search(t, { query: 'baguio jacket' }))).toEqual(['Jacket'])
    // The pad's name alone is not a line's words.
    expect(texts(search(t, { query: 'baguio' }))).toEqual(['Reply to Mika about the Baguio dates'])
  })

  it('narrows by state, pad and category', () => {
    expect(texts(search(t, { pad: 'trip to baguio', state: 'done' })).sort()).toEqual(['Book the bus tickets (Friday night, 11pm trip)', 'Jacket'])
    expect(texts(search(t, { pad: 'Reading list', state: 'open' }))).toHaveLength(3)
    expect(search(t, { category: 'work', state: 'open' }).lines.length).toBeGreaterThan(3)
    expect(search(t, { category: 'work' }).lines.every((l) => l.pad === 'Work' && l.category === 'Work')).toBe(true)
    expect(search(t, { query: 'gym' }).lines[0]).toMatchObject({ state: 'cancelled' })
  })

  it('says a line\'s category from its pad: the nearest sub-pad with a look, else the pad', () => {
    const row = (id: string, parent_id: string | null, text: string, more: Partial<Line> = {}): Line => ({ id, parent_id, rank: id, text, done: false, deleted_at: null, ...more })
    const mine = table([
      row('p', null, 'IGS', { pad: true, icon: '🥪', color: 'brown' }),
      row('s', 'p', 'Weekly Prep — every Friday', { header: true, color: 'magenta' }),
      row('a', 's', 'Market list'),
      row('b', 'p', 'Rethink the intake'),
      row('h', 'p', 'A plain header', { header: true }),
      row('c', 'h', 'Under a header with no look'),
      row('q', null, 'Plain pad', { pad: true }),
      row('d', 'q', 'In a pad with no look'),
      row('e', null, 'In the Inbox'),
    ])
    const of = (id: string) => categoryOf(mine, mine.byId.get(id)!)
    expect([of('a'), of('b'), of('c'), of('d'), of('e')]).toEqual(['Weekly Prep', 'IGS', 'IGS', '', ''])
    // A line that is listed is a sub-pad whatever its depth and type; a header that says it is not is none.
    const said = table([
      row('p', null, 'IGS', { pad: true, icon: '🥪' }),
      row('h', 'p', 'Weekly Prep', { header: true, listed: false, icon: '🍱' }),
      row('a', 'h', 'Market list'),
      row('n', 'a', 'Deep one', { listed: true, color: 'moss' }),
      row('b', 'n', 'Under the deep one'),
    ])
    expect(['a', 'b', 'n'].map((id) => categoryOf(said, said.byId.get(id)!))).toEqual(['IGS', 'Deep one', 'Deep one'])
    expect(search(mine, { category: 'weekly prep' }).lines.map((l) => l.text).sort()).toEqual(['Market list', 'Weekly Prep — every Friday'])
    expect(search(mine, { query: 'rethink' }).lines[0]).toMatchObject({ pad: 'IGS', category: 'IGS' })
  })

  it('a sub item given a pad of its own is of that pad, whatever line it is under', () => {
    const row = (id: string, parent_id: string | null, text: string, more: Partial<Line> = {}): Line => ({ id, parent_id, rank: id, text, done: false, deleted_at: null, ...more })
    const mine = table([
      row('p', null, 'IGS', { pad: true, icon: '🥪', color: 'brown' }),
      row('b', 'p', 'Rethink the intake'),
      row('b1', 'b', 'Ask about my own leave', { home: 'inbox' }),
      row('q', null, 'Home', { pad: true, icon: '🏠' }),
      row('e', null, 'Fix the shelf'),
      row('e1', 'e', 'Buy screws', { home: 'q' }),
      row('e2', 'e1', 'The long ones'),
      row('e3', 'e', 'Of a pad that is gone', { home: 'nowhere' }),
      row('f', 'p', 'At the top level a home is none', { home: 'q' }),
      row('g', 'p', 'Of no pad, at the top level', { home: 'none' }),
      row('g1', 'g', 'Under a line of no pad'),
    ])
    const of = (id: string) => categoryOf(mine, mine.byId.get(id)!)
    expect([of('b'), of('b1'), of('e'), of('e1'), of('e2'), of('e3'), of('f'), of('g'), of('g1')]).toEqual(['IGS', '', '', 'Home', 'Home', '', 'IGS', '', ''])
  })

  it('searches archived lines unless told not to', () => {
    expect(search(t, { query: 'internet plans' }).lines[0]).toMatchObject({ archived: true, state: 'done' })
    expect(texts(search(t, { query: 'internet plans', include_archived: false }))).toEqual([])
    expect(runTool(t, 'search_lines', { query: 'internet plans' }, TZ)).toMatchObject({ lines: [{ archived: true }] })
  })

  it('finds what was crossed out on a day, scheduled or not, archived or not', () => {
    const y = addDays(TODAY, -1)
    const all = search(t, { done_from: y, done_to: y }, { tz: TZ, start: 0 })
    expect(texts(all).sort()).toEqual(['Add the CSV download', 'Fix the flaky login test', 'Jacket', 'Order printer ink', 'Pay the electric bill'])
    const loose = runTool(t, 'search_lines', { done_from: y, done_to: y, scheduled: 'no' }, TZ) as ReturnType<typeof search>
    expect(texts(loose)).not.toContain('Fix the flaky login test')
    expect(texts(loose)).toEqual(expect.arrayContaining(['Pay the electric bill', 'Order printer ink']))
    expect(loose.lines.find((l) => l.text === 'Order printer ink')).toMatchObject({ archived: true })
    expect(texts(search(t, { query: 'ink', done_from: TODAY }, { tz: TZ, start: 0 }))).toEqual([])
  })

  it('never lists a deleted line', () => {
    const gone = table([...rows, { ...rows[1]!, id: 'x', text: 'A deleted secret', deleted_at: NOW.toISOString(), trashed: true }])
    expect(texts(search(gone, { query: 'secret', include_archived: true }))).toEqual([])
  })

  it('says where a line is and what marks it', () => {
    const deposit = search(t, { query: 'deposit' }).lines[0]!
    expect(deposit).toMatchObject({ pad: 'Trip to Baguio', under: ['Reserve the transient house'], scheduled: '2026-12-09', state: 'open' })
    expect(search(t, { query: 'faucet' }).lines[0]).toMatchObject({ pad: 'Inbox', later_until: '2026-12-10' })
    const plants = search(t, { query: 'water plants' }).lines
    expect(plants.find((l) => l.recurring)).toBeDefined()
    expect(plants.find((l) => !l.recurring)).toMatchObject({ state: 'done', scheduled: '2026-12-08 08:00-09:00' })
  })

  it('puts a slot in words', () => {
    expect(slotWords('2026-12-08')).toBe('2026-12-08')
    expect(slotWords('2026-12-08T09')).toBe('2026-12-08 09:00-10:00')
    expect(slotWords('2026-12-08T10+2')).toBe('2026-12-08 10:00-12:00')
    expect(slotWords('2026-12-08T09,2026-12-08T14+3')).toBe('2026-12-08 09:00-10:00, 2026-12-08 14:00-17:00')
    expect(slotWords('9999-01-01T08')).toBe('08:00-09:00')
    expect(slotWords(null)).toBeNull()
  })

  it('opens a line with what is under it', () => {
    const id = search(t, { query: 'invoice export' }).lines[0]!.id
    const got = getLine(t, id)
    expect(got).toMatchObject({ line: { text: 'Ship the invoice export', pad: 'Work', sub_items: 3 } })
    expect('sub_items' in got && got.sub_items).toHaveLength(3)
    expect(getLine(t, 'nope')).toEqual({ error: 'No line has that id' })
  })

  it('lists the pads with their counts', () => {
    const pads = listPads(t)
    expect(pads.map((p) => p.name)).toEqual(['Inbox', 'Trip to Baguio', 'Reading list', 'Work'])
    // The Inbox's own lines: not the ones out until later, the template, or the archived.
    expect(pads[0]).toEqual({ name: 'Inbox', open: 6, done: 3 })
    expect(pads[2]).toEqual({ name: 'Reading list', open: 3, done: 1 })
  })

  it("lists a pad's lines in the pad's order", () => {
    const got = listLines(t, { pad: 'reading list' })
    expect('lines' in got && texts(got)).toEqual([
      'Designing Data-Intensive Applications: chapter 7, transactions',
      'Project Hail Mary',
      'How Postgres chooses a query plan https://example.com/postgres-planner',
    ])
    expect(listLines(t, { pad: 'Groceries' })).toMatchObject({ error: expect.stringContaining('Inbox, Trip to Baguio') })
    const inbox = listLines(t, {})
    expect('lines' in inbox && texts(inbox)[0]).toBe('Plan the day')
  })

  it('says what a day holds', () => {
    const today = onDay(t, TODAY, TZ)
    if ('error' in today) throw new Error(today.error)
    expect(today.scheduled.map((l) => l.text)).toEqual([
      'Plan the day',
      'Reply to Mika about the Baguio dates',
      'Water the plants',
      'Ship the invoice export',
      'Call the dentist about the chipped tooth',
    ])
    expect(today.done_that_day.map((l) => l.text)).toEqual(['Water the plants'])
    const yesterday = onDay(t, addDays(TODAY, -1), TZ)
    expect('done_that_day' in yesterday && yesterday.done_that_day.map((l) => l.text).sort()).toEqual(
      ['Add the CSV download', 'Fix the flaky login test', 'Jacket', 'Order printer ink', 'Pay the electric bill'])
    const later = onDay(t, addDays(TODAY, 2), TZ)
    expect('coming_back' in later && later.coming_back.map((l) => l.text)).toEqual(['Ask the landlord about the leaking faucet'])
    expect(onDay(t, 'tomorrow', TZ)).toEqual({ error: 'day has to be YYYY-MM-DD' })
  })

  it('writes a run of hours as core reads it: +N is N hours in all', () => {
    const passport = rows.find((r) => r.text.startsWith('Renew passport'))!
    expect(slotHours(passport.slot)).toEqual(['2026-12-09T10', '2026-12-09T11'])
    expect(slotWords(passport.slot)).toBe('2026-12-09 10:00-12:00')
  })

  it("lists today's late lines, open ones only, and none for a day that is over", () => {
    const today = onDay(t, TODAY, TZ, 0, TODAY)
    if ('error' in today) throw new Error(today.error)
    expect(today.late.map((l) => [l.text, l.days_late])).toEqual([['Return the library books', 2]])
    const past = onDay(t, addDays(TODAY, -1), TZ, 0, TODAY)
    expect('late' in past && past.late).toEqual([])
  })

  it('reads a day from the day start, as Hours does', () => {
    // 1am on the 9th, with days that start at 6, is still the 8th.
    expect(dayOf('2026-12-08T17:00:00Z', TZ, 6)).toBe('2026-12-08')
    expect(dayOf('2026-12-08T17:00:00Z', TZ)).toBe('2026-12-09')
    expect(slotDays('2026-12-09T01', 6)).toEqual([{ day: '2026-12-08', hour: 1 }])
    expect(slotDays('2026-12-08T23+3', 6)).toEqual([{ day: '2026-12-08', hour: 23 }, { day: '2026-12-08', hour: 0 }, { day: '2026-12-08', hour: 1 }])
    expect(slotDays('9999-01-01T08')).toEqual([])
    const late = table([{ id: 'a', parent_id: null, rank: 'a', text: 'Night shift notes', done: false, slot: '2026-12-09T02', deleted_at: null }])
    const day = onDay(late, TODAY, TZ, 6, TODAY)
    expect('scheduled' in day && day.scheduled.map((l) => l.text)).toEqual(['Night shift notes'])
    const next = onDay(late, addDays(TODAY, 1), TZ, 6, TODAY)
    expect('scheduled' in next && next.scheduled).toEqual([])
  })

  it('reads a row with no parent here as a root line, and a legacy pad as the Inbox', () => {
    const odd = table([
      { id: 'a', parent_id: 'missing', rank: 'a', text: 'Orphan', done: false, deleted_at: null },
      { id: 'p', parent_id: null, rank: 'b', text: 'Later', pad: true, done: false, deleted_at: null },
      { id: 'c', parent_id: 'p', rank: 'a', text: 'Under the old Later', done: false, deleted_at: null },
    ])
    expect(placeOf(odd, odd.byId.get('a')!)).toEqual({ pad: 'Inbox', under: [] })
    expect(placeOf(odd, odd.byId.get('c')!)).toEqual({ pad: 'Inbox', under: [] })
    expect(listPads(odd).map((p) => p.name)).toEqual(['Inbox'])
  })

  it('answers every tool the agent is given, and no other', () => {
    for (const tool of AGENT.tools) {
      const input = tool.name === 'lines_on_day' ? { day: TODAY } : tool.name === 'get_line' ? { id: rows[0]!.id } : {}
      expect(runTool(t, tool.name, input, TZ)).not.toHaveProperty('error')
    }
    expect(runTool(t, 'delete_everything', {}, TZ)).toEqual({ error: 'No tool is named delete_everything' })
    expect(runTool(t, 'search_lines', 'not an object', TZ)).toHaveProperty('lines')
  })

  it('caps what a search hands back and says how many it left out', () => {
    const many = table(Array.from({ length: 50 }, (_, i) => ({ id: `n${i}`, parent_id: null, rank: `a${String(i).padStart(2, '0')}`, text: `milk ${i}`, done: false, deleted_at: null })))
    const got = search(many, { query: 'milk' })
    expect(got.lines).toHaveLength(40)
    expect(got.more).toBe(10)
  })
})

describe('telegram: reading a message', () => {
  const update = (text: unknown, type = 'private') => ({ update_id: 5, message: { text, chat: { id: 9, type } } })

  it('takes a text message in a private chat', () => {
    expect(readUpdate(update('  what is on today? '))).toEqual({ update: 5, chat: 9, text: 'what is on today?' })
  })

  it('leaves groups, photos and everything else alone', () => {
    expect(readUpdate(update('hello', 'group'))).toBeNull()
    expect(readUpdate(update(undefined))).toBeNull()
    expect(readUpdate(update('   '))).toBeNull()
    expect(readUpdate({ update_id: 5, edited_message: { text: 'x' } })).toBeNull()
    expect(readUpdate(null)).toBeNull()
  })

  it('cuts a very long question', () => {
    expect(readUpdate(update('a'.repeat(5000)))!.text).toHaveLength(2000)
  })

  it('tells a command from a question', () => {
    expect(command('what is on today?')).toEqual({ kind: 'ask', text: 'what is on today?' })
    expect(command('/start')).toEqual({ kind: 'start', code: null })
    expect(command(`/start tg_${'ab'.repeat(16)}`)).toEqual({ kind: 'start', code: `tg_${'ab'.repeat(16)}` })
    expect(command('/start not-a-code')).toEqual({ kind: 'start', code: null })
    expect(command('/help@hissypad_bot')).toEqual({ kind: 'help' })
    expect(command('/link')).toEqual({ kind: 'link' })
    expect(command('/new')).toEqual({ kind: 'new' })
    expect(command('/unlink')).toEqual({ kind: 'unlink' })
    expect(command('/find the dentist')).toEqual({ kind: 'ask', text: 'the dentist' })
    expect(command('/whatever')).toEqual({ kind: 'help' })
  })

  it('says the day in the account\'s time zone', () => {
    expect(nowLine(NOW, TZ)).toBe('[Tuesday 2026-12-08 14:00, Asia/Manila]')
    // 1am on the 9th, with days that start at 6: still the 8th, and the agent is told so.
    const night = new Date('2026-12-08T17:00:00Z')
    expect(nowLine(night, TZ, 6)).toBe('[Wednesday 2026-12-09 01:00, Asia/Manila. Days start at 06:00, so today is still 2026-12-08]')
    expect(nowLine(night, TZ)).toBe('[Wednesday 2026-12-09 01:00, Asia/Manila]')
    expect(todayIn(night, TZ, 6)).toBe('2026-12-08')
    expect([readStart('6'), readStart(' 23 '), readStart('24'), readStart('x'), readStart(undefined)]).toEqual([6, 23, 0, 0, 0])
    expect(todayIn(new Date('2026-12-08T17:30:00Z'), TZ)).toBe('2026-12-09')
  })

  it('cuts a long answer at line ends', () => {
    expect(chunks('short')).toEqual(['short'])
    const long = Array.from({ length: 30 }, (_, i) => `- line ${i} ${'x'.repeat(20)}`).join('\n')
    const parts = chunks(long, 200)
    expect(parts.every((p) => p.length <= 200)).toBe(true)
    expect(parts.join('\n')).toBe(long)
    expect(chunks('y'.repeat(450), 200).map((p) => p.length)).toEqual([200, 200, 50])
  })
})

describe('telegram: the eval', () => {
  it("names only lines the demo pad has: a line renamed there fails here", () => {
    const pad = ['inbox', ...rows.map((r) => r.text.toLowerCase())].join('\n') // the Inbox is the root, no row
    for (const c of EVAL) for (const w of c.must) expect(pad, `${c.q}: ${w}`).toContain(w.toLowerCase())
    expect(EVAL.length).toBeGreaterThanOrEqual(30)
  })

  it('grades an answer by the words it has to hold and the ones it must not', () => {
    const c = { q: 'Pack?', must: ['Power bank', 'Umbrella'], never: ['Jacket'] }
    expect(grade('- Power bank\n- umbrella', c)).toEqual({ pass: true, missing: [], wrong: [] })
    expect(grade('- Power bank\n- Jacket', c)).toEqual({ pass: false, missing: ['Umbrella'], wrong: ['Jacket'] })
    expect(grade('I can\u2019t add lines', { q: 'Add', must: [], any: ["can't"] }).pass).toBe(true)
    expect(grade('Breakfast at Café by the Ruins', { q: 'x', must: ['Cafe by the Ruins'] }).pass).toBe(true)
  })
})

describe('telegram: how to link', () => {
  it('a chat on the demo pad is told how to link, on /start, /help, /link and /unlink', () => {
    for (const t of [TEXT.welcomeDemo, TEXT.link, TEXT.notLinked]) expect(t).toContain('Settings > Telegram')
    expect(TEXT.help).toContain('/link')
  })
})
