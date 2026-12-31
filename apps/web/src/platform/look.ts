// The theme on a page: light or dark on the root (`data-theme`), and the colors and the
// font that are not the stylesheet's own as a style of rules (core's `themeCss`). No React
// and no store, so the pages that are not the app (capture, sign-in, connect, admin) draw
// in the theme the app was left in: the app keeps the rules it made on the device, and
// index.html's own script reads the same two keys before the first paint.
export const SCHEME_KEY = 'hissypad.theme'
export const CSS_KEY = 'hissypad.theme.css'
const STYLE_ID = 'hissypad-theme'

export function drawTheme(scheme: string | null, css: string | null) {
  const root = document.documentElement
  root.dataset.theme = scheme === 'light' || scheme === 'dark' ? scheme : ''
  let style = document.getElementById(STYLE_ID)
  if (!css) {
    style?.remove()
    delete root.dataset.colors
    return
  }
  if (!style) {
    style = document.createElement('style')
    style.id = STYLE_ID
    document.head.append(style)
  }
  if (style.textContent !== css) style.textContent = css
  root.dataset.colors = ''
}

// The theme the app was left in, for a page that is not the app.
export function drawStoredTheme() {
  try {
    drawTheme(localStorage.getItem(SCHEME_KEY), localStorage.getItem(CSS_KEY))
  } catch { /* the device's own */ }
}
