// Which build this is, in words, for the foot of Settings (2026-12-15: "this Oppo might be
// in 0.1.0"): the app's own version where there is an app around the bundle (the phone, the
// Mac shell), then the bundle: an update's id and channel on the phone, the commit it was
// made from and when. Each platform reads what it has (the web's `__BUILD__` from
// vite.config.ts, the phone's expo-updates) and hands it here, so the words are one set.
export interface BuildInfo {
  /** The app around the bundle, as it is said: "Version 0.2.0 for Android", "Mac app 0.4.0". Null on the web. */
  app: string | null
  /** The commit the bundle was made from, as long as it came. */
  commit: string | null
  /** When the bundle was made, in ms. */
  built: number | null
  /** The phone only: the update the app is running, or null while it runs the bundle the build came with. */
  update?: { id: string | null; channel: string | null } | null
}

const short = (id: string, n: number) => id.replace(/-/g, '').slice(0, n)

export function buildLines(b: BuildInfo, when: (ms: number) => string): string[] {
  const bundle = b.update === undefined
    ? 'Web build'
    : b.update === null
      ? 'No update yet: the bundle the build came with'
      : [`Update`, b.update.id ? short(b.update.id, 8) : null, b.update.channel ? `on ${b.update.channel}` : null].filter(Boolean).join(' ')
  const known = b.commit !== null || b.built !== null || !!b.update
  const second = known
    ? [bundle, b.commit ? `commit ${short(b.commit, 7)}` : null, b.built !== null ? when(b.built) : null].filter(Boolean).join(' · ')
    : b.update === undefined ? 'Development build' : bundle
  return b.app ? [b.app, second] : [second]
}

// Is there a newer one (Kevin, 2026-12-23: "make the version/build line check")? Each
// platform asks its own source (the site's build.json, expo-updates) and says one of these;
// the words and the link under the build's lines are one set here.
export type BuildCheck = 'checking' | 'current' | 'newer' | 'failed'

/** The site's build.json beside what this page was built as: newer only when it is another commit, made later. */
export function siteIsNewer(mine: { commit: string | null; built: number | null }, site: unknown): boolean | null {
  if (typeof site !== 'object' || site === null) return null
  const { commit, built } = site as { commit?: unknown; built?: unknown }
  if (typeof commit !== 'string' || !commit || typeof built !== 'number') return null
  return commit !== mine.commit && built > (mine.built ?? 0)
}

/** What the line says, and what its link does and is called. `how` is the way in: a page is refreshed, an app restarted. */
export function checkWords(check: BuildCheck, how: 'refresh' | 'restart'): { says: string; link: string | null; does: 'update' | 'check' | null } {
  if (check === 'checking') return { says: 'Checking for a newer build…', link: null, does: null }
  if (check === 'newer') return { says: 'A newer build is ready.', link: how === 'refresh' ? 'Refresh to update' : 'Restart to update', does: 'update' }
  if (check === 'current') return { says: 'This is the newest build.', link: 'Check again', does: 'check' }
  return { says: 'Could not check for a newer build.', link: 'Check again', does: 'check' }
}
