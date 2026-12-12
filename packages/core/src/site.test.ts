import { describe, expect, it } from 'vitest'
import { movedUrl, SITE } from './site'

describe('movedUrl', () => {
  it('sends a page of the old host to the same page of the site', () => {
    expect(movedUrl('https://hissypad.marcelo.ph/')).toBe(SITE + '/')
    expect(movedUrl('https://hissypad.marcelo.ph/capture.html#window=1&url=https%3A%2F%2Fexample.com')).toBe(SITE + '/capture.html#window=1&url=https%3A%2F%2Fexample.com')
    expect(movedUrl('https://hissypad.marcelo.ph/signin.html?to=hissypad%3A%2F%2Fauth')).toBe(SITE + '/signin.html?to=hissypad%3A%2F%2Fauth')
    expect(movedUrl('https://hissypad.marcelo.ph/?card=abc#today')).toBe(SITE + '/?card=abc#today')
  })

  it('leaves every other page alone', () => {
    expect(movedUrl('https://hissypad.com/')).toBeNull()
    expect(movedUrl('https://www.hissypad.com/')).toBeNull()
    expect(movedUrl('http://localhost:5180/#pad')).toBeNull()
    expect(movedUrl('app://hissypad/index.html')).toBeNull()
    expect(movedUrl('https://hissypad.marcelo.ph.evil.example/')).toBeNull()
    expect(movedUrl('not an address')).toBeNull()
  })
})
