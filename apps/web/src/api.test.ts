import { describe, expect, it, vi } from 'vitest'
import { table, type Line } from '../../../supabase/functions/telegram/lines'
import { INBOX, scoped, type Write } from '../../../supabase/functions/mcp/shape'
import { answer, PAGE, partsOf, type ApiLine, type Context } from '../../../supabase/functions/api/shape'

// The API (supabase/functions/api) runs on Deno and has no test runner of its own, so its
// pure half is tested from here, like the connector's.
const NOW = '2026-12-24T01:00:00.000Z'
let n = 0
const row = (id: string, text: string, parent: string | null = null, more: Partial<Line> = {}): Line =>
  ({ id, parent_id: parent, rank: String(n++).padStart(6, '0'), text, done: false, deleted_at: null, ...more })

const LONG = 'x'.repeat(900)
const ROWS: Line[] = [
  row('i1', 'buy milk'),
  row('watch', 'Watch', null, { pad: true }),
  row('w1', 'Folder', 'watch'),
  row('w2', `A video ${LONG}`, 'w1', { slot: '2026-12-24T14+2' }),
  row('w3', 'seen it', 'w1', { done: true, done_at: '2026-12-20T00:00:00Z' }),
  row('w4', 'under a done one', 'w3'),
  row('w5', 'put away', 'watch', { deleted_at: '2026-12-01T00:00:00Z' }),
  row('w6', 'under one put away', 'w5'),
  row('w7', 'every week', 'watch', { repeat_rule: '{}', out_until: '9999-12-31' }),
  row('w8', '', 'watch'),
  row('diary', 'Diary', null, { pad: true }),
  row('d1', 'a private thought', 'diary'),
  row('later', 'Later', null, { pad: true }),
]

function ctx(pads: string[] | null = null, rows = ROWS) {
  return {
    who: { label: 'take-five', pads },
    rows: async () => table(scoped(rows, pads)),
    clock: async () => ({ tz: 'Asia/Manila', start: 0, today: '2026-12-24' }),
    add: vi.fn(async () => ({ status: 201, body: { id: 'new', text: 'x', duplicate: false } })),
    write: vi.fn(async (w: Write): Promise<string[] | { error: string }> => w.ids),
    end: vi.fn(async () => {}),
    now: () => NOW,
  } satisfies Context
}
const ask = async (method: string, path: string, c: Context = ctx(), body: unknown = null) => {
  const u = new URL(`https://x/api${path}`)
  // deno-lint-ignore no-explicit-any
  return await answer({ method, path: u.pathname, query: u.searchParams, body: async () => body }, c) as { status: number; body: any }
}
const ids = (r: { body: { lines: ApiLine[] } }) => r.body.lines.map((l) => l.id)

describe('api: addresses', () => {
  it('reads the path with or without the platform\'s part in front', () => {
    expect(partsOf('/functions/v1/api/v1/pads/')).toEqual(['pads'])
    expect(partsOf('/api/v1/lines/a')).toEqual(['lines', 'a'])
    expect(partsOf('/api/pads')).toBeNull()
  })
  it('says no to what is not there and to a wrong method', async () => {
    expect((await ask('GET', '/v1/nope')).status).toBe(404)
    expect((await ask('GET', '/v2/pads')).status).toBe(404)
    expect((await ask('POST', '/v1/pads')).status).toBe(405)
    expect((await ask('DELETE', '/v1/lines/i1')).status).toBe(405)
  })
})

describe('api: reads', () => {
  it('lists the pads the token names, never one kept out of sight', async () => {
    expect((await ask('GET', '/v1/pads')).body).toEqual({ pads: [{ id: INBOX, name: 'Inbox' }, { id: 'watch', name: 'Watch' }, { id: 'diary', name: 'Diary' }], today: '2026-12-24', time_zone: 'Asia/Manila' })
    expect((await ask('GET', '/v1/pads', ctx(['watch']))).body.pads).toEqual([{ id: 'watch', name: 'Watch' }])
  })

  it('gives a pad\'s open lines flat, at every depth, whole', async () => {
    const r = await ask('GET', '/v1/pads/watch/lines')
    expect(ids(r)).toEqual(['w1', 'w2', 'w4', 'w7'])
    expect(r.body).toMatchObject({ total: 4, next_cursor: null })
    expect(r.body.lines[1]).toEqual({
      id: 'w2', pad_id: 'watch', parent_id: 'w1', text: `A video ${LONG}`, state: 'open', kind: 'line', pinned: false,
      recurring: false, scheduled: '2026-12-24 14:00-16:00', later_until: null, done_at: null, archived: false,
    })
    expect(r.body.lines[0].parent_id).toBeNull()
    expect(r.body.lines[3]).toMatchObject({ recurring: true, later_until: null })
    expect(ids(await ask('GET', '/v1/pads/watch/lines?state=done'))).toEqual(['w3'])
    expect(ids(await ask('GET', `/v1/pads/${INBOX}/lines`))).toEqual(['i1'])
    expect((await ask('GET', '/v1/pads/watch/lines?state=odd')).status).toBe(400)
  })

  it('pages a long pad, each line once', async () => {
    const many = [row('p', 'Big', null, { pad: true }), ...Array.from({ length: PAGE * 2 + 5 }, (_, i) => row(`b${i}`, `line ${i}`, 'p'))]
    const seen: string[] = []
    let cursor: string | null = ''
    for (let k = 0; cursor !== null && k < 9; k++) {
      const r = await ask('GET', `/v1/pads/p/lines?cursor=${cursor}`, ctx(null, many))
      seen.push(...ids(r))
      cursor = r.body.next_cursor
    }
    expect(seen).toHaveLength(PAGE * 2 + 5)
    expect(new Set(seen).size).toBe(seen.length)
  })

  it('finds lines by id in any state, and by words', async () => {
    const r = await ask('GET', '/v1/lines?ids=w3,w5,gone,watch')
    expect(r.body.lines.map((l: ApiLine) => [l.id, l.state, l.archived])).toEqual([['w3', 'done', false], ['w5', 'open', true]])
    const q = await ask('GET', '/v1/lines?q=video')
    expect(q.body.lines[0]).toMatchObject({ id: 'w2', pad: 'Watch', under: ['Folder'], text: `A video ${LONG}` })
    expect((await ask('GET', '/v1/lines')).status).toBe(400)
    expect((await ask('GET', `/v1/lines?ids=${Array.from({ length: 51 }, (_, i) => i).join()}`)).status).toBe(400)
  })

  it('a pad the token does not name is nowhere', async () => {
    const c = ctx(['watch'])
    expect((await ask('GET', '/v1/pads/diary/lines', c)).status).toBe(404)
    expect((await ask('GET', `/v1/pads/${INBOX}/lines`, c)).status).toBe(404)
    expect((await ask('GET', '/v1/lines/d1', c)).status).toBe(404)
    expect((await ask('GET', '/v1/lines?ids=d1,i1', c)).body.lines).toEqual([])
    expect((await ask('GET', '/v1/lines?q=private', c)).body.lines).toEqual([])
    expect((await ask('PATCH', '/v1/lines/d1', c, { state: 'done' })).status).toBe(404)
    expect(c.write).not.toHaveBeenCalled()
  })
})

describe('api: writes', () => {
  it('crosses out, reopens and archives, answering with the line as it is now', async () => {
    const c = ctx()
    expect(await ask('PATCH', '/v1/lines/w2', c, { state: 'done' })).toMatchObject({ status: 200, body: { line: { id: 'w2', state: 'done', done_at: NOW } } })
    expect(c.write).toHaveBeenLastCalledWith({ ids: ['w2'], patch: { done: true, done_at: NOW, doing: false, cancelled: false, updated_at: NOW } })
    expect((await ask('PATCH', '/v1/lines/w3', c, { state: 'open' })).body.line).toMatchObject({ state: 'open', done_at: null })
    expect((await ask('PATCH', '/v1/lines/w1', c, { archived: true })).body.line).toMatchObject({ archived: true })
    expect(c.write.mock.lastCall![0]).toMatchObject({ ids: ['w1', 'w2', 'w3', 'w4'], patch: { trashed: false } })
  })

  it('asked for what is so already, it writes nothing and says yes', async () => {
    const c = ctx()
    expect((await ask('PATCH', '/v1/lines/w3', c, { state: 'done' })).status).toBe(200)
    expect((await ask('PATCH', '/v1/lines/w5', c, { archived: true })).status).toBe(200)
    expect(c.write).not.toHaveBeenCalled()
  })

  it('moves a line to the top of another pad, with a day and what is under it kept', async () => {
    const c = ctx(null, [...ROWS, row('d2', 'pinned', 'diary', { pinned: true })].map((r) => (r.id === 'd2' ? { ...r, rank: 'a0' } : r.id === 'd1' ? { ...r, rank: 'a1' } : r)))
    expect((await ask('PATCH', '/v1/lines/w2', c, { pad_id: 'diary' })).body.line).toMatchObject({ id: 'w2', pad_id: 'diary', parent_id: null, scheduled: '2026-12-24 14:00-16:00' })
    const { ids: moved, patch } = c.write.mock.lastCall![0]
    expect(moved).toEqual(['w2'])
    expect(patch).toEqual({ parent_id: 'diary', rank: expect.any(String), updated_at: NOW })
    expect('a0' < (patch.rank as string) && (patch.rank as string) < 'a1').toBe(true)
    expect((await ask('PATCH', '/v1/lines/d2', c, { pad_id: INBOX })).body.line).toMatchObject({ pad_id: INBOX, parent_id: null, pinned: true })
    expect(c.write.mock.lastCall![0].patch).toMatchObject({ parent_id: null })
    // Under a line, for an undo: no pin there.
    expect((await ask('PATCH', '/v1/lines/d2', c, { pad_id: 'watch', parent_id: 'w1' })).body.line).toMatchObject({ pad_id: 'watch', parent_id: 'w1', pinned: false })
  })

  it('does not move what is there already, or where it cannot go', async () => {
    const c = ctx()
    const to = async (id: string, body: unknown, x: Context = c) => (await ask('PATCH', `/v1/lines/${id}`, x, body)).status
    expect(await to('w1', { pad_id: 'watch' })).toBe(200)
    expect(await to('w2', { pad_id: 'watch', parent_id: 'w1' })).toBe(200)
    expect(await to('w1', { pad_id: 'nope' })).toBe(404)
    expect(await to('w1', { pad_id: 'later' })).toBe(404)                       // a pad row of before
    expect(await to('w1', { pad_id: 'diary' }, ctx(['watch']))).toBe(404)       // a pad the token does not name
    expect(await to('w1', { pad_id: INBOX }, ctx(['watch']))).toBe(404)
    expect(await to('d1', { pad_id: 'watch' }, ctx(['watch']))).toBe(404)
    expect(await to('i1', { pad_id: 'diary', parent_id: 'w1' })).toBe(404)      // not a line of that pad
    expect(await to('w1', { pad_id: 'watch', parent_id: 'w4' })).toBe(409)      // under itself
    expect(await to('i1', { pad_id: 'watch', parent_id: 'w6' })).toBe(409)      // under one put away
    expect(await to('i1', { pad_id: 'watch', parent_id: 'w7' })).toBe(409)      // under a recurring item
    expect(await to('w7', { pad_id: 'diary' })).toBe(409)
    expect(await to('w5', { pad_id: 'diary' })).toBe(409)
    expect(c.write).not.toHaveBeenCalled()
  })

  it('takes nothing but those changes', async () => {
    const c = ctx()
    for (const b of [null, {}, [], { text: 'new words' }, { state: 'doing' }, { archived: false }, { state: 'done', text: 'x' }, { state: 'done', archived: true }, { pad_id: 1 }, { parent_id: 'w1' }, { pad_id: 'diary', state: 'done' }, { pad_id: 'diary', parent_id: 1 }]) {
      expect((await ask('PATCH', '/v1/lines/w2', c, b)).status, JSON.stringify(b)).toBe(400)
    }
    expect((await ask('PATCH', '/v1/lines/watch', c, { archived: true })).status).toBe(404) // a pad is no line
    expect((await ask('PATCH', '/v1/lines/w7', c, { state: 'done' })).status).toBe(409)      // a recurring item
    expect((await ask('PATCH', '/v1/lines/w5', c, { state: 'done' })).status).toBe(409)      // archived
    expect(c.write).not.toHaveBeenCalled()
  })

  it('says when sync is paused, and when a device was later', async () => {
    const c = ctx()
    c.write.mockResolvedValueOnce({ error: 'Sync is paused' })
    expect((await ask('PATCH', '/v1/lines/w2', c, { state: 'done' })).status).toBe(402)
    c.write.mockResolvedValueOnce([])
    expect((await ask('PATCH', '/v1/lines/w2', c, { state: 'done' })).status).toBe(409)
  })

  it('adds a line through capture, and ends its own connection', async () => {
    const c = ctx()
    expect((await ask('POST', '/v1/lines', c, { text: 'a thought', more: 1 })).status).toBe(201)
    expect(c.add).toHaveBeenCalledWith({ text: 'a thought', url: '', note: '' })
    expect((await ask('POST', '/v1/lines', c, { note: 'alone' })).status).toBe(400)
    expect((await ask('GET', '/v1/connection', ctx(['watch']))).body).toEqual({ name: 'take-five', pads: 'picked', today: '2026-12-24', time_zone: 'Asia/Manila' })
    expect((await ask('DELETE', '/v1/connection', c)).body).toEqual({ ended: true })
    expect(c.end).toHaveBeenCalledOnce()
  })
})

// Every tool of the connector over plain HTTP (Kevin, 2026-12-29).
describe('api: the tools', () => {
  const tools = (pads: string[] | null = null): Context => {
    const c = ctx(pads)
    return { ...c, tools: { rows: c.rows, clock: c.clock, add: async () => ({}), write: async (w: Write) => w.ids, writes: async (w: Write[]) => w.flatMap((x) => x.ids), now: () => NOW, whole: !pads, inbox: !pads || pads.includes(INBOX) } }
  }

  it('lists them with their input, and says which ones write', async () => {
    const { status, body } = await ask('GET', '/v1/tools', tools())
    expect(status).toBe(200)
    const byName = Object.fromEntries(body.tools.map((t: { name: string }) => [t.name, t]))
    expect(byName.schedule_lines).toMatchObject({ writes: true, input: { type: 'object', required: ['ids'] } })
    expect(byName.read_pad.writes).toBe(false)
    expect((await ask('POST', '/v1/tools', tools())).status).toBe(405)
  })

  it('calls one by its name with its input as the body, and answers with what the tool says', async () => {
    const read = await ask('POST', '/v1/tools/read_pad', tools(), { pad: 'Watch' })
    expect(read.status).toBe(200)
    expect(read.body.text).toMatch(/^# Watch\n/)
    const done = await ask('POST', '/v1/tools/schedule_lines', tools(), { ids: ['i1'], day: 'tomorrow' })
    expect(done).toEqual({ status: 200, body: { scheduled: [{ id: 'i1', text: 'buy milk' }], when: '2026-12-25' } })
  })

  it('a tool that refuses is a 400 with its words, an unknown one a 404, and a pad not picked is no pad', async () => {
    expect(await ask('POST', '/v1/tools/schedule_lines', tools(), { ids: ['i1'] })).toMatchObject({ status: 400, body: { error: expect.stringMatching(/Give a day/) } })
    expect((await ask('POST', '/v1/tools/delete_everything', tools(), {})).status).toBe(404)
    expect((await ask('POST', '/v1/tools/read_pad', tools(), null)).status).toBe(400)
    expect((await ask('GET', '/v1/tools/read_pad', tools())).status).toBe(405)
    expect((await ask('POST', '/v1/tools/read_pad', tools(['watch']), { pad: 'Diary' })).status).toBe(400)
    expect((await ask('POST', '/v1/tools/create_pad', tools(['watch']), { name: 'New' })).body.error).toMatch(/only the pads picked/)
    expect((await ask('POST', '/v1/tools/read_pad', ctx(), {})).status).toBe(501)
  })
})
