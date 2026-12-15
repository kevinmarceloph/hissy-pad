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
