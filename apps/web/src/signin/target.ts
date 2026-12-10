// Where the sign-in page's emailed link goes back to: one of the apps' own links, or this
// site. Anything else is refused, so the page cannot be used to send a link that lands
// somewhere else (Supabase's redirect list checks too; this is the first gate).
export const APP_LINKS = ['hissypad://auth'] as const

export function signinTarget(search: string, origin: string): string {
  const to = new URLSearchParams(search).get('to')
  if (to && (APP_LINKS as readonly string[]).includes(to)) return to
  return origin
}

// What the page says once the link is sent: open it where the sign-in started.
export function sentNote(email: string, to: string): string {
  return to.startsWith('hissypad://')
    ? `Link sent to ${email}. Open it on the device you are signing in on: it opens HissyPad there. You can close this page.`
    : `Link sent to ${email}. Open it on this device.`
}
