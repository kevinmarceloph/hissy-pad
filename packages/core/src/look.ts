// The sizes a line of text is drawn in, kept in one place for the three things that draw
// one: the web's pad (styles.css), the phone's pad (apps/mobile/src/theme.ts) and the
// screens both apps share (packages/ui, Hours).
//
// The type is 17 everywhere. The line is 1.5 times that on the web, 25.5px, and 26pt on a
// phone: a whole number there, which the phone's text input was measured against
// (INPUT_SHIFT in the phone's theme). The web's stylesheet cannot import this file; a test
// in apps/web holds its --size and --lh to these numbers.
export const TEXT_SIZE = 17
export const LINE_RATIO_WEB = 1.5
export const LINE_WEB = TEXT_SIZE * LINE_RATIO_WEB
export const LINE_NATIVE = 26

// The paper and the inks, light and dark: the pad's set, which Hours took on 2026-11-25
// (Kevin; it had darker soft inks and accent of its own until then). Paper ground, serif
// ink, one pencil-red accent. The web's stylesheet repeats these (the same test holds it
// to them); the phone's theme and the shared screens import them.
export interface PaperColors {
  paper: string
  paperRaised: string
  ink: string
  inkSoft: string
  inkMute: string
  rule: string
  accent: string
  accentSoft: string // the accent at 12% on paper
}
export const PAPER_LIGHT: PaperColors = {
  paper: '#f7f4ec',
  paperRaised: '#fffdf8',
  ink: '#1f1c17',
  inkSoft: '#4d4842',
  inkMute: '#8a847a',
  rule: '#d9d3c6',
  accent: '#b5452b',
  accentSoft: '#f0dfd9',
}
export const PAPER_DARK: PaperColors = {
  paper: '#1b1a17',
  paperRaised: '#24221e',
  ink: '#ebe6db',
  inkSoft: '#c9c3b6',
  inkMute: '#857f74',
  rule: '#3a3731',
  accent: '#e0755a',
  accentSoft: '#3a2a26',
}

// Themes (Kevin, 2026-12-25): a color combination, each with a light and a dark half, and
// a font. Paper and the serif are the look the app always had, and the default. A theme is
// a key here, never a hex kept anywhere else: the web writes the colors over its
// stylesheet's (`themeCss`), and the shared screens and the phone read `themeColors`.
// Each has one accent, used where the hand is, and nothing rests on it alone.
export interface ThemeColors extends PaperColors {
  link: string
}
export type ColorKey = 'paper' | 'kraft' | 'slate' | 'moss' | 'rose' | 'chalk'
export interface ColorTheme {
  key: ColorKey
  name: string
  light: ThemeColors
  dark: ThemeColors
}

type Rgb = [number, number, number]
const toLinear = (hex: string): Rgb =>
  [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  }) as Rgb
const toHex = (rgb: Rgb) =>
  '#' + rgb.map((c) => {
    const s = c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055
    return Math.round(Math.min(1, Math.max(0, s)) * 255).toString(16).padStart(2, '0')
  }).join('')
const toOklab = ([r, g, b]: Rgb): Rgb => {
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b)
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b)
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b)
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ]
}
const fromOklab = ([L, a, b]: Rgb): Rgb => {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ]
}
// One color at `part` (0 to 1) on another, mixed as the stylesheet's color-mix(in oklab)
// does, so the phone's tints are the web's.
export function mixColors(color: string, on: string, part: number): string {
  const a = toOklab(toLinear(color))
  const b = toOklab(toLinear(on))
  return toHex(fromOklab([0, 1, 2].map((i) => a[i]! * part + b[i]! * (1 - part)) as Rgb))
}
// How far apart two colors are in lightness, as WCAG counts it: 1 (the same) to 21.
export function contrastOf(a: string, b: string): number {
  const lum = (hex: string) => {
    const [r, g, b] = toLinear(hex)
    return 0.2126 * r + 0.7152 * g + 0.0722 * b
  }
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x) as [number, number]
  return (hi + 0.05) / (lo + 0.05)
}

type Inks = Omit<ThemeColors, 'accentSoft'>
const withSoft = (c: Inks): ThemeColors => ({ ...c, accentSoft: mixColors(c.accent, c.paper, 0.12) })

export const COLOR_THEMES: ColorTheme[] = [
  { key: 'paper', name: 'Paper', light: { ...PAPER_LIGHT, link: '#2a5a8a' }, dark: { ...PAPER_DARK, link: '#8fb4d8' } },
  {
    // Brown wrapping paper, a pen of dark teal.
    key: 'kraft',
    name: 'Kraft',
    light: withSoft({ paper: '#f1e7d3', paperRaised: '#faf3e4', ink: '#2a2115', inkSoft: '#55483a', inkMute: '#857662', rule: '#d9ccb2', accent: '#1c6670', link: '#2a5a8a' }),
    dark: withSoft({ paper: '#1f1b15', paperRaised: '#29241c', ink: '#eadfc9', inkSoft: '#c9bda6', inkMute: '#887c69', rule: '#3d362b', accent: '#5fb8c2', link: '#8fb4d8' }),
  },
  {
    // Cool grey, blue ink.
    key: 'slate',
    name: 'Slate',
    light: withSoft({ paper: '#f0f2f5', paperRaised: '#fbfcfd', ink: '#1a1d21', inkSoft: '#444a52', inkMute: '#7a828c', rule: '#d3d8de', accent: '#2c5aa0', link: '#2c5aa0' }),
    dark: withSoft({ paper: '#17191c', paperRaised: '#1f2226', ink: '#e4e7eb', inkSoft: '#bfc5cc', inkMute: '#7b838c', rule: '#33383e', accent: '#7ba7e6', link: '#8fb4d8' }),
  },
  {
    // A green-grey page, a green pencil.
    key: 'moss',
    name: 'Moss',
    light: withSoft({ paper: '#f0f2e8', paperRaised: '#fafbf4', ink: '#1c1f18', inkSoft: '#474b40', inkMute: '#7c8274', rule: '#d3d8c6', accent: '#3a6635', link: '#2a5a8a' }),
    dark: withSoft({ paper: '#181a16', paperRaised: '#20231d', ink: '#e5e8dc', inkSoft: '#c2c6b7', inkMute: '#7e8375', rule: '#353930', accent: '#8fbf7f', link: '#8fb4d8' }),
  },
  {
    // A blush page, plum ink.
    key: 'rose',
    name: 'Rose',
    light: withSoft({ paper: '#f7efee', paperRaised: '#fffaf9', ink: '#211a1b', inkSoft: '#4f4446', inkMute: '#8a7c7e', rule: '#ddd0d0', accent: '#982c5b', link: '#2a5a8a' }),
    dark: withSoft({ paper: '#1c1819', paperRaised: '#262021', ink: '#ece2e3', inkSoft: '#cbbfc1', inkMute: '#877b7d', rule: '#3b3334', accent: '#e07fa6', link: '#8fb4d8' }),
  },
  {
    // White and black with no tint, violet where the hand is.
    key: 'chalk',
    name: 'Chalk',
    light: withSoft({ paper: '#f8f8f8', paperRaised: '#ffffff', ink: '#171717', inkSoft: '#454545', inkMute: '#808080', rule: '#dadada', accent: '#6a3cc0', link: '#2a5a8a' }),
    dark: withSoft({ paper: '#161616', paperRaised: '#1f1f1f', ink: '#ededed', inkSoft: '#c4c4c4', inkMute: '#808080', rule: '#363636', accent: '#a78bfa', link: '#8fb4d8' }),
  },
]

// The fonts. Serif, Sans and Mono are the device's own, so nothing is fetched for them. The
// rest are shipped with the app (Kevin, 2026-12-25: "bundle more fonts, and a nicer
// typewriter"), each under an open license: the web has them as files of the build
// (apps/web/src/fonts, fetched when text is first drawn in one and kept for offline), and a
// phone's build embeds them (apps/mobile/assets/fonts, named in app.json; Kevin, 2027-01-01:
// "keep all"). A phone's build from before has none of them and still gets this code as an
// update, so a phone offers only what its build can draw: `phoneFonts`, `phoneFont`.
export type FontKey = 'serif' | 'literata' | 'sans' | 'legible' | 'typewriter' | 'elite' | 'duo' | 'quattro' | 'mono' | 'plex'
export interface FontChoice {
  key: FontKey
  name: string
  web: string // a CSS font stack
  // The family as a phone names it. For a shipped font it is the family in the font's own
  // file (iOS reads it from there) and the one app.json gives it on Android.
  ios: string
  android: string
  own?: boolean // the device's own: every build can draw it
}
const SERIF = "Charter, 'Iowan Old Style', 'Palatino Linotype', 'Book Antiqua', Georgia, serif"
const SANS = "system-ui, -apple-system, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif"
const MONO = "ui-monospace, 'SF Mono', Menlo, 'Cascadia Mono', Consolas, 'DejaVu Sans Mono', monospace"
const shipped = (family: string) => ({ ios: family, android: family })
export const FONTS: FontChoice[] = [
  { key: 'serif', name: 'Serif', web: SERIF, ios: 'Charter', android: 'serif', own: true },
  // A book face, made for long reading on a screen.
  { key: 'literata', name: 'Literata', web: `Literata, ${SERIF}`, ...shipped('Literata') },
  { key: 'sans', name: 'Sans', web: SANS, ios: 'System', android: 'sans-serif', own: true },
  // Letters drawn to be told apart at a glance.
  { key: 'legible', name: 'Hyperlegible', web: `'Atkinson Hyperlegible Next', ${SANS}`, ...shipped('Atkinson Hyperlegible Next') },
  // Courier as a screenwriter's typewriter has it, with a true italic and bold.
  { key: 'typewriter', name: 'Typewriter', web: "'Courier Prime', 'Courier New', Courier, monospace", ...shipped('Courier Prime') },
  // A worn machine with an inked ribbon. One weight: bold and italic are the device's.
  { key: 'elite', name: 'Special Elite', web: "'Special Elite', 'Courier Prime', 'Courier New', Courier, monospace", ...shipped('Special Elite') },
  // The pseudo-monos: a typewriter's rhythm, with room given to the wide letters (m, w).
  // The phone's files are the static cuts, whose family ends in S.
  { key: 'duo', name: 'Duo', web: `'iA Writer Duo', ${MONO}`, ...shipped('iA Writer Duo S') },
  { key: 'quattro', name: 'Quattro', web: `'iA Writer Quattro', ${SANS}`, ...shipped('iA Writer Quattro S') },
  { key: 'mono', name: 'Mono', web: MONO, ios: 'Menlo', android: 'monospace', own: true },
  { key: 'plex', name: 'Plex Mono', web: `'IBM Plex Mono', ${MONO}`, ...shipped('IBM Plex Mono') },
]
// What a build's fonts are called is not one thing: Android answers with families
// ("Courier Prime") and iOS with each face's own name ("CourierPrime-Bold"). So a family is
// there when a name starts with it, letters and digits only.
const bare = (s: string) => s.replace(/[^a-z0-9]/gi, '').toLowerCase()
const drawn = (f: FontChoice, embedded: readonly string[]) => f.own === true || embedded.some((n) => bare(n).startsWith(bare(f.ios)))
// Typewriter was the system's before a build had Courier Prime, and still is on such a build.
const OLD_TYPEWRITER = { ios: 'American Typewriter', android: 'serif-monospace' }
// The font a phone draws for a choice, given the fonts its build embeds: the choice, or the
// serif when the build cannot draw it.
export function phoneFont(key: FontKey, embedded: readonly string[]): FontChoice {
  const f = fontChoice(key)
  if (drawn(f, embedded)) return f
  return f.key === 'typewriter' ? { ...f, ...OLD_TYPEWRITER } : FONTS[0]!
}
// The fonts a phone offers: the ones its build can draw.
export const phoneFonts = (embedded: readonly string[]): FontChoice[] => FONTS.filter((f) => f.key === 'typewriter' || drawn(f, embedded))

export type SchemeChoice = 'system' | 'light' | 'dark'
export interface ThemeChoice {
  colors: ColorKey
  font: FontKey
  scheme: SchemeChoice
}
export const DEFAULT_THEME: ThemeChoice = { colors: 'paper', font: 'serif', scheme: 'system' }

// What a device kept, read back: anything it does not know is the default, so a build
// from before a theme was added draws Paper for it and keeps nothing wrong.
export function parseThemeChoice(colors: string | null, font: string | null, scheme: string | null): ThemeChoice {
  return {
    colors: COLOR_THEMES.find((t) => t.key === colors)?.key ?? DEFAULT_THEME.colors,
    font: FONTS.find((f) => f.key === font)?.key ?? DEFAULT_THEME.font,
    scheme: scheme === 'light' || scheme === 'dark' ? scheme : 'system',
  }
}
export const colorTheme = (key: ColorKey): ColorTheme => COLOR_THEMES.find((t) => t.key === key) ?? COLOR_THEMES[0]!
export const themeColors = (key: ColorKey, dark: boolean): ThemeColors => colorTheme(key)[dark ? 'dark' : 'light']
export const fontChoice = (key: FontKey): FontChoice => FONTS.find((f) => f.key === key) ?? FONTS[0]!

// A phone's styles are made once, as the app starts, so its font is the one the device kept
// when it started: the phone's theme reads its storage first and leaves the key here for
// the shared screens (packages/ui), which cannot read that storage themselves. A change of
// font there is a restart.
export function setBootFont(key: string | null, embedded: readonly string[] = []) {
  const g = globalThis as { hissypadFont?: string | null; hissypadFonts?: readonly string[] }
  g.hissypadFont = key
  g.hissypadFonts = embedded
}
export const bootFont = (): FontChoice => {
  const g = globalThis as { hissypadFont?: string | null; hissypadFonts?: readonly string[] }
  return phoneFont(parseThemeChoice(null, g.hissypadFont ?? null, null).font, g.hissypadFonts ?? [])
}

// The web's stylesheet has Paper and the serif. Any other choice is these rules over it:
// the same three blocks (light, the device's dark, the Dark choice), on a root that has
// `data-colors`, which outranks the stylesheet's own wherever the two are in the page.
// Nothing for the default.
export function themeCss(choice: Pick<ThemeChoice, 'colors' | 'font'>): string {
  if (choice.colors === DEFAULT_THEME.colors && choice.font === DEFAULT_THEME.font) return ''
  const t = colorTheme(choice.colors)
  const vars = (c: ThemeColors, scheme: 'light' | 'dark') =>
    `--paper:${c.paper};--paper-raised:${c.paperRaised};--ink:${c.ink};--ink-soft:${c.inkSoft};--ink-mute:${c.inkMute};--rule:${c.rule};--accent:${c.accent};--link:${c.link};background-color:${c.paper};color-scheme:${scheme};`
  return (
    `:root[data-colors]{--font:${fontChoice(choice.font).web};${vars(t.light, 'light')}}` +
    `@media (prefers-color-scheme:dark){:root[data-colors]:not([data-theme='light']){${vars(t.dark, 'dark')}}}` +
    `:root[data-colors][data-theme='dark']{${vars(t.dark, 'dark')}}`
  )
}
