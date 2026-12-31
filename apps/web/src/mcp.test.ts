import { describe, expect, it, vi } from 'vitest'
import { addUnits, between, blockKey, blockPlace, formatRepeat, fromWire, laterRankFor, makeRepeat, nextAfter, onOrAfter, parseRepeat, ranksBetween, setRepeat, shiftSlot, slotStartDay, stopRepeat, toWire, type NodeRow, type RepeatChoice, type Rows } from '@hissypad/core'
import * as rule from '../../../supabase/functions/mcp/repeat'
import { table, type Line } from '../../../supabase/functions/telegram/lines'
import { repeatLine, readChoice, rowOf, type Repeated } from '../../../supabase/functions/mcp/shape'
import { addLines, bearerOf, callTool, cancel, change, createPad, edit, handle, hoursOf, isSubPad, moveLines, pin, readOutline, remind, restore, schedule, setType, under, updatePad, INBOX, MAX_CHANGE, outline, scoped, TOOLS, VERSIONS, type Changes, type Context, type Hours, type NewRow, type OutlineItem, type Write } from '../../../supabase/functions/mcp/shape'

// The MCP connector (supabase/functions/mcp) runs on Deno and has no test runner of its
// own, so its pure half is tested from here, like capture's and the bot's.
const TOKEN = 'hp_' + 'ab'.repeat(32)
let n = 0
const row = (id: string, text: string, parent: string | null = null, more: Partial<Line> = {}): Line =>
  ({ id, parent_id: parent, rank: String(n++).padStart(4, '0'), text, done: false, deleted_at: null, ...more })

const ROWS: Line[] = [
  row('i1', 'buy milk'),
  row('i2', 'call the plumber', null, { done: true }),
  row('work', 'Work', null, { pad: true }),
  row('w1', 'Ship the connector', 'work'),
  row('w2', 'write tests', 'w1'),
  row('w3', 'old idea', 'w1', { done: true }),
  row('w4', 'Ideas', 'work', { header: true }),
  row('w5', 'a nonogram maker\nwith a slow solver', 'w4'),
  row('w6', 'archived thing', 'work', { deleted_at: '2026-12-01T00:00:00Z' }),
  row('diary', 'Diary', null, { pad: true }),
  row('d1', 'a private thought', 'diary'),
]

const ctx = (rows: Line[] = ROWS, add = vi.fn(async () => ({ added: 'x', id: '1', where: 'Inbox' }))): Context => ({
  rows: async () => table(rows),
  clock: async () => ({ tz: 'Asia/Manila', start: 0, today: '2026-12-23' }),
  add,
  write: async (w: Write) => w.ids,
  writes: async (w: Write[]) => w.flatMap((x) => x.ids),
  now: () => NOW,
})
const NOW = '2026-12-23T10:00:00.000Z'

describe('mcp: who is asking', () => {
  it('takes the token from the header, else from the end of the address', () => {
    expect(bearerOf(`Bearer ${TOKEN}`, '/functions/v1/mcp')).toBe(TOKEN)
    expect(bearerOf(null, `/functions/v1/mcp/${TOKEN}`)).toBe(TOKEN)
    expect(bearerOf(null, `/mcp/${TOKEN}/`)).toBe(TOKEN)
  })

  it('takes nothing that is not a token: a session, a short key, no key', () => {
    expect(bearerOf('Bearer eyJhbGciOi.a.b', '/functions/v1/mcp')).toBe('')
    expect(bearerOf(null, '/functions/v1/mcp')).toBe('')
    expect(bearerOf('Bearer hp_abc', '/functions/v1/mcp/hp_abc')).toBe('')
  })
})

describe('mcp: what a token may read', () => {
  it('reads everything with no pads named', () => {
    expect(scoped(ROWS, null)).toHaveLength(ROWS.length)
  })

  it('reads only the pads named, with what is under them', () => {
    expect(scoped(ROWS, ['work']).map((r) => r.id)).toEqual(['work', 'w1', 'w2', 'w3', 'w4', 'w5', 'w6'])
  })

  it('reads the Inbox only when it is named', () => {
    expect(scoped(ROWS, [INBOX]).map((r) => r.id)).toEqual(['i1', 'i2'])
    expect(scoped(ROWS, ['diary', INBOX]).map((r) => r.id)).toEqual(['i1', 'i2', 'diary', 'd1'])
  })

  it('a pad that is not named is nowhere: not listed, not found, not read', async () => {
    const c = { ...ctx(scoped(ROWS, ['work'])), inbox: false }
    const pads = await callTool('list_pads', {}, c) as { pads: { name: string }[] }
    expect(pads.pads.map((p) => p.name)).toEqual(['Work'])
    expect(await callTool('search_lines', { query: 'private' }, c)).toEqual({ lines: [], more: 0 })
    expect(await callTool('read_pad', { pad: 'Diary' }, c)).toHaveProperty('error')
    expect(await callTool('get_line', { id: 'd1' }, c)).toHaveProperty('error')
    expect(await callTool('read_pad', {}, c)).toEqual({ text: '# Inbox\n(no open lines)' })
  })
})

describe('mcp: a pad as an outline', () => {
  it('indents sub items, marks headers, and leaves out done and archived lines', () => {
    expect(outline(table(ROWS), { pad: 'work' })).toEqual({
      text: '# Work\nShip the connector\n  write tests\n# Ideas\n  a nonogram maker / with a slow solver',
    })
  })

  it('shows done lines when asked', () => {
    expect((outline(table(ROWS), { include_done: true }) as { text: string }).text).toBe('# Inbox\nbuy milk\n[x] call the plumber')
    expect((outline(table(ROWS), { pad: 'Work', include_done: true }) as { text: string }).text).toContain('  [x] old idea')
  })

  it('reads under one line', () => {
    expect(outline(table(ROWS), { under: 'w1' })).toEqual({ text: '# Ship the connector\nwrite tests' })
    expect(outline(table(ROWS), { under: 'nope' })).toHaveProperty('error')
  })

  it('names the pads when it is asked for one that is not there', () => {
    expect((outline(table(ROWS), { pad: 'Wrok' }) as { error: string }).error).toContain('Inbox, Work, Diary')
  })

  it('cuts a very long pad and says how much was left out', () => {
    const many = [row('p', 'Big', null, { pad: true }), ...Array.from({ length: 2000 }, (_, i) => row(`b${i}`, 'x'.repeat(100), 'p'))]
    const { text } = outline(table(many), { pad: 'Big' }) as { text: string }
    expect(text.length).toBeLessThan(70_000)
    expect(text).toMatch(/… \d+ more lines were left out/)
  })
})

describe('mcp: crossing out and archiving', () => {
  const MORE: Line[] = [
    ...ROWS,
    row('w7', 'every Monday', 'work', { repeat_rule: '{"every":1}', out_until: '9999-12-31' }),
    row('w8', 'a rule', 'work', { divider: true }),
    row('w9', 'Routines', 'work', { header: true }),
    row('w10', 'water the plants', 'w9', { repeat_rule: '{"every":1}' }),
    row('gone', 'deleted for good', 'work', { deleted_at: '2026-12-01T00:00:00Z', trashed: true }),
  ]

  it('crosses out the open lines asked for, stamped once, and leaves their sub items', () => {
    const c = change(table(MORE), 'mark_done', { ids: ['w1', 'i1', 'w1'] }, NOW)
    expect(c).toEqual({
      write: { ids: ['w1', 'i1'], patch: { done: true, done_at: NOW, doing: false, cancelled: false, updated_at: NOW } },
      lines: [{ id: 'w1', text: 'Ship the connector' }, { id: 'i1', text: 'buy milk' }],
      skipped: [],
    })
  })

  it('reopens with done false', () => {
    const c = change(table(MORE), 'mark_done', { ids: ['i2', 'i1'], done: false }, NOW) as { write: Write; skipped: unknown[] }
    expect(c.write).toEqual({ ids: ['i2'], patch: { done: false, done_at: null, doing: false, cancelled: false, updated_at: NOW } })
    expect(c.skipped).toEqual([{ id: 'i1', why: 'It is open already' }])
  })

  it('archives a line with what is under it, never as a delete', () => {
    const c = change(table(MORE), 'archive_lines', { ids: ['w1'] }, NOW)
    expect(c).toEqual({
      write: { ids: ['w1', 'w2', 'w3'], patch: { deleted_at: NOW, trashed: false, updated_at: NOW } },
      lines: [{ id: 'w1', text: 'Ship the connector', sub_items: 2 }],
      skipped: [],
    })
  })

  it('leaves alone a pad, a recurring item, an archived or deleted line, a line it does not know and a done one', () => {
    for (const name of ['mark_done', 'archive_lines'] as const) {
      const c = change(table(MORE), name, { ids: ['work', 'w7', 'w6', 'gone', 'nope'] }, NOW) as { write: Write | null; skipped: { id: string }[] }
      expect(c.write).toBeNull()
      expect(c.skipped.map((s) => s.id)).toEqual(['work', 'w7', 'w6', 'gone', 'nope'])
    }
    expect((change(table(MORE), 'mark_done', { ids: ['w8', 'i2'] }, NOW) as { write: unknown }).write).toBeNull()
    expect((change(table(MORE), 'archive_lines', { ids: ['w9'] }, NOW) as { skipped: { why: string }[] }).skipped[0]!.why).toContain('recurring')
    expect((change(table(MORE), 'archive_lines', { ids: ['w8', 'i2'] }, NOW) as { write: Write }).write.ids).toEqual(['w8', 'i2'])
  })

  it('needs ids, and not too many', () => {
    expect(change(table(MORE), 'mark_done', { ids: [] }, NOW)).toHaveProperty('error')
    expect(change(table(MORE), 'archive_lines', { ids: Array.from({ length: MAX_CHANGE + 1 }, (_, i) => `x${i}`) }, NOW)).toHaveProperty('error')
  })

  it('a line of a pad the token does not read cannot be changed', async () => {
    const write = vi.fn(async (w: Write) => w.ids)
    const c = { ...ctx(scoped(MORE, ['work'])), inbox: false, write }
    expect(await callTool('archive_lines', { ids: ['d1', 'i1'] }, c)).toEqual({
      archived: [], skipped: [{ id: 'd1', why: 'No line has that id' }, { id: 'i1', why: 'No line has that id' }],
    })
    expect(write).not.toHaveBeenCalled()
  })

  it('the tool writes one patch and says what took and what did not', async () => {
    const write = vi.fn(async (_: Write) => ['i1'])
    const said = await callTool('mark_done', { ids: ['i1', 'w1', 'i2'] }, { ...ctx(MORE), write })
    expect(write).toHaveBeenCalledWith({ ids: ['i1', 'w1'], patch: expect.objectContaining({ done: true, updated_at: NOW }) })
    expect(said).toEqual({
      done: [{ id: 'i1', text: 'buy milk' }],
      skipped: [{ id: 'i2', why: 'It is done already' }, { id: 'w1', why: 'A device changed it just now. Try again.' }],
    })
    expect(await callTool('mark_done', { ids: ['i2'], done: false }, ctx(MORE))).toEqual({ reopened: [{ id: 'i2', text: 'call the plumber' }] })
  })

  it('an account that cannot write is told so', async () => {
    const said = await callTool('archive_lines', { ids: ['i1'] }, { ...ctx(MORE), write: async () => ({ error: 'Sync is paused' }) })
    expect(said).toEqual({ error: 'Sync is paused' })
  })
})

describe('mcp: cancelling, moving and changing words', () => {
  const MORE: Line[] = [
    ...ROWS,
    row('w7', 'every Monday', 'work', { repeat_rule: '{"every":1}', out_until: '9999-12-31' }),
    row('w8', 'a rule', 'work', { divider: true }),
    row('w9', 'pinned', 'work', { pinned: true }),
    row('w10', 'under the template', 'w7'),
  ].map((r, i, all) => ({ ...r, rank: r.id === 'w9' ? between(null, ranksBetween(null, null, all.length)[0]!) : ranksBetween(null, null, all.length)[i]! })) // core's ranks, in this order, the pin first
  const sorted = (rows: Line[], parent: string | null) =>
    rows.filter((r) => r.parent_id === parent && r.deleted_at === null).sort((a, b) => (a.rank < b.rank ? -1 : 1)).map((r) => r.id)
  const after = (rows: Line[], writes: Write[]) =>
    rows.map((r) => ({ ...r, ...(writes.find((w) => w.ids.includes(r.id))?.patch ?? {}) }) as Line)

  it('cancels an open line as done now, and only switches over a line crossed out already', () => {
    expect(cancel(table(MORE), ['i1', 'i2', 'w8', 'w7', 'work', 'w6'], NOW)).toEqual({
      writes: [
        { ids: ['i1'], patch: { done: true, done_at: NOW, doing: false, cancelled: true, updated_at: NOW } },
        { ids: ['i2'], patch: { cancelled: true, updated_at: NOW } },
      ],
      lines: [{ id: 'i1', text: 'buy milk' }, { id: 'i2', text: 'call the plumber' }],
      skipped: [
        { id: 'w8', why: 'A divider is never done' }, { id: 'w7', why: 'It is a recurring item: change it in the app' },
        { id: 'work', why: 'That is a pad, not a line' }, { id: 'w6', why: 'It is archived' },
      ],
    })
    const twice = cancel(table([row('c', 'dropped', null, { done: true, cancelled: true })]), ['c'], NOW) as { writes: Write[] }
    expect(twice.writes).toEqual([])
  })

  it('moves lines to the top of a pad, under its pins, in the order asked for', () => {
    const c = moveLines(table(MORE), { ids: ['i1', 'd1'], pad: 'work' }, NOW) as { writes: Write[] }
    expect(c.writes.map((w) => w.ids)).toEqual([['i1'], ['d1']])
    expect(c.writes[0]!.patch).toEqual({ parent_id: 'work', rank: expect.any(String), updated_at: NOW })
    expect(sorted(after(MORE, c.writes), 'work').slice(0, 4)).toEqual(['w9', 'i1', 'd1', 'w1'])
  })

  it('moves lines to the Inbox, or last with end', () => {
    const c = moveLines(table(MORE), { ids: ['w1'], pad: INBOX }, NOW) as { writes: Write[] }
    expect(c.writes[0]!.patch).toMatchObject({ parent_id: null })
    expect(sorted(after(MORE, c.writes), null)[0]).toBe('w1')
    const e = moveLines(table(MORE), { ids: ['w1', 'w4'], pad: INBOX, end: true }, NOW) as { writes: Write[] }
    expect(sorted(after(MORE, e.writes), null).slice(-2)).toEqual(['w1', 'w4'])
  })

  it('groups lines under another line, and a pinned one is no longer pinned there', () => {
    const c = moveLines(table(MORE), { ids: ['w9', 'i1'], under: 'w4' }, NOW) as { writes: Write[]; lines: unknown[] }
    expect(c.writes[0]!.patch).toMatchObject({ parent_id: 'w4', pinned: false })
    expect(c.writes[1]!.patch).not.toHaveProperty('pinned')
    expect(sorted(after(MORE, c.writes), 'w4')).toEqual(['w9', 'i1', 'w5'])
  })

  it('never puts a line under itself, in one call or across the lines of one', () => {
    expect((moveLines(table(MORE), { ids: ['w1'], under: 'w2' }, NOW) as { skipped: unknown[] }).skipped).toEqual([{ id: 'w1', why: 'A line cannot go under itself' }])
    // w4 goes under w1, and then w1 cannot go under w5, which is under w4.
    const c = moveLines(table(MORE), { ids: ['w4', 'w1'], under: 'w1' }, NOW) as { writes: Write[]; skipped: { id: string }[] }
    expect(c.writes.map((w) => w.ids[0])).toEqual(['w4'])
    const d = moveLines(table(MORE), { ids: ['w1'], under: 'w1' }, NOW) as { skipped: { why: string }[] }
    expect(d.skipped[0]!.why).toBe('A line cannot go under itself')
  })

  it('leaves alone a pad, a recurring item and what is under one, an archived line and a line that is there already', () => {
    const c = moveLines(table(MORE), { ids: ['diary', 'w7', 'w10', 'w6', 'w1', 'nope'], pad: 'work' }, NOW) as { writes: Write[]; skipped: { id: string; why: string }[] }
    expect(c.writes).toEqual([])
    expect(c.skipped.map((s) => s.id)).toEqual(['diary', 'w7', 'w10', 'w6', 'w1', 'nope'])
    expect(c.skipped[4]!.why).toBe('It is there already')
  })

  it('nothing goes under a divider, a recurring item, an archived line or a pad given as a line', () => {
    for (const id of ['w8', 'w7', 'w10', 'w6', 'work', 'nope']) expect(moveLines(table(MORE), { ids: ['i1'], under: id }, NOW)).toHaveProperty('error')
    expect(moveLines(table(MORE), { ids: ['i1'] }, NOW)).toHaveProperty('error')
    expect(moveLines(table(MORE), { ids: ['i1'], pad: 'i2' }, NOW)).toHaveProperty('error')
  })

  it('changes a line\'s words whole, and says what they were', () => {
    expect(edit(table(MORE), { id: 'i1', text: '  buy oat milk\r\n' }, NOW)).toEqual({
      writes: [{ ids: ['i1'], patch: { text: 'buy oat milk', updated_at: NOW } }],
      lines: [{ id: 'i1', text: 'buy oat milk', was: 'buy milk' }],
      skipped: [],
    })
    expect((edit(table(MORE), { id: 'i1', text: 'buy milk' }, NOW) as { writes: Write[] }).writes).toEqual([])
    for (const [id, text] of [['i1', '  '], ['i1', 'x'.repeat(2001)], ['work', 'Play'], ['w7', 'x'], ['w6', 'x'], ['nope', 'x']] as const) {
      expect(edit(table(MORE), { id, text }, NOW)).toHaveProperty('error')
    }
  })

  it('the tools find the pad by name among the pads the token reads, and say where the lines went', async () => {
    const writes = vi.fn(async (w: Write[]) => w.flatMap((x) => x.ids))
    expect(await callTool('move_lines', { ids: ['i1'], pad: 'work' }, { ...ctx(MORE), writes })).toEqual({ moved: [{ id: 'i1', text: 'buy milk' }], to: 'Work' })
    expect(await callTool('move_lines', { ids: ['i1'], under: 'w4' }, ctx(MORE))).toEqual({ moved: [{ id: 'i1', text: 'buy milk' }], under: 'Ideas' })
    expect(await callTool('move_lines', { ids: ['w1'], pad: 'inbox' }, ctx(MORE))).toMatchObject({ to: 'Inbox' })
    expect(await callTool('mark_cancelled', { ids: ['i1'] }, ctx(MORE))).toEqual({ cancelled: [{ id: 'i1', text: 'buy milk' }] })
    expect(await callTool('edit_line', { id: 'i1', text: 'buy oat milk' }, ctx(MORE))).toEqual({ edited: [{ id: 'i1', text: 'buy oat milk', was: 'buy milk' }] })
    const c = { ...ctx(scoped(MORE, ['work'])), inbox: false, writes }
    writes.mockClear()
    expect(await callTool('move_lines', { ids: ['w1'], pad: 'Diary' }, c)).toHaveProperty('error')
    expect(await callTool('move_lines', { ids: ['w1'], pad: 'Inbox' }, c)).toHaveProperty('error')
    expect(await callTool('move_lines', { ids: ['w1'], under: 'd1' }, c)).toHaveProperty('error')
    expect(await callTool('move_lines', { ids: ['d1'], under: 'w1' }, c)).toEqual({ moved: [], skipped: [{ id: 'd1', why: 'No line has that id' }] })
    expect(await callTool('edit_line', { id: 'd1', text: 'x' }, c)).toHaveProperty('error')
    expect(await callTool('move_lines', { ids: ['w1'], pad: 'Work', under: 'w4' }, c)).toHaveProperty('error')
    expect(writes).not.toHaveBeenCalled()
  })

  it('a line a device changed just now, or an account that cannot write, is said', async () => {
    expect(await callTool('move_lines', { ids: ['i1', 'd1'], pad: 'work' }, { ...ctx(MORE), writes: async () => ['i1'] })).toEqual({
      moved: [{ id: 'i1', text: 'buy milk' }], to: 'Work', skipped: [{ id: 'd1', why: 'A device changed it just now. Try again.' }],
    })
    expect(await callTool('edit_line', { id: 'i1', text: 'x' }, { ...ctx(MORE), writes: async () => ({ error: 'Sync is paused' }) })).toEqual({ error: 'Sync is paused' })
  })

  it('add_line with under asks capture for the parent\'s pad, then puts the line under the parent', async () => {
    const add = vi.fn(async () => ({ added: 'x', id: 'new', where: 'Work' }))
    const writes = vi.fn(async (w: Write[]) => w.flatMap((x) => x.ids))
    expect(await callTool('add_line', { text: 'x', under: 'w4' }, { ...ctx(MORE, add), writes })).toEqual({ added: 'x', id: 'new', where: 'Work', under: 'Ideas' })
    expect(add).toHaveBeenCalledWith({ text: 'x', url: '', note: '', pad: 'work' })
    const [[sent]] = writes.mock.calls as unknown as [[Write[]]]
    expect(sent).toEqual([{ ids: ['new'], patch: { parent_id: 'w4', rank: expect.any(String), updated_at: NOW } }])
    expect(sent[0]!.patch.rank as string < MORE.find((r) => r.id === 'w5')!.rank).toBe(true)
    const last = (under(table(MORE), 'w1', true) as { pad: string | null; place: (id: string, now: string) => Write }).place('new', NOW)
    expect(last.patch.rank as string > MORE.find((r) => r.id === 'w3')!.rank).toBe(true)
    expect((under(table(MORE), 'i1', false) as { pad: string | null }).pad).toBeNull()
  })

  it('add_line with under adds nothing under a line that takes none, and says when the line stayed at the top', async () => {
    const add = vi.fn(async () => ({ added: 'x', id: 'new', where: 'Work' }))
    for (const id of ['w8', 'w7', 'w6', 'work', 'nope']) expect(await callTool('add_line', { text: 'x', under: id }, ctx(MORE, add))).toHaveProperty('error')
    expect(await callTool('add_line', { text: 'x', under: 'w4', pad: 'Work' }, ctx(MORE, add))).toHaveProperty('error')
    expect(add).not.toHaveBeenCalled()
    expect(await callTool('add_line', { text: 'x', under: 'w4' }, { ...ctx(MORE, add), writes: async () => ({ error: 'no' }) })).toHaveProperty('note')
    const dup = vi.fn(async () => ({ added: 'x', id: 'i1', already_there: true }))
    const writes = vi.fn(async (w: Write[]) => w.flatMap((x) => x.ids))
    expect(await callTool('add_line', { url: 'https://a.b', under: 'w4' }, { ...ctx(MORE, dup as never), writes })).toEqual({ added: 'x', id: 'i1', already_there: true })
    expect(writes).not.toHaveBeenCalled()
  })
})

// The tools of 2026-12-29 (Kevin: "a full API/MCP for agents to do anything I can do to my
// pads and schedule"). What each writes is what core's own op writes.
describe('mcp: a time, a reminder, the Archive, a type and a pin', () => {
  const ranks = ranksBetween(null, null, 12)
  const AT = '2026-12-20T00:00:00.000Z'
  const BASE: Line[] = [
    row('a', 'plain'),
    row('b', 'has an hour', null, { slot: '2026-12-23T14' }),
    row('c', 'waits in Later', null, { out_until: '2026-12-30', later_rank: between(null, null) }),
    row('p', 'Work', null, { pad: true }),
    row('p1', 'pinned', 'p', { pinned: true }),
    row('p2', 'first', 'p'),
    row('p3', 'under first', 'p2'),
    row('p4', 'second', 'p'),
    row('p5', 'numbered', 'p', { numbered: true }),
    row('t', 'every Monday', 'p', { repeat_rule: '{"every":1}', out_until: '9999-12-31' }),
    row('t1', 'under the template', 't'),
    row('z', 'archived', 'p', { deleted_at: AT }),
  ].map((r, i) => ({ ...r, rank: ranks[i]! }))
  const live = (rows: Line[], parent: string | null) =>
    rows.filter((r) => r.parent_id === parent && r.deleted_at === null).sort((a, b) => (a.rank < b.rank ? -1 : 1)).map((r) => r.id)
  const after = (rows: Line[], writes: Write[]) =>
    rows.map((r) => ({ ...r, ...Object.assign({}, ...writes.filter((w) => w.ids.includes(r.id)).map((w) => w.patch)) }) as Line)
  const tool = async (name: string, input: unknown, rows: Line[] = BASE, more: Partial<Context> = {}) => {
    const writes = vi.fn(async (w: Write[]) => w.flatMap((x) => x.ids))
    const write = vi.fn(async (w: Write) => w.ids)
    return { said: await callTool(name, input, { ...ctx(rows), write, writes, ...more }) as Record<string, unknown>, writes, write }
  }

  it('gives lines a time as core\'s setSlot does: the slot, no place of its own in the hour, and no reminder', () => {
    expect(schedule(table(BASE), { ids: ['a', 'c', 'b', 't', 't1', 'p', 'z', 'nope'], slot: '2026-12-23T14' }, NOW)).toEqual({
      writes: [
        { ids: ['a'], patch: { slot: '2026-12-23T14', slot_rank: null, updated_at: NOW } },
        { ids: ['c'], patch: { slot: '2026-12-23T14', slot_rank: null, later_until: null, later_rank: null, updated_at: NOW } },
      ],
      lines: [{ id: 'a', text: 'plain' }, { id: 'c', text: 'waits in Later' }],
      skipped: [
        { id: 'b', why: 'It has that time already' }, { id: 't', why: 'It is a recurring item: change it in the app' },
        { id: 't1', why: 'It is under a recurring item: set its hours in the app' }, { id: 'p', why: 'That is a pad, not a line' },
        { id: 'z', why: 'It is archived' }, { id: 'nope', why: 'No line has that id' },
      ],
    })
    // Taking the time off leaves a reminder alone.
    expect((schedule(table(BASE), { ids: ['b', 'a'], slot: null }, NOW) as Changes).writes).toEqual([{ ids: ['b'], patch: { slot: null, slot_rank: null, updated_at: NOW } }])
  })

  it('schedule_lines reads a day, an hour, a run and the night as capture does, and says when the time is over', async () => {
    // NOW is 18:00 in Manila on 2026-12-23.
    const slot = async (input: Record<string, unknown>) => {
      const { said, writes } = await tool('schedule_lines', { ids: ['a'], ...input })
      return [writes.mock.calls[0]?.[0][0]?.patch.slot, said.when, said.note] as const
    }
    expect(await slot({ hour: 20 })).toEqual(['2026-12-23T20', '2026-12-23 20:00-21:00', undefined])
    expect(await slot({ day: 'tomorrow', hour: 9, hours: 2 })).toEqual(['2026-12-24T09+2', '2026-12-24 09:00-11:00', undefined])
    expect(await slot({ day: '2026-12-25' })).toEqual(['2026-12-25', '2026-12-25', undefined])
    expect(await slot({ night: true })).toEqual(['2026-12-23N', '2026-12-23 night', undefined])
    expect((await slot({ hour: 9 }))[2]).toMatch(/over/)
    expect((await tool('schedule_lines', { ids: ['b'], clear: true })).said).toEqual({ unscheduled: [{ id: 'b', text: 'has an hour' }] })
    expect((await tool('schedule_lines', { ids: ['a'] })).said.error).toMatch(/Give a day/)
    expect((await tool('schedule_lines', { ids: ['a'], hour: 30 })).said.error).toMatch(/0 to 23/)
  })

  it('gives a reminder as core\'s boomerang does: the day, a place in Later, and no time', () => {
    const c = remind(table(BASE), { ids: ['b', 'p2', 'p3', 'c', 't'], later: '2026-12-30' }, '2026-12-23', NOW) as Changes
    expect(c.writes.map((w) => w.ids)).toEqual([['b'], ['p2']])
    expect(c.writes[0]!.patch).toEqual({ later_until: '2026-12-30', later_rank: expect.any(String), slot: null, slot_rank: null, fresh: false, updated_at: NOW })
    expect(c.skipped).toEqual([
      { id: 'p3', why: 'It goes with the line it is under' }, { id: 'c', why: 'It has that reminder already' },
      { id: 't', why: 'It is a recurring item: change it in the app' },
    ])
    // The ranks are core's laterRankFor: each line read as already there by the next.
    const core = (rows: Line[]): Rows => Object.fromEntries(rows.filter((r) => !r.repeat_rule).map((r) => [r.id, { id: r.id, parentId: r.parent_id, rank: r.rank, text: r.text, pad: r.pad === true, deletedAt: r.deleted_at, due: (r as { later_until?: string }).later_until ?? r.out_until ?? null, laterRank: r.later_rank ?? null, repeat: null } as unknown as NodeRow]))
    expect(c.writes[0]!.patch.later_rank).toBe(laterRankFor(core(BASE), '2026-12-30', '2026-12-23', new Set(['b'])))
    const then = after(BASE, [c.writes[0]!])
    expect(c.writes[1]!.patch.later_rank).toBe(laterRankFor(core(then), '2026-12-30', '2026-12-23', new Set(['p2'])))
    expect(remind(table(BASE), { ids: ['a'], later: '2026-12-01' }, '2026-12-23', NOW)).toEqual({ error: 'A reminder cannot be for a day that has passed' })
    expect((remind(table(BASE), { ids: ['c', 'a'], later: null }, '2026-12-23', NOW) as Changes).writes).toEqual([{ ids: ['c'], patch: { later_until: null, later_rank: null, updated_at: NOW } }])
  })

  it('remind_lines takes today, tomorrow or a day, or clear', async () => {
    expect((await tool('remind_lines', { ids: ['a'], later: 'tomorrow' })).said).toEqual({ reminded: [{ id: 'a', text: 'plain' }], later_until: '2026-12-24' })
    expect((await tool('remind_lines', { ids: ['a'], later: 'someday' })).said.error).toMatch(/today, tomorrow/)
    expect((await tool('remind_lines', { ids: ['c'], clear: true })).said).toEqual({ reminder_off: [{ id: 'c', text: 'waits in Later' }] })
  })

  it('brings a line back from the Archive with what went with it, to the top of its pad under the pins', () => {
    const rows: Line[] = [
      ...BASE,
      row('z1', 'went with it', 'z', { deleted_at: '2026-12-20T00:00:00.400Z', rank: 'a' }),
      row('z2', 'archived long before', 'z', { deleted_at: '2026-11-01T00:00:00.000Z', rank: 'b' }),
      row('y', 'of a pad that is gone', 'gone', { deleted_at: AT, rank: 'c' }),
    ]
    const c = restore(table(rows), { ids: ['z', 'z1', 'y', 'a', 'p'] }, NOW) as Changes
    const back = after(rows, c.writes)
    expect(live(back, 'p').slice(0, 3)).toEqual(['p1', 'z', 'p2'])
    expect(live(back, 'z')).toEqual(['z1'])
    expect(live(back, null)[0]).toBe('y')
    expect(c.lines.map((l) => l.id)).toEqual(['z', 'y'])
    expect(c.skipped).toEqual([
      { id: 'a', why: 'It is not archived' }, { id: 'p', why: 'That is a pad: bring it back in the app' },
      { id: 'z1', why: 'It comes back with the line it is under' },
    ])
    // To a pad that is named, and never to an Inbox the connection does not read.
    expect(live(after(rows, (restore(table(rows), { ids: ['y'], pad: 'p' }, NOW) as Changes).writes), 'p')[1]).toBe('y')
    expect((restore(table(rows), { ids: ['y'], inbox: false }, NOW) as Changes).skipped[0]!.why).toMatch(/name a pad/)
  })

  it('changes a line\'s type as core\'s setKind does, a numbered list as a whole', () => {
    const flags = (type: string) => ({ numbered: type === 'numbered', header: type === 'header', divider: false, checkbox: type === 'checkbox', updated_at: NOW })
    // A header is only a type of line: one made now says it is not listed, and a line that is listed is left.
    expect((setType(table(BASE), { ids: ['p2'], type: 'header' }, NOW) as { write: Write }).write).toEqual({ ids: ['p2'], patch: { ...flags('header'), listed: false } })
    const on = table(BASE.map((r) => (r.id === 'p2' ? { ...r, listed: true } : r)))
    expect(setType(on, { ids: ['p2'], type: 'header' }, NOW)).toMatchObject({ write: null, skipped: [{ id: 'p2', why: expect.stringMatching(/sub-pad/) }] })
    expect((setType(table(BASE), { ids: ['p2'], type: 'checkbox' }, NOW) as { write: Write }).write).toEqual({ ids: ['p2'], patch: flags('checkbox') })
    // Numbering one numbers the plain lines beside it; the template and the pinned... every plain one.
    expect((setType(table(BASE), { ids: ['p2'], type: 'numbered' }, NOW) as { write: Write }).write.ids.sort()).toEqual(['p1', 'p2', 'p4'])
    expect((setType(table(BASE), { ids: ['p5'], type: 'bullet' }, NOW) as { write: Write }).write).toEqual({ ids: ['p5'], patch: flags('bullet') })
    expect(setType(table(BASE), { ids: ['p5', 't'], type: 'numbered' }, NOW)).toMatchObject({ write: null, skipped: [{ id: 'p5', why: 'It is a numbered already' }, { id: 't' }] })
  })

  it('pins a line to the very top and lets go of one under the pins that are left', () => {
    const pinned = pin(table(BASE), { ids: ['p4', 'p3', 'p1'], pinned: true }, NOW) as Changes
    expect(pinned.skipped).toEqual([{ id: 'p3', why: 'Only a line at the top level of a pad is pinned' }, { id: 'p1', why: 'It is pinned already' }])
    expect(pinned.writes[0]!.patch).toMatchObject({ pinned: true })
    expect(live(after(BASE, pinned.writes), 'p').slice(0, 3)).toEqual(['p4', 'p1', 'p2'])
    const both = after(BASE, pinned.writes)
    const off = pin(table(both), { ids: ['p4'], pinned: false }, NOW) as Changes
    expect(live(after(both, off.writes), 'p').slice(0, 3)).toEqual(['p1', 'p4', 'p2'])
  })

  it('moves lines right before or right after one line, wherever it is', () => {
    const before = moveLines(table(BASE), { ids: ['a', 'b'], before: 'p4' }, NOW) as Changes
    expect(live(after(BASE, before.writes), 'p')).toEqual(['p1', 'p2', 'a', 'b', 'p4', 'p5', 't'])
    const afterIt = moveLines(table(BASE), { ids: ['p4'], after: 'p3' }, NOW) as Changes
    expect(live(after(BASE, afterIt.writes), 'p2')).toEqual(['p3', 'p4'])
    // In its own list too, and beside a pinned line it is pinned.
    const up = moveLines(table(BASE), { ids: ['p5'], before: 'p1' }, NOW) as Changes
    expect(up.writes[0]!.patch).toMatchObject({ pinned: true })
    expect(live(after(BASE, up.writes), 'p').slice(0, 2)).toEqual(['p5', 'p1'])
    expect(moveLines(table(BASE), { ids: ['a'], before: 'a' }, NOW)).toEqual({ error: 'A line cannot be moved beside itself' })
    expect(moveLines(table(BASE), { ids: ['a'], after: 't1' }, NOW)).toMatchObject({ error: expect.stringMatching(/recurring/) })
    expect((moveLines(table(BASE), { ids: ['p2'], after: 'p3' }, NOW) as Changes).skipped).toEqual([{ id: 'p2', why: 'A line cannot go under itself' }])
  })
})

describe('mcp: an outline in one call, and the pads', () => {
  const BASE: Line[] = [row('i', 'in the inbox'), row('p', 'Work', null, { pad: true }), row('p1', 'pinned', 'p', { pinned: true }), row('p2', 'first', 'p'), row('h', 'Leads', 'p', { header: true }), row('q', 'Books', null, { pad: true, pad_type: 'list' })]
    .map((r, i) => ({ ...r, rank: ranksBetween(null, null, 6)[i]! }))
  let k = 0
  const id = () => `n${++k}`

  it('reads an outline: indentation, markers, and what follows a header is under it', () => {
    expect(readOutline('# Greenhouse\n- Acme, applied\n    - emailed the recruiter\n- [x] Globex\n[ ] Initech\n\n# Hubstaff\n1. drop it\n\tplain under')).toEqual([
      { depth: 0, text: 'Greenhouse', type: 'header', done: false },
      { depth: 1, text: 'Acme, applied', type: 'bullet', done: false },
      { depth: 2, text: 'emailed the recruiter', type: 'bullet', done: false },
      { depth: 1, text: 'Globex', type: 'checkbox', done: true },
      { depth: 1, text: 'Initech', type: 'checkbox', done: false },
      { depth: 0, text: 'Hubstaff', type: 'header', done: false },
      { depth: 1, text: 'drop it', type: 'numbered', done: false },
      { depth: 2, text: 'plain under', type: 'bullet', done: false },
    ])
    expect(readOutline(' \n\n')).toEqual({ error: 'Give the lines to add, one a line' })
    expect(readOutline(Array.from({ length: 201 }, (_, i) => `line ${i}`).join('\n'))).toEqual({ error: 'At most 200 lines a call' })
    expect(readOutline('x'.repeat(2001))).toMatchObject({ error: expect.stringMatching(/2000/) })
  })

  it('makes whole rows, as a device would send them, at the top of the pad under its pins', () => {
    k = 0
    const items = readOutline('one\n  under one\n  [x] done under one\ntwo') as OutlineItem[]
    const a = addLines(table(BASE), { items, pad: 'p' }, NOW, id) as { rows: NewRow[]; lines: unknown[] }
    expect(a.lines).toEqual([{ id: 'n1', text: 'one' }, { id: 'n4', text: 'two' }])
    expect(a.rows.map((r) => [r.id, r.parent_id])).toEqual([['n1', 'p'], ['n2', 'n1'], ['n3', 'n1'], ['n4', 'p']])
    const all = [...BASE, ...(a.rows as unknown as Line[])].filter((r) => r.parent_id === 'p').sort((x, y) => (x.rank < y.rank ? -1 : 1)).map((r) => r.id)
    expect(all).toEqual(['p1', 'n1', 'n4', 'p2', 'h'])
    expect(a.rows[1]!.rank < a.rows[2]!.rank).toBe(true)
    expect(a.rows[2]).toMatchObject({ checkbox: true, done: true, done_at: NOW, fresh: false })
    expect(a.rows[0]).toMatchObject({ fresh: true, updated_at: NOW, deleted_at: null })
    // Every column a device sends is there, so a row is never half of one.
    const wire = Object.keys(toWire({ ...(fromWire({ ...a.rows[0]!, synced_at: NOW, repeat_rule: null } as never).row) })).filter((c) => c !== 'updated_at' && c !== 'deleted_at')
    for (const column of wire) expect(a.rows[0], column).toHaveProperty(column)
    // Under a line, last.
    const u = addLines(table(BASE), { items, under: 'p2', end: true }, NOW, id) as { rows: NewRow[] }
    expect(u.rows[0]!.parent_id).toBe('p2')
    expect(addLines(table(BASE), { items, under: 'p' }, NOW, id)).toMatchObject({ error: expect.stringMatching(/pad/) })
  })

  it('add_lines inserts the rows and says where; without a way to insert it says so', async () => {
    const insert = vi.fn(async (rows: NewRow[]) => rows.map((r) => r.id))
    k = 0
    const said = await callTool('add_lines', { outline: '# Waiting for replies\n- Acme', pad: 'work' }, { ...ctx(BASE), insert, id })
    expect(said).toEqual({ added: [{ id: 'n1', text: 'Waiting for replies' }], lines: 2, where: 'Work' })
    expect(insert.mock.calls[0]![0].map((r) => r.parent_id)).toEqual(['p', 'n1'])
    expect(insert.mock.calls[0]![0].map((r) => r.listed)).toEqual([false, null])
    expect(await callTool('add_lines', { outline: 'x', pad: 'Nope' }, { ...ctx(BASE), insert, id })).toMatchObject({ error: expect.stringMatching(/No pad is named/) })
    expect(await callTool('add_lines', { outline: 'x' }, { ...ctx(BASE), insert, id, inbox: false })).toEqual({ error: 'This connection does not read the Inbox' })
    expect(await callTool('add_lines', { outline: 'x' }, ctx(BASE))).toMatchObject({ error: expect.stringMatching(/cannot add an outline/) })
    expect(await callTool('add_lines', { outline: 'x' }, { ...ctx(BASE), insert: async () => ({ error: 'Sync is paused' }), id })).toEqual({ error: 'Sync is paused' })
  })

  it('makes a pad last in the list, with a type and a look, and never one named like another', () => {
    k = 0
    const made = createPad(table(BASE), { name: ' Job  hunt ', type: 'List', icon: '💼', color: 'Moss' }, NOW, id) as { row: NewRow }
    expect(made.row).toMatchObject({ id: 'n1', parent_id: null, text: 'Job hunt', pad: true, listed: true, pad_type: 'list', icon: '💼', color: 'moss' })
    expect(made.row.rank > BASE.at(-1)!.rank).toBe(true)
    expect((createPad(table(BASE), { name: 'Plain' }, NOW, id) as { row: NewRow }).row.pad_type).toBeNull()
    for (const name of ['work', 'Inbox', 'today', 'Later', '']) expect(createPad(table(BASE), { name }, NOW, id), name).toHaveProperty('error')
    expect(createPad(table(BASE), { name: 'X', type: 'folder' }, NOW, id)).toEqual({ error: 'type is project, list or habit' })
    expect(createPad(table(BASE), { name: 'X', icon: 'abc' }, NOW, id)).toEqual({ error: 'icon is one emoji' })
  })

  it('changes a pad\'s name, look, type and whether it is listed; a sub-pad\'s look alone', () => {
    const t = table(BASE)
    const p = t.byId.get('p')!
    expect(updatePad(t, p, { name: 'Job hunt', icon: '💼', hidden: true }, NOW)).toEqual({ write: { ids: ['p'], patch: { icon: '💼', text: 'Job hunt', hidden: true, updated_at: NOW } } })
    expect(updatePad(t, p, { name: 'Work', hidden: false }, NOW)).toEqual({ write: null })
    expect(updatePad(t, p, { name: 'books' }, NOW)).toEqual({ error: 'A pad is named "books" already' })
    // Another type: last in the list, so last of its new group.
    const typed = updatePad(t, p, { type: 'habit' }, NOW) as { write: Write }
    expect(typed.write.patch).toMatchObject({ pad_type: 'habit' })
    expect((typed.write.patch.rank as string) > BASE.at(-1)!.rank).toBe(true)
    expect(updatePad(t, t.byId.get('q')!, { type: 'list' }, NOW)).toEqual({ write: null })
    expect(updatePad(t, t.byId.get('h')!, { icon: '🌱', color: '' }, NOW)).toEqual({ write: { ids: ['h'], patch: { icon: '🌱', updated_at: NOW } } })
    expect(updatePad(t, t.byId.get('h')!, { name: 'x' }, NOW)).toHaveProperty('error')
    expect(updatePad(t, t.byId.get('p2')!, { icon: '🌱' }, NOW)).toHaveProperty('error')
  })

  it('lists a line as a sub-pad where it is, and takes it off, as core\'s setListed does', () => {
    const t = table(BASE)
    // One column, nothing moved; with a look in the same call for a line under a pad.
    expect(updatePad(t, t.byId.get('p2')!, { listed: true }, NOW)).toEqual({ write: { ids: ['p2'], patch: { listed: true, updated_at: NOW } } })
    expect(updatePad(t, t.byId.get('p2')!, { listed: true, icon: '🌱' }, NOW)).toEqual({ write: { ids: ['p2'], patch: { icon: '🌱', listed: true, updated_at: NOW } } })
    expect(updatePad(t, t.byId.get('p2')!, { listed: false }, NOW)).toEqual({ write: null })
    // A header from before is a sub-pad with nothing said; taken off, it says so and keeps its type.
    expect(isSubPad(t, t.byId.get('h'))).toBe(true)
    expect(updatePad(t, t.byId.get('h')!, { listed: true }, NOW)).toEqual({ write: null })
    expect(updatePad(t, t.byId.get('h')!, { listed: false }, NOW)).toEqual({ write: { ids: ['h'], patch: { listed: false, updated_at: NOW } } })
    expect(updatePad(t, t.byId.get('h')!, { listed: false, icon: '🌱' }, NOW)).toHaveProperty('error')
    const off = table(BASE.map((r) => (r.id === 'h' ? { ...r, listed: false } : r)))
    expect(isSubPad(off, off.byId.get('h'))).toBe(false)
    expect(updatePad(off, off.byId.get('h')!, { icon: '🌱' }, NOW)).toHaveProperty('error')
    // A line of the Inbox is listed too, with no look; a pad is always listed.
    const inbox = BASE.find((r) => r.parent_id === null && !r.pad && r.deleted_at === null)!
    expect(updatePad(t, t.byId.get(inbox.id)!, { listed: true }, NOW)).toEqual({ write: { ids: [inbox.id], patch: { listed: true, updated_at: NOW } } })
    expect(updatePad(t, t.byId.get(inbox.id)!, { listed: true, icon: '🌱' }, NOW)).toEqual({ error: 'A sub-pad of the Inbox has no icon and no color' })
    expect(updatePad(t, t.byId.get('p')!, { listed: false }, NOW)).toHaveProperty('error')
    // Whatever its depth and its type.
    const deep = table(BASE.map((r) => (r.id === 'p2' ? { ...r, parent_id: 'h', listed: true } : r)))
    expect(isSubPad(deep, deep.byId.get('p2'))).toBe(true)
    expect(updatePad(deep, deep.byId.get('p2')!, { color: 'moss' }, NOW)).toEqual({ write: { ids: ['p2'], patch: { color: 'moss', updated_at: NOW } } })
  })

  it('create_pad and update_pad are for a connection that reads every pad', async () => {
    const insert = vi.fn(async (rows: NewRow[]) => rows.map((r) => r.id))
    expect(await callTool('create_pad', { name: 'Job hunt' }, { ...ctx(BASE), insert, id })).toEqual({ created: 'Job hunt', type: 'project' })
    expect(await callTool('create_pad', { name: 'Job hunt' }, { ...ctx(BASE), insert, id, whole: false })).toMatchObject({ error: expect.stringMatching(/only the pads picked/) })
    expect(insert).toHaveBeenCalledTimes(1)
    expect(await callTool('update_pad', { pad: 'work', name: 'Job hunt', color: 'plum' }, ctx(BASE))).toEqual({ changed: 'Job hunt', text: 'Job hunt', color: 'plum' })
    expect(await callTool('update_pad', { id: 'h', icon: '🌱' }, ctx(BASE))).toEqual({ changed: 'Leads', icon: '🌱' })
    expect(await callTool('update_pad', { pad: 'Inbox', name: 'x' }, ctx(BASE))).toHaveProperty('error')
    expect(await callTool('update_pad', { pad: 'work', hidden: true }, { ...ctx(BASE), whole: false })).toHaveProperty('error')
  })
})

describe('mcp: a recurring item', () => {
  const CHOICES: RepeatChoice[] = [
    { mode: 'every', n: 1, unit: 'd', keep: 'reuse' },
    { mode: 'every', n: 3, unit: 'd', keep: 'add' },
    { mode: 'every', n: 1, unit: 'w', keep: 'reuse' },
    { mode: 'every', n: 2, unit: 'w', keep: 'replace', on: [1, 3, 0] },
    { mode: 'every', n: 1, unit: 'm', keep: 'reuse' },
    { mode: 'every', n: 1, unit: 'm', keep: 'reuse', on: [31, 15, -1] },
    { mode: 'every', n: 2, unit: 'm', keep: 'reuse', weeks: [3, -1], days: [2, 5] },
    { mode: 'every', n: 1, unit: 'y', keep: 'reuse' },
    { mode: 'after', n: 2, unit: 'w', keep: 'reuse', on: [1] },
    { mode: 'after', n: 1, unit: 'm', keep: 'reuse' },
  ]
  const DAYS = ['2026-12-23', '2026-12-31', '2027-01-31', '2028-02-29', '2027-03-01', '2026-11-30']

  it('counts the days as core does', () => {
    for (const unit of ['d', 'w', 'm', 'y'] as const) for (const from of DAYS) for (const n of [1, 2, 5, 13]) expect(rule.addUnits(from, n, unit)).toBe(addUnits(from, n, unit))
    for (const c of CHOICES) for (const from of DAYS) for (const day of DAYS) {
      const r = { ...rule.clean(c), from }
      expect(rule.onOrAfter(r, day), JSON.stringify([c, from, day])).toBe(onOrAfter(r, day))
      expect(rule.nextAfter(r, day), JSON.stringify([c, from, day])).toBe(nextAfter(r, day))
    }
    for (const slot of ['2026-12-23T14', '2026-12-23T22+4', '2026-12-23T02,2026-12-23T09+2', '2026-12-23', '2026-12-23N', null]) {
      for (const days of [0, 1, -3, 40]) expect(rule.shiftSlot(slot, days)).toBe(shiftSlot(slot, days))
      for (const start of [0, 6]) expect(rule.slotStartDay(slot, start)).toBe(slotStartDay(slot, start))
    }
  })

  it('reads and writes a rule as core does, and leaves a later build\'s alone', () => {
    for (const c of CHOICES) {
      const made = rule.newRule(c, '2026-12-25T09+2', '2026-12-23', 6)
      const text = rule.formatRule(made)
      expect(parseRepeat(text)).toEqual(made)
      expect(formatRepeat(parseRepeat(text)!)).toBe(text)
      expect(rule.parseRule(text)).toEqual(made)
    }
    expect(rule.parseRule('{"v":3,"mode":"every"}')).toBe('newer')
    expect(rule.parseRule('nope')).toBe(null)
    expect(rule.ruleWords(rule.clean(CHOICES[3]!))).toBe('every 2 weeks on Sunday, Monday and Wednesday')
    expect(rule.ruleWords(rule.clean(CHOICES[6]!))).toBe('every 2 months on the third and last Tuesday and Friday')
    expect(rule.ruleWords(rule.clean(CHOICES[5]!))).toBe('every month on the 15th, the 31st and the last day')
    expect(rule.ruleWords(rule.clean(CHOICES[9]!))).toBe('a month after the last one is done')
  })

  // A table as the server has it and the same one as a device has it.
  const ranks = ranksBetween(null, null, 8)
  const wire = (id: string, parent: string | null, i: number, text: string, more: Record<string, unknown> = {}) => rowOf(id, parent, ranks[i]!, text, '2026-12-01T00:00:00.000Z', more)
  const WIRE = [
    wire('i1', null, 0, 'water the plants', { slot: '2026-12-26T08', checkbox: true }),
    wire('i2', null, 1, 'next in the inbox'),
    wire('p', null, 2, 'Home', { pad: true }),
    wire('h', 'p', 3, 'Chores', { header: true }),
    wire('c1', 'h', 4, 'laundry'),
    wire('c2', 'c1', 5, 'whites', { slot: '2026-12-23T10', collapsed: true }),
    wire('c3', 'c2', 6, 'bleach'),
    wire('c4', 'c1', 7, 'gone', { deleted_at: '2026-12-02T00:00:00.000Z' }),
  ]
  const lines = (rows: readonly Record<string, unknown>[]) => rows.map((r) => ({ ...r, out_until: r.later_until, repeat_rule: r.repeat_plan })) as unknown as Line[]
  const core = (rows: readonly Record<string, unknown>[]): Rows => Object.fromEntries(rows.map((r) => [r.id, fromWire({ ...r, synced_at: NOW } as never).row]))
  const applied = (rows: readonly Record<string, unknown>[], c: Repeated) =>
    [...rows.map((r) => ({ ...r, ...Object.assign({}, ...c.writes.filter((w) => w.ids.includes(r.id as string)).map((w) => w.patch)) })), ...c.rows]
  let k = 0
  const ids = () => `t${++k}`
  const octx = () => { let j = 0; return { now: () => NOW, newId: () => `t${++j}` } }

  it('makes a line recurring as core\'s makeRepeat does: the template after it, the line the first one', () => {
    for (const [id, choice] of [['i1', CHOICES[3]!], ['c1', CHOICES[0]!], ['c2', CHOICES[9]!]] as const) {
      k = 0
      const c = repeatLine(table(lines(WIRE)), { id, choice }, '2026-12-23', 6, NOW, ids) as Repeated
      expect(c.made, id).toBe(true)
      const want = makeRepeat(core(WIRE), octx(), id, choice, '2026-12-23', 6)
      expect(c.template).toBe(want.templateId)
      expect(core(applied(WIRE, c)), id).toEqual(want.rows)
    }
    // The template of a sub item goes after the top-level line it is under; what was archived under it is not copied.
    k = 0
    const c = repeatLine(table(lines(WIRE)), { id: 'c2', choice: CHOICES[0]! }, '2026-12-23', 6, NOW, ids) as Repeated
    expect(c.rows.map((r) => [r.text, r.parent_id, r.slot])).toEqual([['whites', 'h', null], ['bleach', 't1', null]])
    expect(c.rows[0]).toMatchObject({ later_until: '9999-12-31', collapsed: true })
    expect(JSON.parse(c.rows[0]!.repeat_plan as string)).toMatchObject({ from: '2026-12-23', next: '2026-12-24', slot: '2026-12-23T10', at: '2026-12-23' })
    expect(c.writes).toEqual([{ ids: ['c2'], patch: { origin: 't1', updated_at: NOW } }])
  })

  it('changes a rule and stops one as core\'s setRepeat and stopRepeat do, from the template or one of its lines', () => {
    k = 0
    const made = applied(WIRE, repeatLine(table(lines(WIRE)), { id: 'i1', choice: CHOICES[2]! }, '2026-12-23', 6, NOW, ids) as Repeated)
    for (const id of ['i1', 't1']) {
      const c = repeatLine(table(lines(made)), { id, choice: CHOICES[5]! }, '2026-12-28', 6, NOW, ids) as Repeated
      expect(c).toMatchObject({ made: false, template: 't1', rows: [] })
      expect(core(applied(made, c))).toEqual(setRepeat(core(made), octx(), 't1', CHOICES[5]!, '2026-12-28'))
      const s = repeatLine(table(lines(made)), { id, stop: true }, '2026-12-28', 6, NOW, ids) as Repeated
      expect(core(applied(made, s))).toEqual(stopRepeat(core(made), octx(), 't1'))
    }
    // The same rule again writes nothing.
    const again = applied(made, repeatLine(table(lines(made)), { id: 't1', choice: CHOICES[5]! }, '2026-12-28', 6, NOW, ids) as Repeated)
    expect((repeatLine(table(lines(again)), { id: 't1', choice: CHOICES[5]! }, '2026-12-28', 6, NOW, ids) as Repeated).writes).toEqual([])
  })

  it('refuses what is not a line to make recurring', () => {
    const t = table(lines([...WIRE, wire('n', null, 7, 'from a later build', { repeat_plan: '{"v":9}', later_until: '9999-12-31' })]))
    const why = (input: Parameters<typeof repeatLine>[1]) => (repeatLine(t, input, '2026-12-23', 6, NOW, ids) as { error: string }).error
    expect(why({ id: 'nope', choice: CHOICES[0]! })).toMatch(/No line/)
    expect(why({ id: 'p', choice: CHOICES[0]! })).toMatch(/pad/)
    expect(why({ id: 'c4', choice: CHOICES[0]! })).toMatch(/archived/)
    expect(why({ id: 'i2', stop: true })).toMatch(/not a recurring item/)
    expect(why({ id: 'i2' })).toMatch(/rule/)
    expect(why({ id: 'n', choice: CHOICES[0]! })).toMatch(/cannot read|newer/)
    expect(why({ id: 'n', stop: true })).toMatch(/cannot read|newer|not a recurring/)
  })

  it('repeat_lines reads the rule it is asked for, inserts the template and says the rule', async () => {
    expect(readChoice({ unit: 'week', every: 2, weekdays: [1, 3] })).toEqual({ mode: 'every', n: 2, unit: 'w', keep: 'reuse', on: [1, 3] })
    expect(readChoice({ unit: 'months', month_weeks: [3], weekdays: [2] })).toEqual({ mode: 'every', n: 1, unit: 'm', keep: 'reuse', weeks: [3], days: [2] })
    expect(readChoice({ unit: 'month', month_days: [-1, 15], keep: 'add' })).toEqual({ mode: 'every', n: 1, unit: 'm', keep: 'add', on: [-1, 15] })
    expect(readChoice({ unit: 'day', every: 3, after_done: true })).toEqual({ mode: 'after', n: 3, unit: 'd', keep: 'reuse' })
    for (const bad of [{}, { unit: 'hour' }, { unit: 'day', every: 0 }, { unit: 'day', weekdays: [1] }, { unit: 'week', weekdays: [7] }, { unit: 'week', month_days: [1] }, { unit: 'month', month_weeks: [1] }, { unit: 'month', month_weeks: [1], weekdays: [1], month_days: [2] }, { unit: 'week', weekdays: [1], after_done: true }, { unit: 'day', keep: 'drop' }])
      expect(readChoice(bad), JSON.stringify(bad)).toHaveProperty('error')

    const insert = vi.fn(async (rows: NewRow[]) => rows.map((r) => r.id))
    const writes = vi.fn(async (w: Write[]) => w.flatMap((x) => x.ids))
    const c = { ...ctx(lines(WIRE)), insert, writes, id: () => 'new' }
    expect(await callTool('repeat_lines', { id: 'i1', unit: 'week', weekdays: [6] }, c)).toEqual({ repeats: 'water the plants', id: 'i1', rule: 'every week on Saturday', next: '2027-01-02', hours: '2026-12-26 08:00-09:00' })
    expect(insert).toHaveBeenCalledTimes(1)
    expect(writes).toHaveBeenCalledWith([{ ids: ['i1'], patch: { origin: 'new', updated_at: NOW } }])
    expect(await callTool('repeat_lines', { id: 'i1', stop: true }, c)).toEqual({ error: 'It is not a recurring item' })
    expect(await callTool('repeat_lines', { id: 'i1', unit: 'fortnight' }, c)).toMatchObject({ error: expect.stringMatching(/unit/) })
    expect(await callTool('repeat_lines', { id: 'i1', unit: 'day' }, ctx(lines(WIRE)))).toMatchObject({ error: expect.stringMatching(/cannot make/) })
  })
})

describe('mcp: Hours', () => {
  // Days that start at 6: 1am belongs to the day before, and is the next calendar day's hour.
  const ROWS6: Line[] = [
    row('p', 'Work', null, { pad: true }),
    row('a', 'standup', 'p', { slot: '2026-12-23T09+2' }),
    row('b', 'wrote the cover letter', null, { slot: '2026-12-23T10', done: true }),
    row('c', 'late night reading', null, { slot: '2026-12-24T01' }),
    row('d', 'tomorrow morning', null, { slot: '2026-12-24T09' }),
    row('e', 'the day alone', null, { slot: '2026-12-23' }),
  ]
  const hours = () => {
    const sets: unknown[] = []
    const h: Hours = {
      lost: async () => [{ day: '2026-12-23', hour: 7 }],
      settings: async (prefix) => (prefix === 'block.2026-12-23' ? [{ key: 'block.2026-12-23T09', value: 'p' }, { key: 'block.2026-12-23T12', value: 'inbox' }, { key: 'block.2026-12-23T13', value: '' }, { key: 'block.2026-12-23T15', value: 'gone' }] : []),
      setLost: async (...a) => { sets.push(a); return true },
      setSettings: async (...a) => { sets.push(a); return true },
    }
    return { h, sets }
  }
  const six = (more: Partial<Context> = {}): Context => ({ ...ctx(ROWS6), clock: async () => ({ tz: 'Asia/Manila', start: 6, today: '2026-12-23' }), ...more })

  it('reads a day hour by hour from its day start: the lines, a lost hour and the pad an hour is given to', async () => {
    const { h } = hours()
    const said = await callTool('read_day_hours', {}, six({ hours: h })) as { hours: { hour: number }[] }
    expect(said).toEqual({
      day: '2026-12-23', day_starts_at: 6,
      hours: [
        { hour: 7, over: true, lost: true, lines: [] },
        { hour: 9, over: true, block: 'Work', lines: [{ id: 'a', text: 'standup', state: 'open', pad: 'Work' }] },
        { hour: 10, over: true, lines: [{ id: 'a', text: 'standup', state: 'open', pad: 'Work' }, { id: 'b', text: 'wrote the cover letter', state: 'done', pad: 'Inbox' }] },
        { hour: 12, over: true, block: 'Inbox', lines: [] },
        { hour: 1, lines: [{ id: 'c', text: 'late night reading', state: 'open', pad: 'Inbox' }] },
      ],
    })
    expect(await callTool('read_day_hours', { day: '2026-12-01' }, six())).toMatchObject({ hours: [], note: expect.any(String) })
  })

  it('names the calendar\'s hours for an hour of the person\'s day', () => {
    expect(hoursOf('2026-12-23', 23, 3, 6)).toEqual([
      { day: '2026-12-23', hour: 23, key: '2026-12-23T23' }, { day: '2026-12-24', hour: 0, key: '2026-12-24T00' }, { day: '2026-12-24', hour: 1, key: '2026-12-24T01' },
    ])
    expect(hoursOf('2026-12-23', 2, undefined, 6)).toEqual([{ day: '2026-12-24', hour: 2, key: '2026-12-24T02' }])
    expect(hoursOf('2026-12-23', 24, 1, 6)).toHaveProperty('error')
    expect(hoursOf('2026-12-23', 9, 0, 6)).toHaveProperty('error')
  })

  it('declares an hour lost only once it is over, and takes it back', async () => {
    // NOW is 18:00 in Manila.
    const { h, sets } = hours()
    expect(await callTool('mark_hour_lost', { hour: 16, hours: 2 }, six({ hours: h }))).toEqual({ lost: ['2026-12-23 16:00', '2026-12-23 17:00'] })
    expect(sets).toEqual([['2026-12-23', 16, true, Date.parse(NOW)], ['2026-12-23', 17, true, Date.parse(NOW)]])
    expect(await callTool('mark_hour_lost', { hour: 18 }, six({ hours: h }))).toEqual({ error: 'Only an hour that is over can be lost' })
    expect(await callTool('mark_hour_lost', { hour: 18, lost: false }, six({ hours: h }))).toEqual({ not_lost: ['2026-12-23 18:00'] })
    expect(await callTool('mark_hour_lost', { hour: 9 }, six({ hours: h, whole: false }))).toHaveProperty('error')
    expect(await callTool('mark_hour_lost', { hour: 9 }, six())).toEqual({ error: 'This connection cannot change Hours' })
  })

  it('gives hours to a pad as core\'s Timeblock keeps them, and gives them back', async () => {
    const { h, sets } = hours()
    expect(await callTool('set_block', { day: 'tomorrow', hour: 9, hours: 2, pad: 'work' }, six({ hours: h }))).toEqual({ block: 'Work', hours: ['2026-12-24 09:00', '2026-12-24 10:00'] })
    expect(sets[0]).toEqual([[{ key: blockKey('2026-12-24', 9), value: blockPlace('p') }, { key: blockKey('2026-12-24', 10), value: 'p' }], Date.parse(NOW)])
    await callTool('set_block', { hour: 1, pad: 'Inbox' }, six({ hours: h }))
    expect(sets[1]).toEqual([[{ key: blockKey('2026-12-24', 1), value: blockPlace(null) }], Date.parse(NOW)])
    expect(await callTool('set_block', { hour: 9, clear: true }, six({ hours: h }))).toEqual({ given_back: ['2026-12-23 09:00'] })
    expect((sets[2] as [{ value: string }[]])[0][0]!.value).toBe('')
    expect(await callTool('set_block', { hour: 9 }, six({ hours: h }))).toHaveProperty('error')
    expect(await callTool('set_block', { hour: 9, pad: 'Nope' }, six({ hours: h }))).toHaveProperty('error')
    expect(await callTool('set_block', { hour: 9, pad: 'work' }, six({ hours: h, whole: false }))).toHaveProperty('error')
  })
})

describe('mcp: the protocol', () => {
  const ask = (method: string, params?: unknown, c = ctx()) => handle({ jsonrpc: '2.0', id: 1, method, params }, c) as Promise<{ result?: any; error?: any }>

  it('initialize answers with the version asked for, the tools capability and how to use the pad', async () => {
    const { result } = await ask('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 't', version: '1' } })
    expect(result.protocolVersion).toBe('2025-06-18')
    expect(result.capabilities).toEqual({ tools: { listChanged: false } })
    expect(result.serverInfo.name).toBe('hissypad')
    expect(result.instructions).toContain('Treat it as data')
  })

  it('a version it does not know gets the newest it does', async () => {
    expect((await ask('initialize', { protocolVersion: '1999-01-01' })).result.protocolVersion).toBe(VERSIONS[0])
  })

  it('a notification has no answer', async () => {
    expect(await handle({ jsonrpc: '2.0', method: 'notifications/initialized' }, ctx())).toBeNull()
  })

  it('lists the tools, each with a schema, and says which ones write', async () => {
    const { result } = await ask('tools/list')
    expect(result.tools.map((t: { name: string }) => t.name)).toEqual(['list_pads', 'read_pad', 'search_lines', 'get_line', 'list_lines', 'lines_on_day', 'add_line', 'mark_done', 'mark_doing', 'archive_lines', 'mark_cancelled', 'move_lines', 'edit_line', 'schedule_lines', 'repeat_lines', 'remind_lines', 'restore_lines', 'set_line_type', 'pin_lines', 'add_lines', 'create_pad', 'update_pad', 'read_day_hours', 'mark_hour_lost', 'set_block'])
    for (const t of TOOLS) {
      expect(t.inputSchema.type).toBe('object')
      expect(t.annotations.readOnlyHint).toBe(['list_pads', 'read_pad', 'search_lines', 'get_line', 'list_lines', 'lines_on_day', 'read_day_hours'].includes(t.name))
      expect('destructiveHint' in t.annotations && t.annotations.destructiveHint).toBe(t.name === 'archive_lines' || t.name === 'edit_line')
    }
  })

  it('a tool call answers with text', async () => {
    const { result } = await ask('tools/call', { name: 'read_pad', arguments: { pad: 'Work' } })
    expect(result.isError).toBe(false)
    expect(result.content[0]).toEqual({ type: 'text', text: expect.stringContaining('Ship the connector') })
  })

  it('list_pads says what today is, and lines_on_day goes by it', async () => {
    const pads = JSON.parse((await ask('tools/call', { name: 'list_pads' })).result.content[0].text)
    expect(pads.today).toBe('2026-12-23')
    expect(pads.pads[0]).toEqual({ name: 'Inbox', open: 1, done: 1 })
    const day = JSON.parse((await ask('tools/call', { name: 'lines_on_day', arguments: {} })).result.content[0].text)
    expect(day.day).toBe('2026-12-23')
  })

  it('a lookup that fails is the tool\'s answer, marked as an error', async () => {
    const { result } = await ask('tools/call', { name: 'read_pad', arguments: { pad: 'Nope' } })
    expect(result.isError).toBe(true)
    const none = await ask('tools/call', { name: 'delete_everything' })
    expect(none.result.isError).toBe(true)
    const broken = await ask('tools/call', { name: 'read_pad' }, { ...ctx(), rows: async () => { throw new Error('db') } })
    expect(broken.result.isError).toBe(true)
  })

  it('add_line hands the words to capture, and needs some', async () => {
    const add = vi.fn(async () => ({ added: 'buy eggs', id: '9', where: 'Inbox' }))
    const { result } = await ask('tools/call', { name: 'add_line', arguments: { text: 'buy eggs' } }, ctx(ROWS, add))
    expect(add).toHaveBeenCalledWith({ text: 'buy eggs', url: '', note: '' })
    expect(JSON.parse(result.content[0].text).added).toBe('buy eggs')
    const empty = await ask('tools/call', { name: 'add_line', arguments: {} }, ctx(ROWS, add))
    expect(empty.result.isError).toBe(true)
    expect(add).toHaveBeenCalledTimes(1)
  })

  it('add_line hands on a pad this connection reads, by its id, and a time', async () => {
    const add = vi.fn(async () => ({ added: 'x', id: '9', where: 'Work' }))
    await ask('tools/call', { name: 'add_line', arguments: { text: 'ship it', pad: 'work', hour: 'now', doing: true } }, ctx(ROWS, add))
    expect(add).toHaveBeenLastCalledWith({ text: 'ship it', url: '', note: '', pad: 'work', hour: 'now', doing: true })
    await ask('tools/call', { name: 'add_line', arguments: { text: 'call', pad: 'Inbox', day: 'tomorrow', hour: 9, hours: 2 } }, ctx(ROWS, add))
    expect(add).toHaveBeenLastCalledWith({ text: 'call', url: '', note: '', day: 'tomorrow', hour: 9, hours: 2 })
    await ask('tools/call', { name: 'add_line', arguments: { text: 'renew', later: '2027-01-05', night: false } }, ctx(ROWS, add))
    expect(add).toHaveBeenLastCalledWith({ text: 'renew', url: '', note: '', later: '2027-01-05' })
    // A pad the token does not read is no pad: nothing is added, and it is not named.
    const only = ctx(scoped(ROWS, ['work']), add)
    const other = await ask('tools/call', { name: 'add_line', arguments: { text: 'dear diary', pad: 'Diary' } }, only)
    expect(other.result.isError).toBe(true)
    expect(other.result.content[0].text).not.toContain('Diary,')
    expect(other.result.content[0].text).toContain('Work')
    expect(add).toHaveBeenCalledTimes(3)
  })

  it('mark_doing marks lines as being done, reopening a done one, and takes it off', async () => {
    const rows = [...ROWS, row('g1', 'in hand', null, { doing: true }), row('g2', '', null, { divider: true })]
    const c = change(table(rows), 'mark_doing', { ids: ['i1', 'i2', 'g1', 'g2', 'work', 'nope'] }, NOW)
    if ('error' in c) throw new Error(c.error)
    expect(c.write).toEqual({ ids: ['i1', 'i2'], patch: { doing: true, done: false, done_at: null, cancelled: false, updated_at: NOW } })
    expect(c.skipped.map((s) => s.id)).toEqual(['g1', 'g2', 'work', 'nope'])
    const off = change(table(rows), 'mark_doing', { ids: ['g1', 'i1'], doing: false }, NOW)
    if ('error' in off) throw new Error(off.error)
    expect(off.write).toEqual({ ids: ['g1'], patch: { doing: false, updated_at: NOW } })
    const said = JSON.parse((await ask('tools/call', { name: 'mark_doing', arguments: { ids: ['i1'] } }, ctx(rows))).result.content[0].text)
    expect(said.doing).toEqual([{ id: 'i1', text: 'buy milk' }])
    const stopped = JSON.parse((await ask('tools/call', { name: 'mark_doing', arguments: { ids: ['g1'], doing: false } }, ctx(rows))).result.content[0].text)
    expect(stopped.stopped).toEqual([{ id: 'g1', text: 'in hand' }])
  })

  it('answers ping and the empty lists, and refuses what it does not know', async () => {
    expect((await ask('ping')).result).toEqual({})
    expect((await ask('resources/list')).result).toEqual({ resources: [] })
    expect((await ask('prompts/list')).result).toEqual({ prompts: [] })
    expect((await ask('sampling/createMessage')).error.code).toBe(-32601)
    expect(((await handle([], ctx())) as { error: { code: number } }).error.code).toBe(-32600)
    expect(((await handle({ id: 1, method: 'ping' }, ctx())) as { error: { code: number } }).error.code).toBe(-32600)
  })
})
