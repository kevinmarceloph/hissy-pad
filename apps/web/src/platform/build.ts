// Which build this page is, for the foot of Settings (core's build.ts has the words). The
// commit and the time are written in by vite.config.ts (`__BUILD__`); the tests have none.
// In the Mac app the shell says its own version, and the build is the live site's it fetched.
import { buildLines, type BuildInfo } from '@hissypad/core'
import { macShell } from './os'

declare const __BUILD__: { commit: string | null; built: number } | undefined

export function buildInfo(): BuildInfo {
  const build = typeof __BUILD__ === 'undefined' ? null : __BUILD__
  const shell = macShell()
  // A dev server has a time and no commit: its time is when it started, which says nothing.
  return { app: shell ? `Mac app ${shell.version}` : null, commit: build?.commit ?? null, built: build?.commit ? build.built : null }
}

export const when = (ms: number): string =>
  new Date(ms).toLocaleString(undefined, { year: 'numeric', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })

export const buildWords = (): string[] => buildLines(buildInfo(), when)
