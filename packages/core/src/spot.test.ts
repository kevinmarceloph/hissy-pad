import { describe, expect, it } from 'vitest'
import { parseSpot, parseSpotPath, spotHash, spotPath, spotUrl, type Spot } from './spot'

describe('a place as an address', () => {
  const places: [string, Spot][] = [
    ['#hours', { to: 'hours', at: null }],
    ['#hours/2026-12-13T04', { to: 'hours', at: { day: '2026-12-13', hour: 4 } }],
    ['#today', { to: 'today' }],
    ['#future', { to: 'future' }],
    ['#remind', { to: 'remind' }],
    ['#pads', { to: 'pads' }],
    ['#pad', { to: 'pad' }],
    ['#pad/inbox', { to: 'pad', pad: null }],
    ['#pad/0b0c9a52-3f1e-4c62-9c57-0d2f4a1f6a11', { to: 'pad', pad: '0b0c9a52-3f1e-4c62-9c57-0d2f4a1f6a11' }],
    ['#line/0b0c9a52-3f1e-4c62-9c57-0d2f4a1f6a11', { to: 'line', id: '0b0c9a52-3f1e-4c62-9c57-0d2f4a1f6a11' }],
    ['#archive', { to: 'archive' }],
    ['#sort', { to: 'sort' }],
    ['#sort/inbox', { to: 'sort', pad: null }],
    ['#sort/abc', { to: 'sort', pad: 'abc' }],
    ['#sort/today', { to: 'sort', day: true }],
    ['#sort/all', { to: 'sort', all: true }],
    ['#sort/mix', { to: 'sort', mix: true }],
    ['#all', { to: 'all' }],
    ['#search', { to: 'search' }],
    ['#focus', { to: 'doing' }],
    ['#timeblock', { to: 'blocks' }],
    ['#diary', { to: 'diary' }],
    ['#focus/abc', { to: 'focus', ids: ['abc'] }],
    ['#focus/abc,0b0c9a52-3f1e-4c62-9c57-0d2f4a1f6a11', { to: 'focus', ids: ['abc', '0b0c9a52-3f1e-4c62-9c57-0d2f4a1f6a11'] }],
    ['#deleted', { to: 'deleted' }],
    ['#tree', { to: 'tree' }],
    ['#settings', { to: 'settings' }],
  ]

  it('reads #focus with a slash left on as the Focus view', () => {
    expect(parseSpot('#focus/')).toEqual({ to: 'doing' })
  })

  it('every place is written and read back the same', () => {
    for (const [hash, place] of places) {
      expect(spotHash(place), hash).toBe(hash)
      expect(parseSpot(hash), hash).toEqual(place)
    }
  })

  it('the addresses of before still open something', () => {
    expect(parseSpot('#later')).toEqual({ to: 'remind' })
    expect(parseSpot('#categories')).toEqual({ to: 'pads' })
    expect(parseSpot('#pad')).toEqual({ to: 'pad' })
  })

  it('reads with or without the #, and past a trailing slash', () => {
    expect(parseSpot('today')).toEqual({ to: 'today' })
    expect(parseSpot('#pads/')).toEqual({ to: 'pads' })
  })

  it('an hour that cannot be is the hour it is now; a pad that cannot be is the list', () => {
    expect(parseSpot('#hours/2026-12-13T24')).toEqual({ to: 'hours', at: null })
    expect(parseSpot('#hours/2026-02-30T10')).toEqual({ to: 'hours', at: null })
    expect(parseSpot('#hours/soon')).toEqual({ to: 'hours', at: null })
    expect(parseSpot('#pad/a b')).toEqual({ to: 'pads' })
    expect(parseSpot('#sort/a%20b')).toEqual({ to: 'sort' })
  })

  it('what is no place is left alone: a sign-in\'s way back, a typo, nothing', () => {
    for (const hash of ['', '#', '#access_token=abc&refresh_token=def', '#error=access_denied', '#nowhere', '#today/extra', '#line', '#line/', '#pad/a/b', '#focus/a,,b', '#focus/a b']) {
      expect(parseSpot(hash), hash).toBeNull()
    }
  })

  it('a link for outside the app is on the site', () => {
    expect(spotUrl('https://hissypad.com', { to: 'line', id: 'abc' })).toBe('https://hissypad.com/line/abc')
  })

  it('every place is a path too, written and read back the same', () => {
    for (const [hash, place] of places) {
      const path = '/' + hash.slice(1)
      expect(spotPath(place), path).toBe(path)
      expect(parseSpotPath(path), path).toEqual(place)
    }
    expect(parseSpotPath('/')).toBeNull()
    expect(parseSpotPath('/welcome')).toBeNull()
    expect(parseSpotPath('/capture.html')).toBeNull()
    expect(parseSpotPath('/pads/')).toEqual({ to: 'pads' })
  })
})
