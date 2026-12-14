import { describe, expect, it } from 'vitest'
import { eventIsNoise, isNoise, scrubEvent, scrubMessage, scrubUrl } from './report'

describe('crash reports carry nothing that was typed', () => {
  it('an error that quotes what it choked on loses the quotation', () => {
    expect(scrubMessage(`Unexpected token 'b', "buy milk for mom" is not valid JSON`)).toBe(`Unexpected token '…', "…" is not valid JSON`)
    expect(scrubMessage('no pad named `Taxes 2026`')).toBe('no pad named `…`')
    expect(scrubMessage("Cannot read properties of undefined (reading 'map')")).toBe("Cannot read properties of undefined (reading '…')")
    expect(scrubMessage("can't find the row, doesn't exist")).toBe("can't find the row, doesn't exist")
  })

  it('a database error loses the row it names', () => {
    expect(scrubMessage('new row violates check. Failing row contains (abc, call the dentist, null)')).toBe('new row violates check. Failing row contains …')
    expect(scrubMessage('duplicate key value. Key (id)=(123) already exists')).toBe('duplicate key value. Key ( …')
  })

  it('an email and a link\'s query go', () => {
    expect(scrubMessage('no user kevin@example.com here')).toBe('no user …@… here')
    expect(scrubMessage('GET https://x.supabase.co/rest/v1/nodes?user_id=eq.abc failed')).toBe('GET https://x.supabase.co/rest/v1/nodes failed')
  })

  it('a long message is cut', () => {
    expect(scrubMessage('x'.repeat(1000)).length).toBe(301)
  })

  it('an address keeps its page and the screen\'s name only', () => {
    expect(scrubUrl('https://hissypad.com/#line/3f2a-99')).toBe('https://hissypad.com/#line')
    expect(scrubUrl('https://hissypad.com/#hours/2026-12-13T14')).toBe('https://hissypad.com/#hours')
    expect(scrubUrl('https://hissypad.com/capture.html?text=buy%20milk#url=x')).toBe('https://hissypad.com/capture.html')
    expect(scrubUrl('https://hissypad.com/#access_token=abc&refresh_token=def')).toBe('https://hissypad.com/')
    expect(scrubUrl('app://hissypad/index.html#today')).toBe('app://hissypad/index.html#today')
  })

  it('an event is sent without its user, breadcrumbs, extras, local variables or the device\'s name', () => {
    const out = scrubEvent({
      event_id: 'e1',
      release: 'abc',
      tags: { surface: 'web' },
      message: 'bad line "secret words"',
      user: { id: 'u1', email: 'kevin@example.com', ip_address: '{{auto}}' },
      breadcrumbs: [{ message: 'typed secret words' }],
      extra: { row: { text: 'secret words' } },
      server_name: 'kevins-mac',
      transaction: '/#line/abc',
      request: { url: 'https://hissypad.com/?card=abc#line/abc', headers: { 'User-Agent': 'UA', Cookie: 'c', Referer: 'r' }, data: 'secret words', query_string: 'card=abc' },
      contexts: { device: { name: "Kevin's iPhone", model: 'iPhone17,1' }, os: { name: 'iOS' }, state: { rows: ['secret words'] } },
      exception: { values: [{ type: 'SyntaxError', value: '"secret words" is not valid JSON', stacktrace: { frames: [{ filename: 'app://hissypad/assets/main-abc.js?x=1', function: 'apply', lineno: 3, vars: { text: 'secret words' } }] } }] },
    }, { site: 'https://hissypad.com' })
    expect(JSON.stringify(out)).not.toMatch(/secret|kevin|Kevin|card=|Cookie|line\/abc/)
    expect(out).toEqual({
      event_id: 'e1',
      release: 'abc',
      tags: { surface: 'web' },
      message: 'bad line "…"',
      request: { url: 'https://hissypad.com/#line', headers: { 'User-Agent': 'UA' } },
      contexts: { device: { model: 'iPhone17,1' }, os: { name: 'iOS' } },
      exception: { values: [{ type: 'SyntaxError', value: '"…" is not valid JSON', stacktrace: { frames: [{ filename: 'https://hissypad.com/assets/main-abc.js?x=1', function: 'apply', lineno: 3 }] } }] },
    })
  })

  it('the network being away is no report', () => {
    expect(isNoise('TypeError', 'Failed to fetch')).toBe(true)
    expect(isNoise('TypeError', 'Load failed')).toBe(true)
    expect(isNoise('AbortError', 'x')).toBe(true)
    expect(isNoise('TypeError', 'x is not a function')).toBe(false)
    expect(eventIsNoise({ exception: { values: [{ type: 'TypeError', value: 'NetworkError when attempting to fetch resource.' }] } })).toBe(true)
    expect(eventIsNoise({ message: 'ResizeObserver loop limit exceeded' })).toBe(true)
    expect(eventIsNoise({ message: 'the store has no pad' })).toBe(false)
  })
})
