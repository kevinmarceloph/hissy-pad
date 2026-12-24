import { describe, expect, it } from 'vitest'
import { mail, readAsk, subject } from '../../../supabase/functions/feedback/shape'

// The feedback function (supabase/functions/feedback) runs on Deno and has no test runner of
// its own: its rules are in shape.ts, which has nothing of Deno's in it, and are held here.
const ID = '0a1b2c3d-0000-4000-8000-00000000000f'
const row = { message: 'The hour picker is hard to find.\nOn a phone, at least.', app: 'Version 0.2.0 for iOS', created_at: '2026-12-24T03:00:00Z' }

describe('feedback: the request', () => {
  it('names one feedback by its id', () => {
    expect(readAsk({ id: ID.toUpperCase() })).toBe(ID)
    expect(readAsk({ id: 'all' })).toBeNull()
    expect(readAsk({})).toBeNull()
    expect(readAsk(null)).toBeNull()
  })
})

describe('feedback: the email', () => {
  it('holds the words, the build and who sent it, and an answer goes back to them', () => {
    const m = mail(row, 'ana@example.com', 'HissyPad <feedback@hissypad.com>', 'me@example.com')
    expect(m.from).toBe('HissyPad <feedback@hissypad.com>')
    expect(m.to).toEqual(['me@example.com'])
    expect(m.reply_to).toBe('ana@example.com')
    expect(m.subject).toBe('HissyPad feedback: The hour picker is hard to find. On a phone, at least.')
    expect(m.text).toBe(`${row.message}\n\n--\nFrom ana@example.com\nVersion 0.2.0 for iOS\n2026-12-24T03:00:00Z\n`)
  })

  it('has no reply address for an account with none, or one that is no address', () => {
    expect('reply_to' in mail(row, null, 'f', 't')).toBe(false)
    expect('reply_to' in mail(row, 'a@b.c\nBcc: x@y.z', 'f', 't')).toBe(false)
    expect(mail(row, null, 'f', 't').text).toContain('From an account with no email')
  })

  it('cuts a long subject at a word', () => {
    const s = subject('word '.repeat(40))
    expect(s.endsWith('…')).toBe(true)
    expect(s.length).toBeLessThanOrEqual('HissyPad feedback: '.length + 61)
    expect(s).not.toMatch(/ …$/)
  })
})
