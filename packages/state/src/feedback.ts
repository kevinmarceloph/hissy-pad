// Settings > Feedback…, on the web and the phone: a few words for whoever runs HissyPad
// (PLAN.md, "Feedback"). A signed-in account sends them to the server (send_feedback(), the
// feedback migration), which keeps them with the account so they can be answered, and the
// admin page lists them; the `feedback` function also emails each one to whoever runs the
// service. A device with no account sends nothing to the server: it is
// offered an email with the same words. What goes with the words is which build they were
// typed in, never anything of what is in the account; the privacy page says so.
import type { SupabaseClient } from '@supabase/supabase-js'

// The most the server keeps of one feedback (the table's check).
export const FEEDBACK_MAX = 4000
// Where a device with no account writes to: the address on the privacy page.
export const FEEDBACK_MAIL = 'kevin@marcelo.ph'

// `functions` is asked for the email (the `feedback` function); a stand-in may leave it out.
type Client = Pick<SupabaseClient, 'rpc'> & Partial<Pick<SupabaseClient, 'functions'>>

// 'empty': nothing was typed. 'full': the account has sent as many as one account can.
// 'failed': not signed in, offline, or a server from before the migration.
export type FeedbackSent = 'sent' | 'empty' | 'full' | 'failed'

// The build's lines as the foot of Settings has them (buildWords), as one line.
export const feedbackApp = (lines: string[]): string => lines.map((l) => l.trim()).filter(Boolean).join(' · ').slice(0, 300)

export async function sendFeedback(client: Client | null, text: string, app = ''): Promise<FeedbackSent> {
  const message = text.trim().slice(0, FEEDBACK_MAX)
  if (!message) return 'empty'
  if (!client) return 'failed'
  try {
    const { data, error } = await client.rpc('send_feedback', { message, app })
    if (!error) {
      // Kept. The email to whoever runs the service is asked for and not waited on: the
      // feedback is on the admin page whether or not the mail goes out.
      if (typeof data === 'string') void mailFeedback(client, data)
      return 'sent'
    }
    // 54000: the row cap's word (enforce_row_cap).
    return error.code === '54000' ? 'full' : 'failed'
  } catch {
    return 'failed'
  }
}

async function mailFeedback(client: Client, id: string): Promise<void> {
  try {
    await client.functions?.invoke('feedback', { method: 'POST', body: { id } })
  } catch { /* the table has it */ }
}

// What each outcome says under the form.
export function feedbackSaid(sent: FeedbackSent): string {
  if (sent === 'sent') return 'Sent. Thank you.'
  if (sent === 'empty') return 'Type something first.'
  if (sent === 'full') return `This account has sent as much feedback as it can. Write to ${FEEDBACK_MAIL} instead.`
  return 'Could not send it. Are you online?'
}

// The email a device with no account sends instead: the words, then the build under them.
export function feedbackMailto(text: string, app = ''): string {
  const body = [text.trim(), app.trim()].filter(Boolean).join('\n\n')
  return `mailto:${FEEDBACK_MAIL}?subject=${encodeURIComponent('HissyPad feedback')}${body ? `&body=${encodeURIComponent(body)}` : ''}`
}
