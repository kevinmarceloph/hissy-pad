import { useEffect, useRef, useState } from 'react'
import { cmdLeaveDevice, DEVICES_SAY, deviceSays, LEFT_SAYS, myDevices, signedOutSaid, signOutAsks, signOutDevice, takeLeftNote, type Device } from '@hissypad/state'
import type { SupabaseClient } from '@supabase/supabase-js'
import { supabase } from '../platform/supabase'

// Settings > Devices…: where the account is signed in (packages/state/src/devices.ts), this
// device first, each with a way to sign it out. Signing one out also empties it: the
// button asks once more in place, and the device itself is emptied the next time it asks
// the server (at once if it is open). This device's own row signs out and empties here.
// The top bar mounts it when asked for, and it opens itself.
export function DevicesDialog({ onClose, client = supabase, leave = cmdLeaveDevice }: { onClose: () => void; client?: Pick<SupabaseClient, 'rpc'> | null; leave?: () => Promise<void> }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [list, setList] = useState<Device[] | null | 'failed'>(null)
  const [asking, setAsking] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [said, setSaid] = useState('')

  const load = async () => setList((await myDevices(client)) ?? 'failed')
  useEffect(() => {
    dialog.current?.showModal?.()
    void load()
  }, [])

  const signOut = async (d: Device) => {
    setBusy(true)
    if (d.here) return void leave()
    const how = await signOutDevice(client, d.id)
    setBusy(false)
    setAsking(null)
    setSaid(signedOutSaid(how, d))
    if (how !== 'failed') await load()
  }

  return (
    <dialog ref={dialog} className="import devices" aria-labelledby="devices-title" onClose={onClose}>
      <form method="dialog">
        <h2 id="devices-title">Devices</h2>
        <p>{DEVICES_SAY}</p>
        {list === null && <p role="status">Reading…</p>}
        {list === 'failed' && <p role="alert">Could not read the list. Are you online?</p>}
        {Array.isArray(list) && (
          <ul className="devices-list" aria-label="Devices">
            {list.map((d) => (
              <li key={d.id}>
                <span className="device-text">
                  <span className="device-name">{d.name}{d.here && <span className="device-here"> · this device</span>}</span>
                  <span className="settings-says">{deviceSays(d)}</span>
                  {asking === d.id && <span className="device-asks" role="alert">{signOutAsks(d)}</span>}
                </span>
                {asking === d.id ? (
                  <span className="device-buttons">
                    <button type="button" className="link" onClick={() => setAsking(null)} disabled={busy}>Keep</button>
                    <button type="button" className="link danger" onClick={() => void signOut(d)} disabled={busy} aria-label={`Sign out ${d.here ? 'this device' : d.name} and empty it`}>{busy ? 'Signing out…' : 'Sign out and empty'}</button>
                  </span>
                ) : (
                  <button type="button" className="link" onClick={() => { setAsking(d.id); setSaid('') }} aria-label={`Sign out ${d.here ? 'this device' : d.name}`}>Sign out</button>
                )}
              </li>
            ))}
          </ul>
        )}
        {said && <p role="status">{said}</p>}
        <div className="actions">
          <button type="submit" className="primary">Close</button>
        </div>
      </form>
    </dialog>
  )
}

// What a device says once after it was signed out from another and emptied: why the pad is
// empty, and the way back in. The top bar mounts it; it is nothing until the note is there.
export function LeftDialog({ onSignIn, take = takeLeftNote }: { onSignIn: () => void; take?: () => Promise<boolean> }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [left, setLeft] = useState(false)
  useEffect(() => {
    let on = true
    void take().then((yes) => { if (on && yes) setLeft(true) })
    return () => { on = false }
  }, [take])
  useEffect(() => { if (left) dialog.current?.showModal?.() }, [left])
  if (!left) return null
  return (
    <dialog ref={dialog} className="import" aria-labelledby="left-title" onClose={() => setLeft(false)}>
      <form method="dialog">
        <h2 id="left-title">Signed out</h2>
        <p>{LEFT_SAYS}</p>
        <div className="actions">
          <button type="submit">Close</button>
          <button type="button" className="primary" onClick={() => { dialog.current?.close(); onSignIn() }}>Sign in…</button>
        </div>
      </form>
    </dialog>
  )
}
