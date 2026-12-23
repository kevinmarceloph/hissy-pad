// The connect page's rules (connect.html), with no DOM so a test can run them: who is
// asking, and what goes back to them. docs/API.md says it to the sites that use it.
//
//   /connect.html?redirect_uri=<a page of the site>&state=<anything>
//   back: <redirect_uri>#token=hp_...&api=<the API's address>&state=<the same>
//     or: <redirect_uri>#error=access_denied&state=<the same>
//
// What goes back is after the #, so it is in no request and no server's log.

export interface Ask {
  back: string   // where to go back to, with no fragment
  site: string   // its host: what the person is shown and what the connection is called
  state: string
}

const LOCAL = /^(localhost|127\.0\.0\.1|\[::1\])$/

// Null when the address is not one to hand a token to: https, or http on the person's own
// machine. The host is all the page says of a site, since a name a site gives itself could
// be anybody's.
export function readAsk(search: string): Ask | null {
  const q = new URLSearchParams(search)
  let u: URL
  try { u = new URL(q.get('redirect_uri') ?? '') } catch { return null }
  if (u.protocol !== 'https:' && !(u.protocol === 'http:' && LOCAL.test(u.hostname))) return null
  if (u.username || u.password) return null
  u.hash = ''
  return { back: u.toString(), site: u.host, state: (q.get('state') ?? '').slice(0, 500) }
}

const withFragment = (ask: Ask, said: Record<string, string>) =>
  `${ask.back}#${new URLSearchParams({ ...said, ...(ask.state ? { state: ask.state } : {}) }).toString()}`

export const grantedUrl = (ask: Ask, token: string, api: string) => withFragment(ask, { token, api })
export const deniedUrl = (ask: Ask) => withFragment(ask, { error: 'access_denied' })
