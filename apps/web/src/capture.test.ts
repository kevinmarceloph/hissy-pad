import { describe, expect, it } from 'vitest'
import { between, laterRankFor, slotHours, slotPast, nightSlot, daySlot, type NodeRow, type Rows } from '@hissypad/core'
import { URL_RE } from '@hissypad/core'
import { cleanUrl, clockIn, endRank, fetchable, findPad, laterRank, lineText, linkId, readInput, readPlace, titleFrom, tokenHash, topRank, urlKey, when, type Place } from '../../../supabase/functions/capture/shape'

// The capture Edge Function's rules (supabase/functions/capture/shape.ts). The function
// runs on Deno and has no test runner of its own, so its pure half is tested from here,
// against core's own ranks and the pad's own idea of a link.
describe('capture: reading a request', () => {
  it('takes a thought as it is', () => {
    expect(readInput({ text: '  call  the\tplumber ' })).toEqual({ text: 'call the plumber', url: null, note: '', bare: false })
  })

  it('takes a link with its title and what was selected', () => {
    expect(readInput({ title: 'A page', url: 'https://example.com/a?utm_source=x&id=2', note: ' a quote ' }))
      .toEqual({ text: 'A page', url: 'https://example.com/a?id=2', note: 'a quote', bare: false })
  })

  it('marks a link with no words as one to fetch the title of', () => {
    expect(readInput({ url: 'https://example.com/' })).toMatchObject({ text: '', url: 'https://example.com/', bare: true })
    expect(readInput({ text: 'https://example.com/a' })).toMatchObject({ text: '', url: 'https://example.com/a', bare: true })
  })

  it('finds the link a share sheet put inside the text, and leaves the text alone', () => {
    const got = readInput({ text: 'Worth a read https://example.com/post?fbclid=abc now' })
    expect(got).toEqual({ text: 'Worth a read https://example.com/post?fbclid=abc now', url: 'https://example.com/post', note: '', bare: false })
  })

  it('refuses nothing, a link that is not one, and too much', () => {
    expect(readInput(null)).toHaveProperty('error')
    expect(readInput({ text: '   ' })).toHaveProperty('error')
    expect(readInput({ url: 'javascript:alert(1)' })).toHaveProperty('error')
    expect(readInput({ url: 'not a link' })).toHaveProperty('error')
    expect(readInput({ text: 'x'.repeat(2001) })).toHaveProperty('error')
  })
})

describe('capture: the line', () => {
  it('is the words, then the link, which the pad draws as a link', () => {
    const text = lineText('A page', 'https://example.com/a')
    expect(text).toBe('A page https://example.com/a')
    expect(text.match(URL_RE)).toEqual(['https://example.com/a'])
  })

  it('is the link alone when there are no words', () => {
    expect(lineText('', 'https://example.com/a')).toBe('https://example.com/a')
    expect(lineText('https://example.com/a', 'https://example.com/a')).toBe('https://example.com/a')
  })

  it('is the text as typed when the link is already in it', () => {
    expect(lineText('Read https://example.com/post?fbclid=abc now', 'https://example.com/post')).toBe('Read https://example.com/post?fbclid=abc now')
    expect(lineText('just a thought', null)).toBe('just a thought')
  })

  it('reads a title out of a page', () => {
    expect(titleFrom('<html><head><title>\n  Tom &amp; Jerry &#8211; &quot;Ep&#x2e; 1&quot;\n</title></head>')).toBe('Tom & Jerry – "Ep. 1"')
    expect(titleFrom('<title>Plain</title><meta content="The real one" property="og:title">')).toBe('The real one')
    expect(titleFrom("<meta property='og:title' content='Single'>")).toBe('Single')
    expect(titleFrom('<p>no title here</p>')).toBe('')
  })

  it('only fetches a title from a named public host', () => {
    expect(fetchable('https://example.com/a')).toBe(true)
    for (const no of ['http://localhost:3000', 'http://127.0.0.1/', 'http://[::1]/', 'http://10.0.0.5/', 'http://printer.local/', 'http://intranet/', 'https://user:pw@example.com/', 'ftp://example.com/'])
      expect(fetchable(no), no).toBe(false)
  })
})

describe('capture: the same link twice', () => {
  it('cleans the trackers off and keeps the rest', () => {
    expect(cleanUrl('https://example.com/a?utm_medium=mail&v=1&si=abc#part')).toBe('https://example.com/a?v=1#part')
    expect(cleanUrl('mailto:a@example.com')).toBeNull()
  })

  it('counts a link as the same with or without www, a fragment or a trailing slash', () => {
    const key = urlKey('https://example.com/a?x=1&y=2')
    expect(urlKey('https://www.example.com/a/?y=2&x=1#top')).toBe(key)
    expect(urlKey('https://example.com')).toBe(urlKey('https://www.example.com/'))
    expect(urlKey('https://example.com/b')).not.toBe(key)
  })

  it('gives it one id an account, shaped like a uuid', async () => {
    const a = await linkId('11111111-1111-1111-1111-111111111111', 'https://example.com/a')
    expect(a).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/)
    expect(await linkId('11111111-1111-1111-1111-111111111111', 'https://www.example.com/a/#x')).toBe(a)
    expect(await linkId('22222222-2222-2222-2222-222222222222', 'https://example.com/a')).not.toBe(a)
  })

  it('hashes a token the way the migration does (SHA-256, hex)', async () => {
    expect(await tokenHash('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad')
  })
})

describe('capture: where the line goes', () => {
  const row = (id: string, rank: string, pinned = false) => ({ id, rank, pinned })
  const sorted = (ranks: string[]) => [...ranks].sort()

  it('is the first line of an empty Inbox', () => {
    expect(topRank([], between)).toBe('a0')
  })

  it('goes over everything when nothing is pinned', () => {
    const rank = topRank([row('b', 'a1'), row('a', 'a0'), row('c', 'a2')], between)
    expect(sorted([rank, 'a0', 'a1', 'a2'])[0]).toBe(rank)
  })

  it('goes under the pins and over the rest', () => {
    const rank = topRank([row('p1', 'a0', true), row('x', 'a2'), row('p2', 'a1', true), row('y', 'a3')], between)
    expect(sorted([rank, 'a0', 'a1', 'a2', 'a3'])).toEqual(['a0', 'a1', rank, 'a2', 'a3'])
  })

  it('goes last when every line is pinned', () => {
    const rank = topRank([row('p1', 'a0', true), row('p2', 'a1', true)], between)
    expect(rank > 'a1').toBe(true)
  })

  it('still lands when two rows share a rank or one cannot be read', () => {
    expect(topRank([row('p', 'a1', true), row('x', 'a1')], between) < 'a1').toBe(true)
    expect(topRank([row('x', '!!')], between)).toBe('a0')
  })

  it('puts a note under the notes already there', () => {
    expect(endRank([], between)).toBe('a0')
    expect(endRank(['a0', 'a3', 'a1'], between) > 'a3').toBe(true)
  })
})

// A pad and a time (2026-12-23): the slot is held to core's own reading of one.
describe('capture: a pad and a time', () => {
  const place = (body: Record<string, unknown>) => readPlace(body) as Place
  // 02:43 on the 24th in Manila, with days that start at 6: today is still the 23rd.
  const clock = clockIn(new Date('2026-12-23T18:43:00Z'), 'Asia/Manila', 6)

  it('reads the clock as Hours has the day', () => {
    expect(clock).toEqual({ today: '2026-12-23', day: '2026-12-24', hour: 2, start: 6 })
    expect(clockIn(new Date('2026-12-23T23:10:00Z'), 'Asia/Manila', 6)).toMatchObject({ today: '2026-12-24', day: '2026-12-24', hour: 7 })
  })

  it('has no place and no time unless asked', () => {
    expect(place({ text: 'x' })).toEqual({ pad: '', day: '', hour: null, hours: 1, night: false, later: '', doing: false })
    expect(when(place({}), clock)).toEqual({ slot: null, later: null, doing: false, done: false })
  })

  it('refuses what does not read, and a time with a reminder', () => {
    for (const body of [{ day: 'someday' }, { day: '2026-02-30' }, { hour: 24 }, { hour: 'noon' }, { hours: 2 }, { hour: 3, hours: 30 },
      { night: true, hour: 3 }, { later: 'tomorrow', day: 'today' }, { later: 'tomorrow', hour: 'now' }, { later: 'next week' }]) {
      expect(readPlace(body), JSON.stringify(body)).toHaveProperty('error')
    }
    expect(when(place({ later: '2026-12-01' }), clock)).toHaveProperty('error')
  })

  it('gives a day alone, its night, and tomorrow', () => {
    expect(when(place({ day: 'today' }), clock)).toMatchObject({ slot: '2026-12-23', done: false })
    expect(daySlot('2026-12-23')).toBe('2026-12-23')
    expect(when(place({ day: 'Tomorrow' }), clock)).toMatchObject({ slot: '2026-12-24' })
    const night = when(place({ night: true }), clock) as { slot: string }
    expect(nightSlot(night.slot)).toBe('2026-12-23')
    expect(when(place({ day: '2026-12-20' }), clock)).toMatchObject({ slot: '2026-12-20', done: true, doing: false })
  })

  it('gives this hour as the calendar has it', () => {
    expect(when(place({ hour: 'now' }), clock)).toEqual({ slot: '2026-12-24T02', later: null, doing: false, done: false })
    expect(when(place({ hour: 'now', day: 'today', doing: true }), clock)).toMatchObject({ slot: '2026-12-24T02', doing: true })
  })

  it('puts an hour before the day start on the next calendar day', () => {
    expect(when(place({ hour: 3 }), clock)).toMatchObject({ slot: '2026-12-24T03', done: false })
    expect(when(place({ hour: 14 }), clock)).toMatchObject({ slot: '2026-12-23T14', done: true })
    expect(when(place({ hour: '9', day: 'tomorrow', hours: 2 }), clock)).toMatchObject({ slot: '2026-12-24T09+2', done: false })
    expect(slotHours('2026-12-24T09+2')).toEqual(['2026-12-24T09', '2026-12-24T10'])
  })

  it('makes a line in a time that is over done, as core reads the past', () => {
    const now = new Date(2026, 11, 24, 2, 43)
    for (const body of [{ hour: 1 }, { hour: 2 }, { hour: 0, hours: 3 }, { hour: 0, hours: 2 }, { hour: 14 }, { hour: 22, hours: 6 }, { day: '2026-12-22' }, { day: 'today' }, { night: true, day: '2026-12-22' }]) {
      const got = when(place({ ...body, doing: true }), clock) as { slot: string; done: boolean; doing: boolean }
      expect(got.done, JSON.stringify(body)).toBe(slotPast(got.slot, now, 6))
      expect(got.doing).toBe(!got.done)
    }
  })

  it('gives a reminder and no slot', () => {
    expect(when(place({ later: 'tomorrow', doing: true }), clock)).toEqual({ slot: null, later: '2026-12-24', doing: true, done: false })
    expect(when(place({ later: 'today' }), clock)).toMatchObject({ later: '2026-12-23' })
  })

  it('ranks a reminder as core does', () => {
    const waiting = [['a', '2026-12-30', 'a0'], ['b', '2026-12-25', 'a1'], ['c', '2026-12-25', 'a2'], ['d', '2026-12-20', 'a3'], ['t', '9999-12-31', 'a4']] as const
    const all: Rows = Object.fromEntries(waiting.map(([id, due, laterRank]) => [id, { id, due, laterRank, deletedAt: null, pad: false } as unknown as NodeRow]))
    const rows = waiting.map(([, later_until, later_rank]) => ({ later_until, later_rank }))
    for (const due of ['2026-12-23', '2026-12-25', '2026-12-27', '2027-01-05']) {
      expect(laterRank(rows, due, '2026-12-23', between), due).toBe(laterRankFor(all, due, '2026-12-23'))
    }
    expect(laterRank([], '2026-12-25', '2026-12-23', between)).toBe('a0')
  })

  it('finds a pad by its name or id, and the Inbox with none', () => {
    const roots = [
      { id: 'l1', rank: 'a0', pinned: false, pad: false, text: 'Work' },
      { id: 'p2', rank: 'a2', pinned: false, pad: true, text: 'work' },
      { id: 'p1', rank: 'a1', pinned: false, pad: true, text: 'Work' },
      { id: 'old', rank: 'a3', pinned: false, pad: true, text: 'Today' },
    ]
    expect(findPad(roots, '')).toBeNull()
    expect(findPad(roots, ' inbox ')).toBeNull()
    expect(findPad(roots, 'WORK')).toMatchObject({ id: 'p1' })
    expect(findPad(roots, 'p2')).toMatchObject({ id: 'p2' })
    expect(findPad(roots, 'l1')).toHaveProperty('error')
    expect(findPad(roots, 'Today')).toHaveProperty('error')
    expect(findPad(roots, 'Nope')).toHaveProperty('error')
  })
})
