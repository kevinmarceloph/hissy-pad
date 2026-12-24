// The rules of the feedback function (index.ts), with no Deno API and no import, so
// apps/web/src/feedback-mail.test.ts can run them: reading what the app asks, and the email
// a feedback becomes. The email holds what the feedback holds (the feedback migration): the
// words, the build they were typed in and who sent them, nothing of what is in the account.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

// The id of the feedback to email, or null when the request names none.
export function readAsk(body: unknown): string | null {
  if (body === null || typeof body !== 'object') return null
  const id = (body as Record<string, unknown>).id
  return typeof id === 'string' && UUID.test(id) ? id.toLowerCase() : null
}

export interface Row {
  message: string
  app: string
  created_at: string
}

// Resend's send-email body (POST https://api.resend.com/emails).
export interface Mail {
  from: string
  to: string[]
  subject: string
  text: string
  reply_to?: string
}

export const MAIL_API = 'https://api.resend.com/emails'
const SUBJECT_MAX = 60

// One line for the subject: the feedback's first words, cut at a word where it can be.
export function subject(message: string): string {
  const line = message.replace(/\s+/g, ' ').trim()
  if (line.length <= SUBJECT_MAX) return `HissyPad feedback: ${line}`
  const cut = line.slice(0, SUBJECT_MAX)
  const at = cut.lastIndexOf(' ')
  return `HissyPad feedback: ${(at > SUBJECT_MAX / 2 ? cut.slice(0, at) : cut).trimEnd()}…`
}

// An address a mail can go back to: one address, nothing that could add a header.
const address = (v: string | null | undefined): string | null =>
  typeof v === 'string' && /^[^\s<>,;"]+@[^\s<>,;"]+\.[^\s<>,;"]+$/.test(v) ? v : null

// The email for one feedback. An answer to it goes to whoever wrote (reply_to), when the
// account has an address.
export function mail(row: Row, email: string | null, from: string, to: string): Mail {
  const who = address(email)
  const foot = [`From ${who ?? 'an account with no email'}`, row.app, row.created_at].filter(Boolean).join('\n')
  return { from, to: [to], subject: subject(row.message), text: `${row.message}\n\n--\n${foot}\n`, ...(who ? { reply_to: who } : {}) }
}
