import { describe, expect, it } from 'vitest'
import { sentNote, signinTarget } from './target'

describe('signinTarget', () => {
  it("goes back to the app's own link when asked", () => {
    expect(signinTarget('?to=hissypad%3A%2F%2Fauth', 'https://hissypad.marcelo.ph')).toBe('hissypad://auth')
  })
  it('refuses anywhere else, and falls back to the site', () => {
    expect(signinTarget('?to=https%3A%2F%2Fevil.example', 'https://hissypad.marcelo.ph')).toBe('https://hissypad.marcelo.ph')
    expect(signinTarget('?to=hissypad%3A%2F%2Fauth%2Fx', 'https://hissypad.marcelo.ph')).toBe('https://hissypad.marcelo.ph')
    expect(signinTarget('', 'https://hissypad.marcelo.ph')).toBe('https://hissypad.marcelo.ph')
  })
})

describe('sentNote', () => {
  it('says where to open the link', () => {
    expect(sentNote('a@b.c', 'hissypad://auth')).toContain('opens HissyPad there')
    expect(sentNote('a@b.c', 'https://x')).toBe('Link sent to a@b.c. Open it on this device.')
  })
})
