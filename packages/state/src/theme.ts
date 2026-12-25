// The theme this device draws in: a color combination, a font, and light, dark or as the
// system has it (core/look.ts has the choices). Kept per device, not synced: a phone and a
// desk can differ. The platform hands in its storage at start, as for the prefs.
import { create } from 'zustand'
import { DEFAULT_THEME, parseThemeChoice, type ThemeChoice } from '@hissypad/core'

export interface ThemePersist {
  get(key: string): string | null
  set(key: string, v: string | null): void
}

// `hissypad.theme` is light, dark or system, as it was when that was the whole theme.
export const THEME_KEYS = { scheme: 'hissypad.theme', colors: 'hissypad.colors', font: 'hissypad.font' } as const

let persist: ThemePersist = { get: () => null, set: () => {} }

export const useThemeChoice = create<ThemeChoice>(() => ({ ...DEFAULT_THEME }))

export function initThemeChoice(store: ThemePersist) {
  persist = store
  let read = (_key: string): string | null => null
  try {
    store.get(THEME_KEYS.scheme)
    read = (key) => store.get(key)
  } catch { /* no storage: the defaults */ }
  let choice = { ...DEFAULT_THEME }
  try {
    choice = parseThemeChoice(read(THEME_KEYS.colors), read(THEME_KEYS.font), read(THEME_KEYS.scheme))
  } catch { /* a bad value reads as the defaults */ }
  useThemeChoice.setState(choice, true)
}

export function setThemeChoice(patch: Partial<ThemeChoice>) {
  const now = useThemeChoice.getState()
  const next = parseThemeChoice(patch.colors ?? now.colors, patch.font ?? now.font, patch.scheme ?? now.scheme)
  useThemeChoice.setState(next, true)
  try {
    persist.set(THEME_KEYS.scheme, next.scheme)
    persist.set(THEME_KEYS.colors, next.colors === DEFAULT_THEME.colors ? null : next.colors)
    persist.set(THEME_KEYS.font, next.font === DEFAULT_THEME.font ? null : next.font)
  } catch { /* per-device */ }
}
