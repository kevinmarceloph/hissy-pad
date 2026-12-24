import { describe, expect, it, vi } from 'vitest'
import { between, ranksBetween } from '@hissypad/core'
import { table, type Line } from '../../../supabase/functions/telegram/lines'
import { bearerOf, callTool, cancel, change, edit, handle, moveLines, under, INBOX, MAX_CHANGE, outline, scoped, TOOLS, VERSIONS, type Context, type Write } from '../../../supabase/functions/mcp/shape'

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
    expect(result.tools.map((t: { name: string }) => t.name)).toEqual(['list_pads', 'read_pad', 'search_lines', 'get_line', 'list_lines', 'lines_on_day', 'add_line', 'mark_done', 'mark_doing', 'archive_lines', 'mark_cancelled', 'move_lines', 'edit_line'])
    for (const t of TOOLS) {
      expect(t.inputSchema.type).toBe('object')
      expect(t.annotations.readOnlyHint).toBe(!['add_line', 'mark_done', 'mark_doing', 'archive_lines', 'mark_cancelled', 'move_lines', 'edit_line'].includes(t.name))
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
