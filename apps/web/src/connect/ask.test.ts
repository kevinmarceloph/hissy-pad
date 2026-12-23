import { describe, expect, it } from 'vitest'
import { deniedUrl, grantedUrl, readAsk } from './ask'

const ask = (uri: string, state = 'abc') => readAsk(`?${new URLSearchParams({ redirect_uri: uri, state })}`)

describe('the connect page: who asks', () => {
  it('takes an https page, and http on this machine, and names it by its host', () => {
    expect(ask('https://take-five.projects.marcelo.ph/?a=1#x')).toEqual({ back: 'https://take-five.projects.marcelo.ph/?a=1', site: 'take-five.projects.marcelo.ph', state: 'abc' })
    expect(ask('http://localhost:8092/')?.site).toBe('localhost:8092')
    expect(ask('http://127.0.0.1:3000/')?.site).toBe('127.0.0.1:3000')
  })

  it('takes nothing else', () => {
    for (const uri of ['', 'http://example.com/', 'javascript:alert(1)', 'data:text/html,x', 'https://hissypad.com@evil.example/', 'http://localhost.evil.example/', '/pad']) expect(ask(uri), uri).toBeNull()
    expect(readAsk('')).toBeNull()
  })
})

it('what goes back is after the #, with the state it came with', () => {
  const a = ask('https://x.example/app?a=1', 's&t=1')!
  const back = new URL(grantedUrl(a, 'hp_1', 'https://y.supabase.co/functions/v1/api'))
  expect(back.origin + back.pathname + back.search).toBe('https://x.example/app?a=1')
  expect(Object.fromEntries(new URLSearchParams(back.hash.slice(1)))).toEqual({ token: 'hp_1', api: 'https://y.supabase.co/functions/v1/api', state: 's&t=1' })
  expect(deniedUrl(ask('https://x.example/', '')!)).toBe('https://x.example/#error=access_denied')
})
