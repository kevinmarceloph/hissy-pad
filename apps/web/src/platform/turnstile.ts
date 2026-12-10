// Cloudflare Turnstile on the email sign-in (Going public, 2026-12-08). Supabase checks the
// token when captcha is on in its auth settings (Authentication > Attack Protection), so a
// sign-in link can only be asked for by a person. With no VITE_TURNSTILE_SITE_KEY the build
// asks for no token, as before; turn the dashboard's captcha on only after the key ships.
// Google sign-in needs none: Supabase does not check a captcha there, and Google is a gate.
export const TURNSTILE_SITE_KEY = (import.meta.env.VITE_TURNSTILE_SITE_KEY as string | undefined) || null

type Turnstile = {
  render(el: HTMLElement, opts: { sitekey: string; callback: (token: string) => void; 'expired-callback': () => void; 'error-callback': () => void; theme?: 'auto' }): string
  reset(id: string): void
  remove(id: string): void
}
declare global {
  interface Window { turnstile?: Turnstile }
}

let loading: Promise<Turnstile> | null = null
function load(): Promise<Turnstile> {
  return (loading ??= new Promise<Turnstile>((resolve, reject) => {
    if (window.turnstile) return resolve(window.turnstile)
    const s = document.createElement('script')
    s.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit'
    s.async = true
    s.onload = () => (window.turnstile ? resolve(window.turnstile) : reject(new Error('Turnstile did not load')))
    s.onerror = () => {
      loading = null
      reject(new Error('Turnstile did not load'))
    }
    document.head.appendChild(s)
  }))
}

// Draws the challenge in `el` and hands each token to `onToken` (null when it expires or
// fails). Returns a reset (a token works once: call it after each send) and a remove.
export async function mountTurnstile(el: HTMLElement, onToken: (token: string | null) => void): Promise<{ reset(): void; remove(): void }> {
  if (!TURNSTILE_SITE_KEY) throw new Error('No Turnstile key in this build')
  const t = await load()
  const id = t.render(el, {
    sitekey: TURNSTILE_SITE_KEY,
    theme: 'auto',
    callback: (token) => onToken(token),
    'expired-callback': () => onToken(null),
    'error-callback': () => onToken(null),
  })
  return {
    reset: () => { onToken(null); t.reset(id) },
    remove: () => t.remove(id),
  }
}
