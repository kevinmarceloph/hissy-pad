// The phone's bottom nav as this device has it: which cells, in what order, and which one
// is the big button; the rest are buttons on Settings (core/nav.ts has the rules). Kept per
// device, not synced, like the theme: the platform hands in storage that answers at once,
// so the nav is right at the first paint.
import { create } from 'zustand'
import { formatNav, moveNav, parseNav, parseNavBig, toggleNav, type NavItem } from '@hissypad/core'
import type { ThemePersist } from './theme'

// `hissypad.nav` is what the first build of 2026-12-29 kept: the screens in the nav, in a
// fixed order, the + always in the middle. It is read while the new key has nothing.
export const NAV_KEYS = { order: 'hissypad.navOrder', big: 'hissypad.navBig', before: 'hissypad.nav' } as const

let persist: ThemePersist = { get: () => null, set: () => {} }

export const useNavChoice = create<{ items: NavItem[]; big: NavItem | null }>(() => ({ items: parseNav(null), big: parseNavBig(null) }))

export function initNavChoice(store: ThemePersist) {
  persist = store
  let items = parseNav(null)
  let big = parseNavBig(null)
  try {
    items = parseNav(store.get(NAV_KEYS.order), store.get(NAV_KEYS.before))
    big = parseNavBig(store.get(NAV_KEYS.big))
  } catch { /* no storage: the default */ }
  useNavChoice.setState({ items, big }, true)
}

function setItems(items: NavItem[]) {
  useNavChoice.setState({ items })
  try {
    persist.set(NAV_KEYS.order, formatNav(items))
  } catch { /* per-device */ }
}

// Takes one out of the nav, or puts it in as the last cell.
export const cmdToggleNav = (item: NavItem) => setItems(toggleNav(useNavChoice.getState().items, item))
// Moves a cell one place toward the start of the row (-1) or its end (1).
export const cmdMoveNav = (item: NavItem, by: -1 | 1) => setItems(moveNav(useNavChoice.getState().items, item, by))
// Which cell is the big button; null for none.
export function cmdSetNavBig(big: NavItem | null) {
  useNavChoice.setState({ big })
  try {
    persist.set(NAV_KEYS.big, big ?? '')
  } catch { /* per-device */ }
}
