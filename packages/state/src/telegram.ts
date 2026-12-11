// Settings > Telegram, on the web and the phone: link a Telegram chat to the account, so
// the bot (supabase/functions/telegram) answers from the account's lines and not the demo
// pad's. A link is a code from create_telegram_link_code(), good for fifteen minutes and
// once, opened as t.me/<bot>?start=<code>: Telegram hands it to the bot as /start <code>.
// Unlinking is unlink_telegram(). The app keeps nothing of this: the server has it all.
import type { SupabaseClient } from '@supabase/supabase-js'

// The bot's username, as made with BotFather, without the @ (Kevin, 2026-12-11). Empty
// hides the Telegram row in both apps.
export const TELEGRAM_BOT = 'hissypad_bot'

export const telegramReady = (bot = TELEGRAM_BOT) => bot.trim() !== ''

type Client = Pick<SupabaseClient, 'rpc' | 'from'>

// The link that opens the chat with the bot and links it. Null when the server said no.
export async function telegramLink(client: Client, bot = TELEGRAM_BOT): Promise<string | null> {
  const { data, error } = await client.rpc('create_telegram_link_code')
  if (error || typeof data !== 'string' || !/^tg_[0-9a-f]{32}$/.test(data)) return null
  return `https://t.me/${encodeURIComponent(bot.replace(/^@/, ''))}?start=${data}`
}

// How many chats are linked to the account (the policy shows the owner only their own).
// Null when it could not be read.
export async function telegramChats(client: Client): Promise<number | null> {
  const { data, error } = await client.from('telegram_chats').select('chat_id')
  if (error || !Array.isArray(data)) return null
  return data.length
}

// Takes every chat off the account; each goes back to the demo pad. How many there were.
export async function unlinkTelegram(client: Client): Promise<number | null> {
  const { data, error } = await client.rpc('unlink_telegram')
  return error || typeof data !== 'number' ? null : data
}

// What the row says under its name.
export function telegramSaid(linked: number | null): string {
  if (linked === null) return 'Ask a chat bot about your lines'
  if (linked === 0) return 'Ask a chat bot about your lines: not linked yet'
  return `Ask a chat bot about your lines: ${linked} ${linked === 1 ? 'chat' : 'chats'} linked`
}
