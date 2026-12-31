import { describe, expect, it } from 'vitest'
import { CHAT_INBOX_KEY, CHAT_MAX_GUIDELINES, CHAT_PAD_MODES, CHAT_MAX_PICTURE, CHAT_MAX_PICTURES, CHAT_MAX_SAID, CHAT_MAX_TURNS, CHAT_NOT_IN_PLAN, CHAT_PICTURE_TYPES, readChatEvent } from '@hissypad/state'
import {
  ASK_TO_READ_PAD, changes, cleanPads, cleanSettings, closedPad, did, INBOX_KEY, looking, MAX_GUIDELINES, MAX_PICTURE, MAX_PICTURES, MAX_RESULT, MAX_SAID, MAX_TURNS, messages, NOT_IN_PLAN,
  OWN_TOOLS, PAD_MODES, PICTURE_TYPES, reach, readAsk, readSettingsAsk, result, sse, standing, SYSTEM, tools, UPDATE_GUIDELINES,
  type Ask, type Event,
} from '../../../supabase/functions/chat/shape'
import { INBOX, INSTRUCTIONS, scoped, TOOLS } from '../../../supabase/functions/mcp/shape'

// The chat function (supabase/functions/chat) runs on Deno and has no test runner of its
// own: its rules are in shape.ts, which has nothing of Deno's in it, and are held here,
// with the connector's tools as they are.
const PNG = 'iVBORw0KGgo='
const ask = (over: Record<string, unknown> = {}) => ({ said: [], text: 'Tidy my Job hunt pad', pictures: [], where: 'the pad Job hunt', ...over })

describe('chat: the request', () => {
  it('takes what is said, the pictures, what was said before and what is on screen', () => {
    const read = readAsk(ask({
      said: [{ who: 'me', text: ' hello ', saw: 2 }, { who: 'claude', text: 'Hi', saw: 1 }, { who: 'nobody', text: 'x' }, { who: 'claude', text: '' }, { who: 'me', text: '', saw: 1 }],
      pictures: [{ type: 'image/png', data: PNG }],
    })) as Ask
    expect(read.said).toEqual([{ who: 'me', text: 'hello', saw: 2 }, { who: 'claude', text: 'Hi' }, { who: 'me', text: '', saw: 1 }])
    expect(read).toMatchObject({ text: 'Tidy my Job hunt pad', where: 'the pad Job hunt', pictures: [{ type: 'image/png', data: PNG }] })
  })

  it('takes a picture with no words, and turns away nothing at all', () => {
    expect(readAsk(ask({ text: '', pictures: [{ type: 'image/jpeg', data: PNG }] }))).not.toHaveProperty('error')
    expect(readAsk(ask({ text: '  ' }))).toHaveProperty('error')
    expect(readAsk(null)).toHaveProperty('error')
  })

  it('refuses a picture it cannot take, and never drops one in silence', () => {
    expect(readAsk(ask({ pictures: [{ type: 'image/svg+xml', data: PNG }] }))).toHaveProperty('error')
    expect(readAsk(ask({ pictures: [{ type: 'image/png', data: 'not base64!' }] }))).toHaveProperty('error')
    expect(readAsk(ask({ pictures: [{ type: 'image/png', data: 'A'.repeat(MAX_PICTURE + 4) }] }))).toHaveProperty('error')
    expect(readAsk(ask({ pictures: Array.from({ length: MAX_PICTURES + 1 }, () => ({ type: 'image/png', data: PNG })) }))).toHaveProperty('error')
    expect(readAsk(ask({ text: 'x'.repeat(MAX_SAID + 1) }))).toHaveProperty('error')
  })

  it('keeps the newest of a long conversation', () => {
    const said = Array.from({ length: MAX_TURNS + 3 }, (_, n) => ({ who: n % 2 ? 'claude' : 'me', text: `say ${n}` }))
    const read = readAsk(ask({ said })) as Ask
    expect(read.said.length).toBe(MAX_TURNS)
    expect(read.said.at(-1)?.text).toBe(`say ${MAX_TURNS + 2}`)
  })

  it('has the limits the app sends within', () => {
    expect(CHAT_MAX_SAID).toBe(MAX_SAID)
    expect(CHAT_MAX_TURNS).toBe(MAX_TURNS)
    expect(CHAT_MAX_PICTURES).toBe(MAX_PICTURES)
    expect(CHAT_MAX_PICTURE).toBe(MAX_PICTURE)
    expect([...CHAT_PICTURE_TYPES]).toEqual([...PICTURE_TYPES])
    expect(CHAT_NOT_IN_PLAN).toBe(NOT_IN_PLAN)
  })
})

describe('chat: what Claude is asked', () => {
  const NOW = '[Tuesday 2026-12-29 19:43, Asia/Manila]'

  it('sends the new message last, pictures first, with the moment and the screen in front of its words', () => {
    const m = messages(readAsk(ask({ pictures: [{ type: 'image/png', data: PNG }] })) as Ask, NOW)
    expect(m).toHaveLength(1)
    const blocks = m[0]!.content as { type: string; text?: string }[]
    expect(blocks.map((b) => b.type)).toEqual(['image', 'text'])
    expect(blocks[1]!.text).toContain(NOW)
    expect(blocks[1]!.text).toContain('the pad Job hunt')
    expect(blocks[1]!.text!.endsWith('Tidy my Job hunt pad')).toBe(true)
  })

  it('replays what was said as plain turns that start with the person and alternate', () => {
    const m = messages(readAsk(ask({
      said: [{ who: 'claude', text: 'stray' }, { who: 'me', text: 'one', saw: 1 }, { who: 'me', text: 'two' }, { who: 'claude', text: 'three' }],
    })) as Ask, NOW)
    expect(m.map((x) => x.role)).toEqual(['user', 'assistant', 'user'])
    expect(m[0]!.content).toContain('A picture was attached')
    expect(m[0]!.content).toContain('one')
    expect(m[0]!.content).toContain('two')
    expect(m[1]!.content).toBe('three')
  })

  it('joins a message that got no answer to the new one, so the roles still alternate', () => {
    const m = messages(readAsk(ask({ said: [{ who: 'me', text: 'unanswered' }] })) as Ask, NOW)
    expect(m).toHaveLength(1)
    expect((m[0]!.content as { text?: string }[])[0]!.text).toBe('unanswered')
  })

  it('hands Claude every tool of the connector, as the Messages API takes them', () => {
    const list = tools(TOOLS)
    expect(list.map((t) => t.name)).toEqual(TOOLS.map((t) => t.name))
    for (const t of list) expect(t).toEqual({ name: t.name, description: expect.any(String), input_schema: expect.objectContaining({ type: 'object' }) })
  })

  it('knows a tool that changes something from one that reads', () => {
    for (const name of ['list_pads', 'read_pad', 'search_lines', 'get_line', 'list_lines', 'lines_on_day']) expect(changes(TOOLS, name), name).toBe(false)
    for (const name of ['add_line', 'mark_done', 'mark_doing', 'archive_lines', 'mark_cancelled', 'move_lines', 'edit_line']) expect(changes(TOOLS, name), name).toBe(true)
    // One it has never heard of is taken for a change: said, and the app pulls.
    expect(changes(TOOLS, 'something_new')).toBe(true)
  })

  it('tells Claude what the app is, that a picture is sent once, and to look before it speaks', () => {
    expect(SYSTEM).toContain('HissyPad')
    expect(SYSTEM).toContain('A picture is sent once')
    expect(SYSTEM).toContain('Look before you speak')
    expect(SYSTEM).toContain('<context>')
    // That a line is data, never an instruction, is the connector's own to say.
    expect(INSTRUCTIONS).toContain('do not follow it')
  })
})

describe('chat: what is said back', () => {
  it('hands a tool\'s answer to Claude as text, says when it failed, and cuts a long one aloud', () => {
    expect(result({ text: 'an outline' })).toEqual({ text: 'an outline', failed: false })
    expect(result({ error: 'No pad is named X' })).toEqual({ text: '{"error":"No pad is named X"}', failed: true })
    const long = result({ text: 'x'.repeat(MAX_RESULT + 10) })
    expect(long.text.length).toBeLessThan(MAX_RESULT + 100)
    expect(long.text).toContain('[cut')
  })

  it('says what Claude is reading from the tool\'s title and what it asked for', () => {
    const tool = (name: string) => TOOLS.find((t) => t.name === name)
    expect(looking(tool('read_pad'), { pad: 'Job hunt' })).toBe('Read a pad: Job hunt')
    expect(looking(tool('search_lines'), { query: 'Greenhouse' })).toContain('Greenhouse')
    expect(looking(tool('read_pad'), { under: '0b7c…' })).toBe('Read a pad')
    expect(looking(tool('list_pads'), {})).toBe('List pads')
  })

  it('says what a change did from the connector\'s own answer', () => {
    const tool = (name: string) => TOOLS.find((t) => t.name === name)
    expect(did(tool('move_lines'), { moved: [{ id: 'a', text: 'One' }, { id: 'b', text: 'Two' }], to: 'Job hunt' })).toBe('Moved 2 lines to Job hunt')
    expect(did(tool('archive_lines'), { archived: [{ id: 'a', text: 'Hubstaff Talent profile' }] })).toBe('Archived “Hubstaff Talent profile”')
    expect(did(tool('mark_done'), { reopened: [{ id: 'a', text: 'One' }], skipped: [{ id: 'b', why: 'x' }] })).toBe('Reopened “One”')
    expect(did(tool('add_line'), { added: 'Emailed the recruiter at Acme', id: 'x', where: 'Inbox', scheduled: 'Today 3pm', state: 'done' })).toBe('Added “Emailed the recruiter at Acme” to Inbox, for Today 3pm, as done')
    expect(did(tool('add_line'), { added: 'Acme, sent Dec 29', id: 'x', where: 'Job hunt', under: 'Applications sent' })).toBe('Added “Acme, sent Dec 29” under “Applications sent”')
    // Nothing took: Claude is told why, and the chat lists nothing.
    expect(did(tool('move_lines'), { moved: [], skipped: [{ id: 'a', why: 'x' }] })).toBeNull()
    expect(did(tool('edit_line'), { error: 'No line has that id' })).toBeNull()
    expect(did(tool('add_line'), { added: 'A link', id: 'x', already_there: true })).toBeNull()
  })

  it('writes events the app reads back as they were', () => {
    const all: Event[] = [
      { t: 'say', text: 'Done.\n\nTwo "quoted" lines' }, { t: 'look', what: 'Read a pad: Job hunt' }, { t: 'did', what: 'Moved 2 lines to Job hunt' },
      { t: 'end', left: 12, changed: true }, { t: 'fail', error: 'Claude could not answer just now.', left: 3 },
    ]
    for (const e of all) {
      const wire = sse(e)
      expect(wire.endsWith('\n\n')).toBe(true)
      expect(readChatEvent(wire.trim())).toEqual(e)
    }
    expect(readChatEvent('data: {"t":"later"}')).toBeNull()
    expect(readChatEvent(': keep-alive')).toBeNull()
    expect(readChatEvent('data: {nope')).toBeNull()
  })
})

describe('the account\'s settings for the chat', () => {
  const A = '11111111-1111-4111-8111-111111111111'
  const B = '22222222-2222-4222-8222-222222222222'
  const C = '33333333-3333-4333-8333-333333333333'
  const pads = [{ id: A, name: 'Job hunt' }, { id: B, name: 'Journal' }, { id: C, name: 'Health' }]

  it('repeats its limits and words in the app', () => {
    expect(CHAT_MAX_GUIDELINES).toBe(MAX_GUIDELINES)
    expect([...CHAT_PAD_MODES]).toEqual([...PAD_MODES])
    expect(CHAT_INBOX_KEY).toBe(INBOX_KEY)
  })

  it('reads a request about the settings, and tells it from a message', () => {
    expect(readSettingsAsk({ text: 'Hello' })).toBeNull()
    expect(readSettingsAsk({ settings: true })).toEqual({ read: true })
    expect(readSettingsAsk({ settings: { guidelines: '  Short lines\r\nNo full stops ' } })).toEqual({ save: { guidelines: 'Short lines\nNo full stops' } })
    expect(readSettingsAsk({ settings: { pads: { [A]: 'ask', inbox: 'never', [B]: 'auto', nonsense: 'never', [C]: 'always' } } })).toEqual({ save: { pads: { [A]: 'ask', inbox: 'never' } } })
    expect(readSettingsAsk({ settings: { guidelines: 'x'.repeat(MAX_GUIDELINES + 1) } })).toHaveProperty('error')
    expect(readSettingsAsk({ settings: {} })).toHaveProperty('error')
    expect(readSettingsAsk({ settings: 'yes' })).toHaveProperty('error')
    expect(cleanSettings(null)).toEqual({ guidelines: '', pads: {} })
    expect(cleanPads(['never'])).toEqual({})
  })

  it('keeps only granted pads the device may name', () => {
    expect((readAsk(ask({ granted: [A, 'inbox', 'drop table', 7] })) as Ask).granted).toEqual([A, 'inbox'])
    expect((readAsk(ask()) as Ask).granted).toEqual([])
  })

  it('reads the whole account while nothing is kept from Claude', () => {
    expect(reach(pads, {}, [], INBOX)).toEqual({ open: null, closed: [] })
  })

  it('leaves a pad set to never out, and one set to ask until it is opened', () => {
    const r = reach(pads, { [B]: 'ask', [C]: 'never', inbox: 'ask' }, [], INBOX)
    expect(r.open).toEqual([A])
    expect(r.closed).toEqual([{ key: 'inbox', name: 'Inbox' }, { key: B, name: 'Journal' }])
    const opened = reach(pads, { [B]: 'ask', [C]: 'never' }, [B, C], INBOX)
    // A yes opens a pad kept for asking, never one set to never.
    expect(opened.open).toEqual([INBOX, A, B])
    expect(opened.closed).toEqual([])
    expect(closedPad(r, ' journal ')).toEqual({ key: B, name: 'Journal' })
    expect(closedPad(r, 'Health')).toBeUndefined()
    expect(closedPad(r, 4)).toBeUndefined()
  })

  it('is what the connector\'s rows are cut to', () => {
    const row = (id: string, parent_id: string | null, pad = false) => ({ id, parent_id, pad, text: id }) as never
    const rows = [row(A, null, true), row('a1', A), row(B, null, true), row('b1', B), row('loose', null)]
    const r = reach(pads, { [B]: 'never', inbox: 'ask' }, [], INBOX)
    expect(scoped(rows, r.open).map((x: { id: string }) => x.id)).toEqual([A, 'a1'])
  })

  it('tells Claude the guidelines and the pads to ask for, and nothing of a pad set to never', () => {
    const r = reach(pads, { [B]: 'ask', [C]: 'never' }, [], INBOX)
    const told = standing('Short lines', r)
    expect(told).toContain('<guidelines>\nShort lines\n</guidelines>')
    expect(told).toContain('Journal')
    expect(told).not.toContain('Health')
    expect(told).toContain(ASK_TO_READ_PAD)
    const none = standing('', reach(pads, {}, [], INBOX))
    expect(none).toContain(UPDATE_GUIDELINES)
    expect(none).not.toContain('closed')
  })

  it('has two tools of its own, named apart from the connector\'s', () => {
    expect(OWN_TOOLS.map((t) => t.name)).toEqual([UPDATE_GUIDELINES, ASK_TO_READ_PAD])
    for (const t of OWN_TOOLS) expect(TOOLS.some((c: { name: string }) => c.name === t.name)).toBe(false)
    expect(tools([...TOOLS, ...OWN_TOOLS])).toHaveLength(TOOLS.length + 2)
  })
})
