// The admin page's feedback list (admin.html): reading what admin_feedback() answers (the
// feedback migration). No DOM here, so feedback.test.ts can run it. What a feedback holds is
// what the privacy page says it holds: a new field is a change to that page.
export interface Feedback {
  id: string
  userId: string
  email: string // '' for an account with none
  message: string
  app: string // which build it was typed in, '' when it did not say
  createdAt: string
}

const text = (v: unknown) => (typeof v === 'string' ? v : '')

function readOne(v: unknown): Feedback | null {
  if (v === null || typeof v !== 'object') return null
  const f = v as Record<string, unknown>
  if (typeof f.id !== 'string' || typeof f.message !== 'string' || typeof f.created_at !== 'string' || Number.isNaN(Date.parse(f.created_at))) return null
  return { id: f.id, userId: text(f.user_id), email: text(f.email), message: f.message, app: text(f.app), createdAt: f.created_at }
}

// Null when the answer is not the list (a server from before the function, an error's body).
export function readFeedback(data: unknown): Feedback[] | null {
  if (data === null || typeof data !== 'object') return null
  const list = (data as Record<string, unknown>).feedback
  if (!Array.isArray(list)) return null
  return list.map(readOne).filter((f): f is Feedback => f !== null)
}

// The heading's count: "Feedback", "Feedback (3)".
export const feedbackHead = (n: number): string => (n === 0 ? 'Feedback' : `Feedback (${n.toLocaleString('en-US')})`)

// The address that starts an answer: an email to whoever wrote, quoting nothing.
export const replyTo = (f: Feedback): string | null =>
  f.email ? `mailto:${f.email}?subject=${encodeURIComponent('Your HissyPad feedback')}` : null
