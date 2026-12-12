// The sign-in page (signin.html): the email sign-in with Turnstile, for the apps that cannot
// draw the challenge themselves. The phone opens it in its browser sheet and the Mac app in
// the browser (Kevin, 2026-12-08: the phone signs in through the site); the emailed link
// comes back to the app through hissypad://auth, as before. No React and no store.
import { supabase } from '../platform/supabase'
import { mountTurnstile, TURNSTILE_SITE_KEY } from '../platform/turnstile'
import { sentNote, signinTarget } from './target'
import { leaveIfMoved } from '../platform/moved'
import '../styles.css'

// At the address of before (a phone build from before opens it there): on to the site as it is.
leaveIfMoved()

try {
  const theme = localStorage.getItem('hissypad.theme')
  if (theme === 'light' || theme === 'dark') document.documentElement.dataset.theme = theme
} catch { /* the device's own */ }

const to = signinTarget(location.search, location.origin)
const form = document.getElementById('signin') as HTMLFormElement
const email = document.getElementById('email') as HTMLInputElement
const send = document.getElementById('send') as HTMLButtonElement
const note = document.getElementById('note')!
const challenge = document.getElementById('challenge')!

let token: string | null = null
let widget: { reset(): void } | null = null
const ready = () => {
  if (!supabase) return void (send.disabled = true)
  send.disabled = email.value.trim() === '' || (TURNSTILE_SITE_KEY !== null && token === null)
}
email.addEventListener('input', ready)

if (!supabase) {
  note.textContent = 'This copy of HissyPad has no server to sign in to.'
  send.disabled = true
} else if (TURNSTILE_SITE_KEY) {
  mountTurnstile(challenge, (t) => { token = t; ready() })
    .then((w) => (widget = w))
    .catch(() => (note.textContent = 'The check that you are a person did not load. Try again in a moment.'))
}
ready()

form.addEventListener('submit', async (e) => {
  e.preventDefault()
  if (!supabase || send.disabled) return
  send.disabled = true
  const address = email.value.trim()
  const { error } = await supabase.auth.signInWithOtp({
    email: address,
    options: { emailRedirectTo: to, ...(token ? { captchaToken: token } : {}) },
  })
  note.textContent = error ? error.message : sentNote(address, to)
  widget?.reset()
  ready()
})
