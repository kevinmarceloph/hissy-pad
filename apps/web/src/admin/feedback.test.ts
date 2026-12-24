import { describe, expect, it } from 'vitest'
import { feedbackHead, readFeedback, replyTo } from './feedback'

// What admin_feedback() answers with (the feedback migration).
const answer = {
  now: '2026-12-24T04:00:00Z',
  feedback: [
    { id: 'f2', user_id: 'u1', email: 'b@example.test', message: 'More themes, please.', app: 'Build abc1234', created_at: '2026-12-24T03:00:00Z' },
    { id: 'f1', user_id: 'u2', email: null, message: 'It lost a line.', app: '', created_at: '2026-12-23T03:00:00Z' },
    { id: 'f0', message: 'no day, so not a feedback' },
  ],
}

describe('the admin page reads the feedback', () => {
  it('reads each one as it was sent and leaves out what is none', () => {
    const list = readFeedback(answer)!
    expect(list.map((f) => f.id)).toEqual(['f2', 'f1'])
    expect(list[0]).toEqual({ id: 'f2', userId: 'u1', email: 'b@example.test', message: 'More themes, please.', app: 'Build abc1234', createdAt: '2026-12-24T03:00:00Z' })
    expect(list[1]!.email).toBe('')
  })

  it('is null for an answer that is no list', () => {
    expect(readFeedback(null)).toBeNull()
    expect(readFeedback({ accounts: [] })).toBeNull()
    expect(readFeedback('nope')).toBeNull()
  })

  it('counts them in its heading and starts an answer by email', () => {
    expect(feedbackHead(0)).toBe('Feedback')
    expect(feedbackHead(3)).toBe('Feedback (3)')
    const list = readFeedback(answer)!
    expect(replyTo(list[0]!)).toBe('mailto:b@example.test?subject=Your%20HissyPad%20feedback')
    expect(replyTo(list[1]!)).toBeNull()
  })
})
