// The theme picked in Settings: a color combination, a font, and the system's scheme,
// light or dark (the choices are core's, the choice state's `useThemeChoice`). Kept per
// device. The top bar applies it; Settings sets it. The pages that are not the app read
// what is kept here (platform/look.ts).
import { themeCss, type ThemeChoice } from '@hissypad/core'
import { initThemeChoice } from '@hissypad/state'
import { CSS_KEY, drawTheme } from '../platform/look'

// Read again when another window of this device has changed it (platform/peers.ts).
export function readTheme() {
  initThemeChoice({
    get: (k) => localStorage.getItem(k),
    set: (k, v) => (v === null ? localStorage.removeItem(k) : localStorage.setItem(k, v)),
  })
}
readTheme()

export function applyTheme(choice: ThemeChoice) {
  const css = themeCss(choice)
  drawTheme(choice.scheme, css)
  try {
    if (css) localStorage.setItem(CSS_KEY, css)
    else localStorage.removeItem(CSS_KEY)
  } catch { /* per-device */ }
}
