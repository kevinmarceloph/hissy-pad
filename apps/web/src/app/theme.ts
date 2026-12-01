// The theme picked in Settings: the system's, light or dark. Kept per device, and read by
// the capture page too (src/capture/main.ts). The top bar applies it; Settings sets it.
import { create } from 'zustand'

export type Theme = 'system' | 'light' | 'dark'

function readTheme(): Theme {
  try {
    const t = localStorage.getItem('hissypad.theme')
    return t === 'light' || t === 'dark' ? t : 'system'
  } catch {
    return 'system'
  }
}

export function applyTheme(t: Theme) {
  document.documentElement.dataset.theme = t === 'system' ? '' : t
}

export const useTheme = create<{ theme: Theme }>(() => ({ theme: readTheme() }))

export function setTheme(theme: Theme) {
  useTheme.setState({ theme })
}
