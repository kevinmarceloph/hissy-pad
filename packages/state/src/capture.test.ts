import { beforeEach, describe, expect, it, vi } from 'vitest'
import { loadPad, usePad } from './store'
import { captureSaid, cmdCapture, sharedFrom, sharedLine, shareTokenDue } from './capture'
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
    expect(await cmdCapture({ text: 'A page', url: 'https://example.com/a' }, { url: 'https://db.test', fetch })).toBe('added')
    const [url, init] = fetch.mock.calls[0] as unknown as [string, RequestInit]
    expect(url).toBe('https://db.test/functions/v1/capture')
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer jwt')
    expect(JSON.parse(init.body as string)).toEqual({ text: 'A page', url: 'https://example.com/a' })
    expect(tableShape()).toBe('A\nB')
  })

  it('says so when the link was there already', async () => {
    signIn()
    const outcome = await cmdCapture({ text: 'https://example.com/a' }, { url: 'https://db.test', fetch: answer(200, { duplicate: true }) })
    expect(outcome).toBe('duplicate')
    expect(captureSaid(outcome)).toBe('Already in your pad')
  })

  it('with no account it is added to the top of the Inbox here, and the server is not asked', async () => {
    const fetch = answer(200, {})
    expect(await cmdCapture({ text: 'A page', url: 'https://example.com/a' }, { url: 'https://db.test', fetch })).toBe('local')
    expect(fetch).not.toHaveBeenCalled()
    expect(tableShape()).toBe('A page https://example.com/a\nA\nB')
  })

  it('is added here when the server refuses or cannot be reached', async () => {
    signIn()
    expect(await cmdCapture({ text: 'one' }, { url: 'https://db.test', fetch: answer(401, { error: 'Not signed in' }) })).toBe('local')
    const down = vi.fn(async () => { throw new Error('offline') })
    expect(await cmdCapture({ text: 'two' }, { url: 'https://db.test', fetch: down as never })).toBe('local')
    expect(tableShape()).toBe('two\none\nA\nB')
  })

  it('adds nothing for nothing', async () => {
    expect(await cmdCapture({ text: '  ' }, { url: 'https://db.test', fetch: answer(200, {}) })).toBe('nothing')
    expect(tableShape()).toBe('A\nB')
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
