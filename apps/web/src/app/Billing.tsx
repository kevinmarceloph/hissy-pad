import { useEffect, useRef, useState } from 'react'
import { SITE } from '@hissypad/core'
import { canManage, canSubscribe, canUpgrade, CHAT_PRICE, CHAT_YEAR_PRICE, planRead, portalLink, refreshPlan, sellsYearly, SYNC_PRICE, SYNC_YEAR_PRICE, syncSaid, syncStatus, upgradeToChat, type Cycle, type PaddleKeys, type SyncStatus, type Tier } from '@hissypad/state'
import type { SupabaseClient } from '@supabase/supabase-js'
import { isMacApp } from '../platform/os'
import { openCheckout, PADDLE_KEYS } from '../platform/paddle'
import { supabase } from '../platform/supabase'
import { showToast } from './toast'

// Settings > Sync: what the account's sync stands on (packages/state/src/billing.ts), the
// way to Paddle's checkout and, once subscribed, to Paddle's portal (cancel, card,
// invoices). The top bar mounts it when asked for, and it opens itself. Paddle's checkout
// is drawn over the page, under a modal dialog, so this one closes before it opens. The
// Mac app has no checkout (Paddle allows it on the site's address only): it links there.
// Where the build has the price of the plan with the chat (`keys.chat`), that plan is a
// second way to subscribe, and a subscription to sync alone can be moved up to it: Paddle
// charges the difference at once, so the button asks before it does.
// Where the build has a yearly price (`keys.year`, `keys.chatYear`), a choice over the
// buttons says which the checkout opens on, by the month unless the other is picked. A
// subscription moved up keeps the cycle it has: the function reads it from Paddle.
export function BillingDialog({ onClose, user, keys = PADDLE_KEYS, client = supabase, checkout = openCheckout, mac = isMacApp() }: {
  onClose: () => void
  user: { id: string; email?: string | null }
  keys?: PaddleKeys | null
  client?: Pick<SupabaseClient, 'rpc' | 'functions'> | null
  checkout?: typeof openCheckout
  mac?: boolean
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [status, setStatus] = useState<SyncStatus | null>(null)
  const [read, setRead] = useState(false)
  const [said, setSaid] = useState('')
  const [busy, setBusy] = useState(false)
  const [upgrading, setUpgrading] = useState(false)
  const [cycle, setCycle] = useState<Cycle>('month')

  useEffect(() => {
    dialog.current?.showModal?.()
    if (client) void syncStatus(client).then((s) => { setStatus(s); setRead(true); if (s) planRead(s) })
  }, [client])

  // Paddle's webhook writes the subscription a moment after Paddle says so.
  const readSoon = () => { for (const ms of [4000, 15_000, 45_000]) setTimeout(() => void refreshPlan(), ms) }
  const subscribe = async (tier: Tier = 'sync') => {
    if (!keys) return
    setBusy(true)
    const opened = await checkout(keys, user, () => {
      showToast(tier === 'chat' ? 'Thank you. Sync and Claude are paid for; it can take a minute to show here.' : 'Thank you. Sync is paid for; it can take a minute to show here.')
      readSoon()
    }, tier, cycle)
    setBusy(false)
    if (opened) dialog.current?.close()
    else setSaid('Could not open the checkout. Are you online?')
  }
  const upgrade = async () => {
    if (!client) return
    setBusy(true)
    const done = await upgradeToChat(client)
    setBusy(false)
    setUpgrading(false)
    if (!done) return setSaid('Could not change your subscription. Nothing was charged. Are you online?')
    showToast('Thank you. Claude is part of your plan; it can take a minute to show here.')
    readSoon()
    dialog.current?.close()
  }
  const manage = async () => {
    if (!client) return
    setBusy(true)
    const url = await portalLink(client)
    setBusy(false)
    if (url) window.open(url, '_blank', 'noopener')
    else setSaid('Could not open your subscription. Are you online?')
  }

  return (
    <dialog ref={dialog} className="import" aria-labelledby="billing-title" onClose={onClose}>
      <form method="dialog">
        <h2 id="billing-title">Sync</h2>
        <p>Signed in, every device shows the same pads and hours. HissyPad on one device is free for as long as you like; sync is {SYNC_PRICE}{keys?.year ? ` or ${SYNC_YEAR_PRICE}` : ''} after 30 free days, and you can cancel any time.</p>
        {keys?.chat && <p>With Claude, {CHAT_PRICE}{keys.chatYear ? ` or ${CHAT_YEAR_PRICE}` : ''}, sync included: a chat that reads your pads, takes a screenshot, and tidies, files and notes things when you ask.</p>}
        <p role="status">{read ? syncSaid(status) : 'Reading your subscription…'}</p>
        <p>Payments are handled by Paddle, which sells the subscription and sends the receipts. If you stop paying, your devices stop sending changes to each other and nothing else stops: your lines stay on each device, and export still works.</p>
        {said && <p role="alert">{said}</p>}
        {upgrading && <p role="status">Your plan becomes {CHAT_PRICE}{keys?.chatYear ? `, or ${CHAT_YEAR_PRICE} if you pay by the year` : ''}, and Paddle charges your card the difference for the rest of this period now.</p>}
        {canSubscribe(status) && sellsYearly(keys ?? null) && !mac && (
          <p className="billing-cycle" role="radiogroup" aria-label="Pay by">
            <label><input type="radio" name="billing-cycle" checked={cycle === 'month'} onChange={() => setCycle('month')} /> Pay by the month</label>
            <label><input type="radio" name="billing-cycle" checked={cycle === 'year'} onChange={() => setCycle('year')} /> Pay by the year</label>
          </p>
        )}
        <div className="actions">
          {canManage(status) && <button type="button" onClick={() => void manage()} disabled={busy}>Manage…</button>}
          {canSubscribe(status) && keys && (mac
            ? <a className="bookmarklet" href={`${SITE}/settings`} target="_blank" rel="noopener">Subscribe on hissypad.com</a>
            : <button type="button" onClick={() => void subscribe()} disabled={busy}>{keys.chat ? 'Subscribe to sync…' : 'Subscribe…'}</button>)}
          {canSubscribe(status) && keys?.chat && !mac && <button type="button" onClick={() => void subscribe('chat')} disabled={busy}>Subscribe with Claude…</button>}
          {canUpgrade(status, keys ?? null) && !mac && (upgrading
            ? <button type="button" onClick={() => void upgrade()} disabled={busy} title="Paddle charges the difference for the rest of this period now">Yes, add Claude</button>
            : <button type="button" onClick={() => setUpgrading(true)} disabled={busy}>Add Claude…</button>)}
          <button type="submit" className="primary">Close</button>
        </div>
      </form>
    </dialog>
  )
}
