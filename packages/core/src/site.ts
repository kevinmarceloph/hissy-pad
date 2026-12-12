// Where the web app lives: hissypad.com since 2026-12-12 (hissypad.marcelo.ph before, which
// still serves the same build). The Chrome extension (apps/chrome), the Mac app's
// Info.plist and the Telegram function's words repeat the address, since none of them
// can import this.
export const SITE = 'https://hissypad.com'

// The hosts the site was at before. A browser's storage is per address, so a page there
// sends its visitor on to SITE (the web's platform/moved.ts says when).
export const OLD_HOSTS: readonly string[] = ['hissypad.marcelo.ph']

// The same page on SITE for a page on one of the old hosts: its path, its query and its
// fragment as they were (a sign-in's way back and a capture tool's line are in those).
// Null for a page anywhere else.
export function movedUrl(href: string): string | null {
  // No URL here: core has no DOM, and the address is a page's own, so it is well formed.
  const m = /^https?:\/\/([^/?#:]+)(?::\d+)?([/?#].*)?$/i.exec(href)
  if (!m || !OLD_HOSTS.includes(m[1]!.toLowerCase())) return null
  const rest = m[2] ?? '/'
  return SITE + (rest.startsWith('/') ? rest : '/' + rest)
}
