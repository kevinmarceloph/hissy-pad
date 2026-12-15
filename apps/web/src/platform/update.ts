// The web's way to a newer build (state's floor.ts asks: before the first sync, and when
// the server has said this build is too old). A browser has the service worker: it is asked
// to look at the site now, and when it finds a new one the page starts again by itself
// (`registerType: 'autoUpdate'` in vite.config.ts). The Mac app has no service worker: its
// shell keeps the page current and swaps a new build in when the app is not in front.
import type { Updater } from '@hissypad/state'
import { isMacApp } from './os'

export const webUpdater: Updater = async () => {
  if (isMacApp() || typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return false
  try {
    const reg = await navigator.serviceWorker.getRegistration()
    if (!reg) return false
    await reg.update()
    return reg.installing !== null || reg.waiting !== null
  } catch {
    return false
  }
}
