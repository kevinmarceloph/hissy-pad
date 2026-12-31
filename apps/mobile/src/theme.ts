// The web's paper-and-ink tokens, for React Native, in the theme this phone was left in
// (core/look.ts has the choices, state's `useThemeChoice` the choice; Settings sets it).
import { Appearance, Platform, StatusBar, useColorScheme } from 'react-native'
import { LINE_NATIVE, TEXT_SIZE, COLOR_THEMES, bootFont, mixColors, setBootFont, type ColorKey, type ThemeChoice, type ThemeColors } from '@hissypad/core'
import { initNavChoice, initThemeChoice, setThemeChoice, useThemeChoice } from '@hissypad/state'

// The choice is kept where it can be read at once, before a style is made (expo-sqlite's
// key-value store; AsyncStorage answers too late). A build without it draws the default.
interface Kept {
  getItemSync(key: string): string | null
  setItemSync(key: string, value: string): void
  removeItemSync(key: string): void
}
let kept: Kept | null = null
try {
  kept = (require('expo-sqlite/kv-store') as { default: Kept }).default
} catch { /* the default look */ }
const store = {
  get: (k: string) => kept?.getItemSync(k) ?? null,
  set: (k: string, v: string | null) => void (v === null ? kept?.removeItemSync(k) : kept?.setItemSync(k, v)),
}
initThemeChoice(store)
// Which screens are in the bottom nav: kept the same way, so the nav is right at once.
initNavChoice(store)

// Light or dark: the system's own switch is told, so everything that asks the device (the
// status bar, the keyboard, the shared screens, a category's ink) follows the choice.
function applyScheme(scheme: ThemeChoice['scheme']) {
  try {
    Appearance.setColorScheme(scheme === 'system' ? 'unspecified' : scheme)
  } catch { /* the device's own */ }
}
const boot = useThemeChoice.getState()
applyScheme(boot.scheme)

// The font is the one the app started with: every style sheet is made once, from these two
// names, so a change of font is kept and then the app starts again (`pickFont`). `serif` is
// named for the only font there was.
// A build draws the shipped fonts only if it embeds them (app.json's expo-font), and this code
// reaches builds from before as an update: ask the build what it has.
export const EMBEDDED: readonly string[] = (() => {
  try {
    return (require('expo-font') as { getLoadedFonts(): string[] }).getLoadedFonts()
  } catch {
    return []
  }
})()
setBootFont(boot.font, EMBEDDED)
const face = bootFont()
export const FONT = face.key
export const serif = Platform.select({ ios: face.ios, android: face.android, default: 'serif' })
export const mono = Platform.select({ ios: 'Menlo', android: 'monospace', default: 'monospace' })

export function pickScheme(scheme: ThemeChoice['scheme']) {
  setThemeChoice({ scheme })
  applyScheme(scheme)
}
export function pickColors(colors: ColorKey) {
  setThemeChoice({ colors })
}
// Answers whether the app has to start again for it.
export function pickFont(font: ThemeChoice['font']): boolean {
  setThemeChoice({ font })
  return font !== FONT
}

// The paper and the inks are the shared set (core/look.ts); the rest is the pad's own, mixed
// from them as the web's stylesheet mixes its own.
const from = (c: ThemeColors) => ({
  ...c,
  accentFaint: mixColors(c.accent, c.paper, 0.05),
  markHl: mixColors(c.accent, c.paper, 0.26), // ==highlight==
  codeBg: mixColors(c.ink, c.paper, 0.07), // `code`
})
export type Theme = ReturnType<typeof from>
const themes = Object.fromEntries(COLOR_THEMES.map((t) => [t.key, { light: from(t.light), dark: from(t.dark) }])) as Record<ColorKey, { light: Theme; dark: Theme }>

export function useTheme(): Theme {
  const colors = useThemeChoice((c) => c.colors)
  const dark = useColorScheme() === 'dark'
  return (themes[colors] ?? themes.paper)[dark ? 'dark' : 'light']
}

// One set of sizes with the web and the shared screens: core/look.ts.
export const SIZE = TEXT_SIZE
export const LINE = LINE_NATIVE
export const INDENT = 22
export const GUTTER = 36
// A multiline TextInput on iOS (UITextView) puts all of the extra line height above the
// glyphs, while Text splits it around them, so the same style sits lower while editing.
// Measured at 8px on a 3x screen with Charter 17 in a 26pt line; shift the input back up.
export const INPUT_SHIFT = Platform.OS === 'ios' ? 8 / 3 : 0

// Android draws a full-screen sheet (a Modal) under the status bar, where iOS starts its
// page sheet below it. Each sheet puts a strip this tall, in its paper, above its content.
export const SHEET_TOP = Platform.OS === 'android' ? (StatusBar.currentHeight ?? 24) : 0
