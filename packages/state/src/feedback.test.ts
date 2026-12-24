import { describe, expect, it, vi } from 'vitest'
import { FEEDBACK_MAIL, FEEDBACK_MAX, feedbackApp, feedbackMailto, feedbackSaid, sendFeedback } from './feedback'

const client = (error: unknown = null) => {
  const rpc = vi.fn(async () => ({ data: error ? null : 'id', error }))
  return { rpc } as never as { rpc: typeof rpc }
}

describe('Settings > Feedback', () => {
  it('sends the words trimmed, with the build they were typed in', async () => {
    const c = client()
    expect(await sendFeedback(c as never, '  The hour picker is hard to find.\n', 'Version 0.2.0 for iOS')).toBe('sent')
    expect(c.rpc).toHaveBeenCalledWith('send_feedback', { message: 'The hour picker is hard to find.', app: 'Version 0.2.0 for iOS' })
  })

  it('asks for the email once the server has it, and is sent whether or not the mail goes out', async () => {
    const invoke = vi.fn(async () => { throw new Error('no such function') })
    const rpc = vi.fn(async () => ({ data: 'f1', error: null }))
    expect(await sendFeedback({ rpc, functions: { invoke } } as never, 'Hello')).toBe('sent')
    expect(invoke).toHaveBeenCalledWith('feedback', { method: 'POST', body: { id: 'f1' } })
    const refused = vi.fn(async () => ({ data: null, error: { code: '54000' } }))
    const quiet = vi.fn()
    await sendFeedback({ rpc: refused, functions: { invoke: quiet } } as never, 'Hello')
    expect(quiet).not.toHaveBeenCalled()
  })

  it('sends nothing when nothing was typed', async () => {
    const c = client()
    expect(await sendFeedback(c as never, ' \n ')).toBe('empty')
    expect(c.rpc).not.toHaveBeenCalled()
  })

  it('cuts what is longer than the server keeps', async () => {
    const c = client()
    await sendFeedback(c as never, 'x'.repeat(FEEDBACK_MAX + 10))
    expect((c.rpc.mock.calls[0] as unknown as [string, { message: string }])[1].message.length).toBe(FEEDBACK_MAX)
  })

  it('says when the account has sent all it can, and when it could not be sent', async () => {
    expect(await sendFeedback(client({ code: '54000', message: 'Row limit reached' }) as never, 'more')).toBe('full')
    expect(await sendFeedback(client({ code: '42501', message: 'Sign in to send feedback' }) as never, 'hi')).toBe('failed')
    expect(await sendFeedback(null, 'hi')).toBe('failed')
    expect(await sendFeedback({ rpc: async () => { throw new Error('offline') } } as never, 'hi')).toBe('failed')
    expect(feedbackSaid('full')).toContain(FEEDBACK_MAIL)
    expect(feedbackSaid('sent')).toBe('Sent. Thank you.')
  })

  it('the build is one line of what the foot of Settings says', () => {
    expect(feedbackApp(['Mac app 0.2.0', ' Build abc1234, Dec 24 ', ''])).toBe('Mac app 0.2.0 · Build abc1234, Dec 24')
    expect(feedbackApp(['y'.repeat(500)]).length).toBe(300)
  })

  it('a device with no account gets an email with the same words', () => {
    const url = feedbackMailto(' Love it & more ', 'Build abc')
    expect(url.startsWith(`mailto:${FEEDBACK_MAIL}?subject=HissyPad%20feedback&body=`)).toBe(true)
    expect(decodeURIComponent(url.split('&body=')[1]!)).toBe('Love it & more\n\nBuild abc')
    expect(feedbackMailto('')).toBe(`mailto:${FEEDBACK_MAIL}?subject=HissyPad%20feedback`)
  })
})
