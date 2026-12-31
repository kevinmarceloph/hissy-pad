// Which screens are cells of the phone's bottom nav on this device, the rest being buttons
// on Settings (core/nav.ts has the rules). Kept per device, not synced, like the theme: the
// platform hands in storage that answers at once, so the nav is right at the first paint.
import { create } from 'zustand'
import { formatNav, parseNav, toggleNav, type NavItem } from '@hissypad/core'
import type { ThemePersist } from './theme'

export const NAV_KEY = 'hissypad.nav'

let persist: ThemePersist = { get: () => null, set: () => {} }

export const useNavChoice = create<{ items: NavItem[] }>(() => ({ items: parseNav(null) }))

export function initNavChoice(store: ThemePersist) {
  persist = store
  let items = parseNav(null)
  try {
    items = parseNav(store.get(NAV_KEY))
  } catch { /* no storage: the default */ }
  useNavChoice.setState({ items }, true)
}

// Takes a screen out of the nav, or puts it in.
export function cmdToggleNav(item: NavItem) {
  const items = toggleNav(useNavChoice.getState().items, item)
  useNavChoice.setState({ items }, true)
  try {
    persist.set(NAV_KEY, formatNav(items))
  } catch { /* per-device */ }
}
