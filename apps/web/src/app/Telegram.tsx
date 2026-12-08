import { useEffect, useRef, useState } from 'react'
import { TELEGRAM_BOT, telegramChats, telegramLink, telegramSaid, unlinkTelegram } from '@hissypad/state'
import type { SupabaseClient } from '@supabase/supabase-js'
import { supabase } from '../platform/supabase'

// Settings > Telegram: link a chat with the bot to this account (packages/state/src/
// telegram.ts). The link is made when asked for, since a code is good for fifteen minutes
// and once. Opened in a new tab, it starts Telegram with the code; the bot does the rest.
// The top bar mounts it when asked for, and it opens itself.
export function TelegramDialog({ onClose, bot = TELEGRAM_BOT, client = supabase }: { onClose: () => void; bot?: string; client?: Pick<SupabaseClient, 'rpc' | 'from'> | null }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [link, setLink] = useState<string | null>(null)
  const [linked, setLinked] = useState<number | null>(null)
  const [said, setSaid] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    dialog.current?.showModal?.()
    if (client) void telegramChats(client).then(setLinked)
  }, [client])
  const make = async () => {
    if (!client) return
    setBusy(true)
    const made = await telegramLink(client, bot)
    setBusy(false)
    setLink(made)
    setSaid(made ? '' : 'Could not make a link. Are you signed in and online?')
  }
  const unlink = async () => {
    if (!client) return
    const n = await unlinkTelegram(client)
    if (n === null) setSaid('Could not unlink. Are you online?')
    else {
      setLinked(0)
      setSaid(n === 0 ? 'No chat was linked.' : `Unlinked ${n} ${n === 1 ? 'chat' : 'chats'}: each is back on the demo pad.`)
    }
  }

  return (
    <dialog ref={dialog} className="import" aria-labelledby="telegram-title" onClose={onClose}>
      <form method="dialog">
        <h2 id="telegram-title">Telegram</h2>
        <p>Ask about your lines from a Telegram chat: what is on today, what is left in a pad, or where you wrote something down. The bot only reads; it cannot change anything.</p>
        <p>Claude answers. The lines a question touches are sent to it and kept with that conversation until it is deleted. /new in the chat starts another.</p>
        <p className="settings-says">{telegramSaid(linked)}</p>
        {link
          ? <p><a href={link} target="_blank" rel="noreferrer noopener" className="bookmarklet">Open @{bot.replace(/^@/, '')} in Telegram</a><br />The link works once, for fifteen minutes.</p>
          : null}
        {said && <p role="status">{said}</p>}
        <div className="actions">
          {linked !== null && linked > 0 && <button type="button" onClick={() => void unlink()}>Unlink</button>}
          <button type="button" onClick={() => void make()} disabled={busy || !client}>{link ? 'Make another link' : 'Link a chat'}</button>
          <button type="submit" className="primary">Close</button>
        </div>
      </form>
    </dialog>
  )
}
