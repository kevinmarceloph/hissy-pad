import { useEffect, useRef, useState } from 'react'
import { SITE } from '@hissypad/core'
import { canManage, canSubscribe, planRead, portalLink, refreshPlan, SYNC_PRICE, syncSaid, syncStatus, type PaddleKeys, type SyncStatus } from '@hissypad/state'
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

  useEffect(() => {
    dialog.current?.showModal?.()
    if (client) void syncStatus(client).then((s) => { setStatus(s); setRead(true); if (s) planRead(s) })
  }, [client])

  const subscribe = async () => {
    if (!keys) return
    setBusy(true)
    const opened = await checkout(keys, user, () => {
      showToast('Thank you. Sync is paid for; it can take a minute to show here.')
      // Paddle's webhook writes the subscription a moment after the checkout says so.
      for (const ms of [4000, 15_000, 45_000]) setTimeout(() => void refreshPlan(), ms)
    })
    setBusy(false)
    if (opened) dialog.current?.close()
    else setSaid('Could not open the checkout. Are you online?')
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
        <p>Signed in, every device shows the same pads and hours. HissyPad on one device is free for as long as you like; sync is {SYNC_PRICE} after 30 free days, and you can cancel any time.</p>
        <p role="status">{read ? syncSaid(status) : 'Reading your subscription…'}</p>
        <p>Payments are handled by Paddle, which sells the subscription and sends the receipts. If you stop paying, your devices stop sending changes to each other and nothing else stops: your lines stay on each device, and export still works.</p>
        {said && <p role="alert">{said}</p>}
        <div className="actions">
          {canManage(status) && <button type="button" onClick={() => void manage()} disabled={busy}>Manage…</button>}
          {canSubscribe(status) && keys && (mac
            ? <a className="bookmarklet" href={`${SITE}/#settings`} target="_blank" rel="noopener">Subscribe on hissypad.com</a>
            : <button type="button" onClick={() => void subscribe()} disabled={busy}>Subscribe…</button>)}
          <button type="submit" className="primary">Close</button>
        </div>
      </form>
    </dialog>
  )
}
