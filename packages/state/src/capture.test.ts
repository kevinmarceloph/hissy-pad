import { beforeEach, describe, expect, it, vi } from 'vitest'
import { loadPad, usePad } from './store'
import { linkFieldsFollow, linkFieldsOf, linkLine } from './linkFields'
import { captureSaid, cardIdFrom, cmdCapture, joinLink, splitLink, sharedFrom, sharedLine, shareTokenDue, whenLineHere } from './capture'
import { cmdCreateEditBegin, cmdCreateEnd, cmdCreateSetText } from './create'
import { cmdAddToPad, WIDGET_INBOX } from './widget'
import { resetStore, tableShape } from './testing'

const signIn = () => usePad.setState({ session: { access_token: 'jwt', user: { id: 'u1' } } as never })
const answer = (status: number, body: unknown) => vi.fn(async () => new Response(JSON.stringify(body), { status }))

describe('capture from the share sheet', () => {
  beforeEach(async () => {
    resetStore('A\nB')
    await loadPad()
  })

  it('reads what was shared: texts and web links, nothing else', () => {
    expect(sharedFrom([{ value: ' A page https://example.com/a ', shareType: 'text' }])).toEqual({ text: 'A page https://example.com/a' })
    expect(sharedFrom([{ value: 'https://example.com/a', shareType: 'url' }, { value: 'A page', shareType: 'text' }])).toEqual({ text: 'A page', url: 'https://example.com/a' })
    expect(sharedFrom([{ value: 'file:///photo.jpg', shareType: 'image' }, { value: 'file:///doc', shareType: 'url' }])).toBeNull()
    expect(sharedFrom([])).toBeNull()
  })

  it('the line made here is the words, then the link', () => {
    expect(sharedLine({ text: 'A page', url: 'https://example.com/a' })).toBe('A page https://example.com/a')
    expect(sharedLine({ text: '', url: 'https://example.com/a' })).toBe('https://example.com/a')
    expect(sharedLine({ text: 'See https://example.com/a', url: 'https://example.com/a' })).toBe('See https://example.com/a')
    expect(sharedLine({ text: ' a thought ' })).toBe('a thought')
  })

  it('signed in, it goes to the capture function and nothing is added here', async () => {
    signIn()
    const fetch = answer(200, { id: 'x', text: 'A page https://example.com/a', duplicate: false })
    expect(await cmdCapture({ text: 'A page', url: 'https://example.com/a' }, { url: 'https://db.test', fetch })).toEqual({ outcome: 'added', id: 'x' })
    const [url, init] = fetch.mock.calls[0] as unknown as [string, RequestInit]
    expect(url).toBe('https://db.test/functions/v1/capture')
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer jwt')
    expect(JSON.parse(init.body as string)).toEqual({ text: 'A page', url: 'https://example.com/a' })
    expect(tableShape()).toBe('A\nB')
  })

  it('says so when the link was there already', async () => {
    signIn()
    const { outcome } = await cmdCapture({ text: 'https://example.com/a' }, { url: 'https://db.test', fetch: answer(200, { duplicate: true }) })
    expect(outcome).toBe('duplicate')
    expect(captureSaid(outcome)).toBe('Already in your pad')
  })

  it('with no account it is added to the top of the Inbox here, and the server is not asked', async () => {
    const fetch = answer(200, {})
    expect((await cmdCapture({ text: 'A page', url: 'https://example.com/a' }, { url: 'https://db.test', fetch })).outcome).toBe('local')
    expect(fetch).not.toHaveBeenCalled()
    expect(tableShape()).toBe('A page https://example.com/a\nA\nB')
  })

  it('is added here when the server refuses or cannot be reached', async () => {
    signIn()
    expect((await cmdCapture({ text: 'one' }, { url: 'https://db.test', fetch: answer(401, { error: 'Not signed in' }) })).outcome).toBe('local')
    const down = vi.fn(async () => { throw new Error('offline') })
    expect((await cmdCapture({ text: 'two' }, { url: 'https://db.test', fetch: down as never })).outcome).toBe('local')
    expect(tableShape()).toBe('two\none\nA\nB')
  })

  it('adds nothing for nothing', async () => {
    expect(await cmdCapture({ text: '  ' }, { url: 'https://db.test', fetch: answer(200, {}) })).toEqual({ outcome: 'nothing', id: '' })
    expect(tableShape()).toBe('A\nB')
  })
})

describe('the card of a captured line', () => {
  beforeEach(async () => {
    resetStore('A\nB')
    await loadPad()
  })

  it('a line added here is here at once, and its card opens zoomed into it', async () => {
    const { id } = await cmdCapture({ text: 'one' }, { url: undefined })
    expect(await whenLineHere(id)).toBe(true)
    const depth = cmdCreateEditBegin(id)
    expect(depth).not.toBeNull()
    expect(usePad.getState().zoomId).toBe(id)
    // Cancel takes back what the card changed; the captured line stays.
    cmdCreateSetText(id, 'one, edited')
    expect(cmdCreateEnd(depth!, id, false)).toBe('')
    expect(tableShape()).toBe('one\nA\nB')
    expect(usePad.getState().zoomId).toBeNull()
  })

  it('edits made on the card are kept on Done', async () => {
    const { id } = await cmdCapture({ text: 'one' }, { url: undefined })
    const depth = cmdCreateEditBegin(id)!
    cmdCreateSetText(id, 'one, edited')
    expect(cmdCreateEnd(depth, id, true)).toBe(id)
    expect(tableShape()).toBe('one, edited\nA\nB')
  })

  it('a line the server took is waited for, and given up on in time', async () => {
    vi.useFakeTimers()
    try {
      const id = '11111111-2222-4333-8444-555555555555'
      const late = whenLineHere(id, 5000)
      cmdAddToPad(WIDGET_INBOX, 'from the server', id)
      expect(await late).toBe(true)
      const never = whenLineHere('99999999-2222-4333-8444-555555555555', 5000)
      vi.advanceTimersByTime(5000)
      expect(await never).toBe(false)
      expect(await whenLineHere('')).toBe(false)
      expect(cmdCreateEditBegin('99999999-2222-4333-8444-555555555555')).toBeNull()
    } finally {
      vi.useRealTimers()
    }
  })

  it('reads the line asked for from a link', () => {
    const id = '11111111-2222-4333-8444-555555555555'
    expect(cardIdFrom(`hissypad://card?id=${id}`)).toBe(id)
    expect(cardIdFrom(`?card=${id}`)).toBe(id)
    expect(cardIdFrom(`https://x.test/?debug=1&card=${id}#pads`)).toBe(id)
    expect(cardIdFrom('hissypad://card?id=nope')).toBeNull()
    expect(cardIdFrom('hissypad://add?pad=main')).toBeNull()
  })
})

describe('the share extension\'s capture token', () => {
  const kept = JSON.stringify({ url: 'https://db.test', token: 'hp_x', user: 'u1' })

  it('is made when the signed-in account has none', () => {
    expect(shareTokenDue(null, 'u1')).toBe('mint')
    expect(shareTokenDue('not json', 'u1')).toBe('mint')
    expect(shareTokenDue(JSON.stringify({ user: 'u1' }), 'u1')).toBe('mint')
  })

  it('is kept while it is this account\'s', () => {
    expect(shareTokenDue(kept, 'u1')).toBe('keep')
  })

  it('is replaced for another account and cleared when signed out', () => {
    expect(shareTokenDue(kept, 'u2')).toBe('mint')
    expect(shareTokenDue(kept, null)).toBe('clear')
    expect(shareTokenDue(null, null)).toBe('keep')
  })
})

describe('a captured line as a name and a link', () => {
  it('splits a line that ends in a link, or is one', () => {
    expect(splitLink('A page https://example.com/a?x=1')).toEqual({ name: 'A page', url: 'https://example.com/a?x=1' })
    expect(splitLink('https://example.com/a')).toEqual({ name: '', url: 'https://example.com/a' })
    expect(splitLink('  Two  words   https://example.com/ ')).toEqual({ name: 'Two  words', url: 'https://example.com/' })
  })

  it('leaves a line alone when the link is in the middle, or there is none', () => {
    expect(splitLink('See https://example.com/a for more')).toBeNull()
    expect(splitLink('a thought')).toBeNull()
    expect(splitLink('glued:https://example.com/a')).toBeNull()
  })

  it('puts them together as one line: the name, then the link', () => {
    expect(joinLink('A page', 'https://example.com/a')).toBe('A page https://example.com/a')
    expect(joinLink('', 'https://example.com/a')).toBe('https://example.com/a')
    expect(joinLink('A page', ' https://example.com/a ')).toBe('A page https://example.com/a')
    // Left out, or emptied: the name alone.
    expect(joinLink('A page', 'https://example.com/a', false)).toBe('A page')
    expect(joinLink('A page', '')).toBe('A page')
    // What split gave, join gives back.
    const line = 'A page https://example.com/a'
    const { name, url } = splitLink(line)!
    expect(joinLink(name, url)).toBe(line)
  })
})

describe('the two fields of a captured line\'s card', () => {
  it('open on a line that ends in a link, and on no other', () => {
    expect(linkFieldsOf('A page https://example.com/a')).toEqual({ name: 'A page', url: 'https://example.com/a', include: true })
    expect(linkFieldsOf('a thought')).toBeNull()
    expect(linkFieldsOf(null)).toBeNull()
  })

  it('follow the line when it changes from outside, and keep a link that was left out', () => {
    const fields = linkFieldsOf('A page https://example.com/a')!
    expect(linkFieldsFollow(fields, 'A page https://example.com/a')).toBe(fields)
    expect(linkFieldsFollow(fields, 'Renamed https://example.com/b')).toEqual({ name: 'Renamed', url: 'https://example.com/b', include: true })
    const out = { ...fields, include: false }
    expect(linkLine(out)).toBe('A page')
    expect(linkFieldsFollow(out, 'A page')).toBe(out)
    expect(linkFieldsFollow(fields, 'just words')).toEqual({ name: 'just words', url: 'https://example.com/a', include: false })
  })
})
