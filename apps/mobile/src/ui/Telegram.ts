// The menu's Telegram row: link a Telegram chat to the account, so the bot answers from
// its lines (packages/state/src/telegram.ts; the web's is apps/web/src/app/Telegram.tsx).
// A question through menu(), not a screen: there is a count, a link to open and an unlink.
import { Linking } from 'react-native'
import { telegramChats, telegramLink, telegramSaid, unlinkTelegram } from '@hissypad/state'
import { supabase } from '../supabase'
import { menu } from './Menu'

const ABOUT = 'The bot only reads. Claude answers: the lines a question touches are sent to it and kept with that conversation until it is deleted.'

export async function openTelegram(): Promise<void> {
  if (!supabase) return
  const client = supabase
  const linked = await telegramChats(client)
  const link = async () => {
    const url = await telegramLink(client)
    if (url) await Linking.openURL(url)
    else menu('Telegram', 'Could not make a link. Are you signed in and online?', [{ text: 'OK' }])
  }
  const unlink = async () => {
    const n = await unlinkTelegram(client)
    menu('Telegram', n === null ? 'Could not unlink. Are you online?' : n === 0 ? 'No chat was linked.' : `Unlinked ${n} ${n === 1 ? 'chat' : 'chats'}.`, [{ text: 'OK' }])
  }
  menu('Telegram', `${telegramSaid(linked)}.\n\n${ABOUT}`, [
    { text: 'Link a chat', onPress: () => void link() },
    ...(linked ? [{ text: 'Unlink', style: 'destructive' as const, onPress: () => void unlink() }] : []),
    { text: 'Cancel', style: 'cancel' as const },
  ])
}
