// Which build this page is, for the foot of Settings (core's build.ts has the words). The
// commit and the time are written in by vite.config.ts (`__BUILD__`); the tests have none.
// In the Mac app the shell says its own version, and the build is the live site's it fetched.
import { buildLines, siteIsNewer, SITE, type BuildCheck, type BuildInfo } from '@hissypad/core'
import { isMacApp, macAsk, macShell } from './os'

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

// Is the site's build newer than this page? Null where there is nothing to ask about (a dev
// server, a test). A browser asks its own origin; the Mac app's page, served from the app's
// folder, asks the live site.
export const canCheck = (): boolean => buildInfo().commit !== null

export async function checkBuild(get: typeof fetch = fetch): Promise<BuildCheck> {
  try {
    const res = await get(`${isMacApp() ? SITE : ''}/build.json`, { cache: 'no-store' })
    if (!res.ok) return 'failed'
    const newer = siteIsNewer(buildInfo(), await res.json())
    return newer === null ? 'failed' : newer ? 'newer' : 'current'
  } catch {
    return 'failed'
  }
}

export const updateHow = (): 'refresh' | 'restart' => (isMacApp() ? 'restart' : 'refresh')

const settled = (worker: ServiceWorker): Promise<void> =>
  new Promise((done) => {
    const look = () => { if (worker.state === 'activated' || worker.state === 'redundant') done() }
    worker.addEventListener('statechange', look)
    setTimeout(done, 15000)
    look()
  })

// Bring the newer build in. A browser: the service worker is asked to look at the site, and
// once the new one has taken over the page is loaded again (a reload before that would be
// answered with the old files it keeps). The Mac app: its shell fetches the site's build and
// swaps it in ('update', a shell from 2026-12-23 on). False when an older shell has no such
// thing: its menu's Check for Updates… does the same.
export async function applyUpdate(): Promise<boolean> {
  if (isMacApp()) return (await macAsk({ type: 'update' })) === true
  try {
    const reg = await navigator.serviceWorker?.getRegistration()
    if (reg) {
      await reg.update()
      const next = reg.installing ?? reg.waiting
      if (next) await settled(next)
    }
  } catch { /* no service worker to ask: the reload alone gets the site's files */ }
  window.location.reload()
  return true
}
