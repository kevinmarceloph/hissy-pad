import { describe, expect, it } from 'vitest'
import { telegramChats, telegramLink, telegramReady, telegramSaid, unlinkTelegram } from './telegram'

// A stand-in for the Supabase client: the answers the two calls get.
const client = (rpc: Record<string, { data: unknown; error: unknown }>, chats: { data: unknown; error: unknown } = { data: [], error: null }) => ({
  rpc: async (fn: string) => rpc[fn] ?? { data: null, error: { message: 'no such function' } },
  from: () => ({ select: async () => chats }),
}) as never

const CODE = 'tg_' + '0123456789abcdef'.repeat(2)

describe('Settings > Telegram', () => {
  it('is shown only once the bot has a name', () => {
    expect(telegramReady('')).toBe(false)
    expect(telegramReady('HissyPadBot')).toBe(true)
  })

  it('the link opens the bot with the code, which reaches it as /start <code>', async () => {
    expect(await telegramLink(client({ create_telegram_link_code: { data: CODE, error: null } }), '@HissyPadBot'))
      .toBe(`https://t.me/HissyPadBot?start=${CODE}`)
  })

  it('no link when the server says no, or answers with something that is not a code', async () => {
    expect(await telegramLink(client({ create_telegram_link_code: { data: null, error: { message: 'Not signed in' } } }), 'B')).toBeNull()
    expect(await telegramLink(client({ create_telegram_link_code: { data: 'tg_short', error: null } }), 'B')).toBeNull()
  })

  it('counts the chats linked, and says so', async () => {
    expect(await telegramChats(client({}, { data: [{ chat_id: 1 }, { chat_id: 2 }], error: null }))).toBe(2)
    expect(await telegramChats(client({}, { data: null, error: { message: 'offline' } }))).toBeNull()
    expect(telegramSaid(null)).toBe('Ask a chat bot about your lines')
    expect(telegramSaid(0)).toContain('not linked yet')
    expect(telegramSaid(1)).toContain('1 chat linked')
    expect(telegramSaid(3)).toContain('3 chats linked')
  })

  it('unlinking says how many chats it took off', async () => {
    expect(await unlinkTelegram(client({ unlink_telegram: { data: 2, error: null } }))).toBe(2)
    expect(await unlinkTelegram(client({}))).toBeNull()
  })
})
