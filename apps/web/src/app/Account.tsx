import { useEffect, useRef, useState, type FormEvent, type RefObject } from 'react'
import { SITE } from '@hissypad/core'
import { usePad } from '@hissypad/state'
import { supabase } from '../platform/supabase'
import { cmdDismissSyncNudge, requestSync, syncLine, syncNudgeDue, useSyncPaused, useWelcome } from '@hissypad/state'
import { PADDLE_KEYS } from '../platform/paddle'
import { authRedirect, isMacApp } from '../platform/os'
import { mountTurnstile, TURNSTILE_SITE_KEY } from '../platform/turnstile'

// The Mac app cannot draw Turnstile (its page is not on the site's address), so with a key its
// email sign-in is the site's sign-in page, in the browser; the link comes back through
// hissypad://auth as before.
const SIGNIN_PAGE = SITE + '/signin.html?to=' + encodeURIComponent('hissypad://auth')
const viaSite = () => isMacApp() && TURNSTILE_SITE_KEY !== null

// Whether this build has a server to sign in to; without one Settings offers no sign-in.
export const syncEnabled = supabase !== null

// This device only (2026-12-24): the others stay signed in, and each can be signed out from
// Settings > Devices. With no scope the auth server ends every session of the account.
export async function signOut() {
  await supabase?.auth.signOut({ scope: 'local' })
}

// The footer line: where the data lives right now and how the last sync went. The way in
// and out of syncing is in the top bar's menu (Kevin, 2026-12-01): SignInDialog and signOut.
export function Account() {
  const session = usePad((s) => s.session)
  const sync = usePad((s) => s.sync)
  const paused = useSyncPaused()
  const [online, setOnline] = useState(() => (typeof navigator === 'undefined' ? true : navigator.onLine))
  // The one nudge to sign in (state/welcome.ts): once the person has typed lines worth
  // keeping, this line says where they are and offers the way. Either answer is the last.
  const nudge = usePad((s) => syncNudgeDue(s, useWelcome.getState()))
  const answered = useWelcome((s) => s.nudge)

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
  if (!session && nudge && answered) {
    const signIn = () => {
      cmdDismissSyncNudge()
      window.dispatchEvent(new CustomEvent('hissypad:menu', { detail: 'signin' }))
    }
    return (
      <span className="account nudge" role="status">
        <span>Your lines are saved {isMacApp() ? 'on this Mac' : 'in this browser'} only. Sign in to have them on every device.</span>
        <button type="button" className="link" onClick={signIn}>Sign in</button>
        <button type="button" className="link" onClick={cmdDismissSyncNudge}>Not now</button>
      </span>
    )
  }
  if (!session) return <span>{isMacApp() ? 'Saved on this Mac.' : 'Saved in this browser.'} Sign in from Settings to sync across devices.</span>

  const line = syncLine(sync, online, paused)

  return (
    <span className="account">
      <span aria-live="polite">{line}</span>
      {sync?.state === 'error' && <button type="button" className="link" onClick={requestSync}>Retry</button>}
      {paused && PADDLE_KEYS && <button type="button" className="link" onClick={() => window.dispatchEvent(new CustomEvent('hissypad:menu', { detail: 'sync' }))}>Subscribe…</button>}
      <span className="who">{session.user.email}</span>
    </span>
  )
}

// The sign-in form, opened from Settings' "Sign in…".
export function SignInDialog({ dialog }: { dialog: RefObject<HTMLDialogElement | null> }) {
  const [email, setEmail] = useState('')
  const [note, setNote] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  // Turnstile (platform/turnstile.ts): drawn the first time the email field is used, and a
  // new token asked for after each send.
  const challenge = useRef<HTMLDivElement>(null)
  const widget = useRef<Promise<{ reset(): void; remove(): void }> | null>(null)
  const [token, setToken] = useState<string | null>(null)
  const needsToken = TURNSTILE_SITE_KEY !== null && !viaSite()
  const startChallenge = () => {
    if (!needsToken || widget.current || !challenge.current) return
    widget.current = mountTurnstile(challenge.current, setToken)
    widget.current.catch(() => {
      widget.current = null
      setNote('The check that you are a person did not load. Try again in a moment.')
    })
  }
  useEffect(() => () => { void widget.current?.then((w) => w.remove()) }, [])

  // A sign-in that comes back to this page (the Mac app's hissypad://auth, from Google or an
  // emailed link, platform/mac.ts) finds this dialog still open: nothing reloaded. It closes
  // when the session arrives (Kevin, 2026-12-26).
  const signedIn = usePad((s) => s.session !== null)
  useEffect(() => {
    if (signedIn && dialog.current?.open) dialog.current.close()
  }, [signedIn, dialog])

  async function sendLink(e: FormEvent) {
    e.preventDefault()
    if (!supabase) return
    if (viaSite()) {
      window.open(SIGNIN_PAGE, '_blank')
      return setNote('Finish in your browser. The emailed link comes back to this window.')
    }
    setBusy(true)
    const { error } = await supabase.auth.signInWithOtp({ email, options: { emailRedirectTo: authRedirect(), ...(token ? { captchaToken: token } : {}) } })
    setBusy(false)
    void widget.current?.then((w) => w.reset())
    setNote(error ? error.message : `Link sent to ${email}. Open it on this ${isMacApp() ? 'Mac: it comes back to this window' : 'device'}.`)
  }

  async function oauth(provider: 'google' | 'apple') {
    if (!supabase) return
    const { error } = await supabase.auth.signInWithOAuth({ provider, options: { redirectTo: authRedirect() } })
    if (error) setNote(error.message)
  }

  return (
    <dialog ref={dialog} className="import signin-dialog" aria-labelledby="signin-title" onClose={() => setNote(null)}>
      <form onSubmit={sendLink}>
        <h2 id="signin-title">Sign in</h2>
        <p>Your lines stay {isMacApp() ? 'on this Mac' : 'in this browser'} either way. Signing in copies them to your account and keeps every device the same.</p>
        {viaSite() ? (
          <p>The email sign-in opens in your browser, which checks that you are a person.</p>
        ) : (
          <label className="field">
            <span>Email for a magic link</span>
            <input type="email" required autoComplete="email" value={email} onFocus={startChallenge} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" />
          </label>
        )}
        <div ref={challenge} className="challenge" />
        {note && <p role="status">{note}</p>}
        <p className="signin-legal">By signing in you agree to the <a href={isMacApp() ? SITE + '/terms.html' : '/terms.html'} target="_blank" rel="noopener">terms</a> and the <a href={isMacApp() ? SITE + '/privacy.html' : '/privacy.html'} target="_blank" rel="noopener">privacy page</a>.</p>
        <div className="actions">
          <button type="button" onClick={() => dialog.current?.close()}>Cancel</button>
          <button type="button" onClick={() => void oauth('apple')}>Continue with Apple</button>
          <button type="button" onClick={() => void oauth('google')}>Continue with Google</button>
          <button type="submit" className="primary" disabled={viaSite() ? false : busy || !email || (needsToken && token === null)}>{viaSite() ? 'Email link…' : 'Send link'}</button>
        </div>
      </form>
    </dialog>
  )
}
