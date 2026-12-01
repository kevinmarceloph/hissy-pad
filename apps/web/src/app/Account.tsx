import { useEffect, useState, type FormEvent, type RefObject } from 'react'
import { usePad } from '@hissypad/state'
import { supabase } from '../platform/supabase'
import { requestSync, syncLine } from '@hissypad/state'
import { authRedirect, isMacApp } from '../platform/os'

// Whether this build has a server to sign in to; without one the menu offers no sign-in.
export const syncEnabled = supabase !== null

export async function signOut() {
  await supabase?.auth.signOut()
}

// The footer line: where the data lives right now and how the last sync went. The way in
// and out of syncing is in the top bar's menu (Kevin, 2026-12-01): SignInDialog and signOut.
export function Account() {
  const session = usePad((s) => s.session)
  const sync = usePad((s) => s.sync)
  const [online, setOnline] = useState(() => (typeof navigator === 'undefined' ? true : navigator.onLine))

  useEffect(() => {
    const on = () => setOnline(true)
    const off = () => setOnline(false)
    window.addEventListener('online', on)
    window.addEventListener('offline', off)
    return () => {
      window.removeEventListener('online', on)
      window.removeEventListener('offline', off)
    }
  }, [])

  if (!syncEnabled) return <span>{isMacApp() ? 'Saved on this Mac only.' : 'Saved in this browser only.'}</span>
  if (!session) return <span>{isMacApp() ? 'Saved on this Mac.' : 'Saved in this browser.'} Sign in from the menu to sync across devices.</span>

  const line = syncLine(sync, online)

  return (
    <span className="account">
      <span aria-live="polite">{line}</span>
      {sync?.state === 'error' && <button type="button" className="link" onClick={requestSync}>Retry</button>}
      <span className="who">{session.user.email}</span>
    </span>
  )
}

// The sign-in form, opened from the menu's "Sign in…".
export function SignInDialog({ dialog }: { dialog: RefObject<HTMLDialogElement | null> }) {
  const [email, setEmail] = useState('')
  const [note, setNote] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function sendLink(e: FormEvent) {
    e.preventDefault()
    if (!supabase) return
    setBusy(true)
    const { error } = await supabase.auth.signInWithOtp({ email, options: { emailRedirectTo: authRedirect() } })
    setBusy(false)
    setNote(error ? error.message : `Link sent to ${email}. Open it on this ${isMacApp() ? 'Mac: it comes back to this window' : 'device'}.`)
  }

  async function google() {
    if (!supabase) return
    const { error } = await supabase.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: authRedirect() } })
    if (error) setNote(error.message)
  }

  return (
    <dialog ref={dialog} className="import" aria-labelledby="signin-title" onClose={() => setNote(null)}>
      <form onSubmit={sendLink}>
        <h2 id="signin-title">Sign in</h2>
        <p>Your lines stay {isMacApp() ? 'on this Mac' : 'in this browser'} either way. Signing in copies them to your account and keeps every device the same.</p>
        <label className="field">
          <span>Email for a magic link</span>
          <input type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" />
        </label>
        {note && <p role="status">{note}</p>}
        <div className="actions">
          <button type="button" onClick={() => dialog.current?.close()}>Cancel</button>
          <button type="button" onClick={google}>Continue with Google</button>
          <button type="submit" className="primary" disabled={busy || !email}>Send link</button>
        </div>
      </form>
    </dialog>
  )
}
