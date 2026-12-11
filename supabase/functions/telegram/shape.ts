// The Telegram bot's rules that need nothing of Deno's: reading an update, telling a
// command from a question, and getting an answer into Telegram's shape. Tested from
// apps/web/src/telegram.test.ts, like capture's shape.ts.

export const MAX_QUESTION = 2000

export interface Incoming {
  update: number   // Telegram's update_id: they only go up, so a repeat is told by it
  chat: number
  text: string
}

// A text message in a private chat, or null. Groups, channels, edits, photos and the
// rest are not answered: a pad is one person's, and so is a chat with the bot.
export function readUpdate(body: unknown): Incoming | null {
  if (typeof body !== 'object' || body === null) return null
  const b = body as { update_id?: unknown; message?: { text?: unknown; chat?: { id?: unknown; type?: unknown } } }
  const m = b.message
  if (typeof b.update_id !== 'number' || !m || typeof m.text !== 'string') return null
  if (!m.chat || typeof m.chat.id !== 'number' || m.chat.type !== 'private') return null
  const text = m.text.trim()
  return text ? { update: b.update_id, chat: m.chat.id, text: text.slice(0, MAX_QUESTION) } : null
}

export type Command =
  | { kind: 'start'; code: string | null }
  | { kind: 'help' }
  | { kind: 'unlink' }
  | { kind: 'new' }
  | { kind: 'link' }
  | { kind: 'ask'; text: string }

// "/start tg_..." is what the link from the app's Settings opens the chat with.
export function command(text: string): Command {
  const m = /^\/([a-z]+)(?:@\w+)?(?:\s+(.*))?$/is.exec(text)
  if (!m) return { kind: 'ask', text }
  const rest = (m[2] ?? '').trim()
  switch (m[1]!.toLowerCase()) {
    case 'start': return { kind: 'start', code: /^tg_[0-9a-f]{32}$/.test(rest) ? rest : null }
    case 'help': return { kind: 'help' }
    case 'unlink': return { kind: 'unlink' }
    case 'new': return { kind: 'new' }
    case 'link': return { kind: 'link' }
    default: return rest ? { kind: 'ask', text: rest } : { kind: 'help' }
  }
}

// What starts every question, so the agent knows what "today" is. `start` is the
// account's day start (Hours' setting, 0-23).
export function nowLine(now: Date, tz: string, start = 0): string {
  const f = new Intl.DateTimeFormat('en-GB', {
    timeZone: tz, weekday: 'long', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(now)
  const p = (t: string) => f.find((x) => x.type === t)?.value ?? ''
  const at = `${p('weekday')} ${p('year')}-${p('month')}-${p('day')} ${p('hour')}:${p('minute')}, ${tz}`
  // Before the day start, Hours still has the day before as today (Kevin, 2026-11-30).
  if (Number(p('hour')) >= start) return `[${at}]`
  return `[${at}. Days start at ${String(start).padStart(2, '0')}:00, so today is still ${todayIn(now, tz, start)}]`
}

// The day it is, as Hours has it: with a day start, an hour before it is the day before.
export function todayIn(now: Date, tz: string, start = 0): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(now.getTime() - start * 3_600_000))
}

// Hours' day start as hour_settings keeps it ('day.start', a number as text), or 0.
export function readStart(value: unknown): number {
  const n = typeof value === 'string' && /^\d{1,2}$/.test(value.trim()) ? Number(value) : NaN
  return n >= 0 && n <= 23 ? n : 0
}

// Telegram takes 4096 characters a message. Cut at a line's end where there is one.
export const MAX_MESSAGE = 4096
export function chunks(text: string, max = MAX_MESSAGE): string[] {
  const out: string[] = []
  let rest = text.trim()
  while (rest.length > max) {
    let at = rest.lastIndexOf('\n', max)
    if (at < max / 2) at = rest.lastIndexOf(' ', max)
    if (at < max / 2) at = max
    out.push(rest.slice(0, at).trimEnd())
    rest = rest.slice(at).trimStart()
  }
  if (rest) out.push(rest)
  return out
}

// How a chat is linked: the app makes the link (packages/state/src/telegram.ts).
const HOW_TO_LINK = 'To ask about your own HissyPad instead, open the app (hissypad.marcelo.ph or the phone app), go to Settings > Telegram and press Link a chat. It opens this chat with a one-time code and links it.'

export const TEXT = {
  welcomeDemo: 'Hi. I answer questions about a HissyPad.\n\nThis chat is not linked to an account, so you are asking about a made-up demo pad. Try:\n- What is on today?\n- What do I still need to pack for Baguio?\n- What did I finish yesterday?\n- Find the line about the dentist\n\n' + HOW_TO_LINK,
  welcomeLinked: 'This chat is linked to your HissyPad. Ask me anything about your lines: what is on today, what is in a pad, or to find one.\n\n/new starts a fresh conversation. /unlink takes the link away.',
  linked: 'Linked. This chat now answers from your own HissyPad. Ask away.',
  badCode: 'That link has expired or was used already. Make a new one in HissyPad > Settings > Telegram.',
  unlinked: 'Unlinked. This chat is back on the demo pad.',
  link: HOW_TO_LINK,
  linkedAlready: 'This chat is already linked to your HissyPad. /unlink takes the link away.',
  notLinked: 'This chat is not linked to an account.\n\n' + HOW_TO_LINK,
  fresh: 'Started a new conversation.',
  help: 'Ask me about the lines in the pad, in your own words. I can search, list a pad, and say what a day holds. I cannot change anything.\n\n/new: forget this conversation\n/link: how to link this chat to your own HissyPad\n/unlink: take this chat off your account',
  busy: 'One at a time: I am still on your last question.',
  over: 'That is all the questions for today. Ask again tomorrow.',
  failed: 'Something went wrong on my side. Please ask again.',
  nothing: 'I have no answer for that.',
  off: 'The bot is not set up yet.',
} as const
