import { describe, expect, it } from 'vitest'
import { COLOR_THEMES, DEFAULT_THEME, FONTS, PAPER_DARK, PAPER_LIGHT, contrastOf, mixColors, parseThemeChoice, themeColors, themeCss } from './look'

describe('themes', () => {
  it('start with Paper and the serif, the look from before, which is the default', () => {
    expect(COLOR_THEMES[0]!.key).toBe(DEFAULT_THEME.colors)
    expect(COLOR_THEMES[0]!.light).toMatchObject(PAPER_LIGHT)
    expect(COLOR_THEMES[0]!.dark).toMatchObject(PAPER_DARK)
    expect(FONTS[0]!.key).toBe(DEFAULT_THEME.font)
    expect(new Set(COLOR_THEMES.map((t) => t.key)).size).toBe(COLOR_THEMES.length)
    expect(new Set(COLOR_THEMES.map((t) => t.name)).size).toBe(COLOR_THEMES.length)
  })

  // Paper's own numbers are the floor: no theme is harder to read than the look from before.
  it('every one, light and dark, reads at least as well as Paper', () => {
    for (const t of COLOR_THEMES) {
      for (const side of ['light', 'dark'] as const) {
        const c = t[side]
        const on = (ink: string) => contrastOf(ink, c.paper)
        expect(on(c.ink), `${t.key} ${side} ink`).toBeGreaterThanOrEqual(12)
        expect(on(c.inkSoft), `${t.key} ${side} soft ink`).toBeGreaterThanOrEqual(7)
        expect(on(c.inkMute), `${t.key} ${side} muted ink`).toBeGreaterThanOrEqual(3.3)
        expect(on(c.accent), `${t.key} ${side} accent`).toBeGreaterThanOrEqual(4.5)
        expect(on(c.link), `${t.key} ${side} link`).toBeGreaterThanOrEqual(4.5)
        // The page is light on the light side and dark on the dark one, as Paper's is: the
        // categories' colors were searched against those two.
        expect(contrastOf(c.paper, side === 'light' ? PAPER_LIGHT.paper : PAPER_DARK.paper), `${t.key} ${side} page`).toBeLessThan(1.15)
      }
    }
  })

  it('mixes as the stylesheet does: all of one, none of it, and a tint between', () => {
    expect(mixColors('#b5452b', '#f7f4ec', 1)).toBe('#b5452b')
    expect(mixColors('#b5452b', '#f7f4ec', 0)).toBe('#f7f4ec')
    const soft = mixColors('#b5452b', '#f7f4ec', 0.12)
    expect(contrastOf(soft, '#f7f4ec')).toBeLessThan(1.3)
    expect(soft).not.toBe('#f7f4ec')
  })

  it('reads back what a device kept, and anything it does not know as the default', () => {
    expect(parseThemeChoice('slate', 'mono', 'dark')).toEqual({ colors: 'slate', font: 'mono', scheme: 'dark' })
    expect(parseThemeChoice(null, null, null)).toEqual(DEFAULT_THEME)
    expect(parseThemeChoice('neon', 'comic', 'dim')).toEqual(DEFAULT_THEME)
    expect(parseThemeChoice('moss', 'neon', 'system')).toEqual({ colors: 'moss', font: 'serif', scheme: 'system' })
  })

  it('writes nothing over the stylesheet for the default, and three blocks for anything else', () => {
    expect(themeCss(DEFAULT_THEME)).toBe('')
    const css = themeCss({ colors: 'rose', font: 'sans' })
    const rose = themeColors('rose', false)
    const night = themeColors('rose', true)
    expect(css.split(`--paper:${rose.paper};`)).toHaveLength(2)
    expect(css.split(`--paper:${night.paper};`)).toHaveLength(3)
    expect(css).toContain(`--accent:${rose.accent};`)
    expect(css).toContain('--font:system-ui')
    expect(css).toContain(":root[data-colors][data-theme='dark']{")
    expect(css).toContain("@media (prefers-color-scheme:dark){:root[data-colors]:not([data-theme='light']){")
    // The font alone, on Paper: Paper's own colors again, and the font.
    expect(themeCss({ colors: 'paper', font: 'mono' })).toContain(`--paper:${PAPER_LIGHT.paper};`)
  })
})

describe('the font a phone started with', () => {
  // What a build answers when asked for its fonts: Android with families, iOS with faces.
  const android = ['Literata', 'Atkinson Hyperlegible Next', 'Courier Prime', 'Special Elite', 'iA Writer Duo S', 'iA Writer Quattro S', 'IBM Plex Mono']
  const ios = ['Literata-Regular', 'Literata-Bold', 'AtkinsonHyperlegibleNext-Regular', 'CourierPrime-Regular', 'CourierPrime-BoldItalic', 'SpecialElite-Regular', 'iAWriterDuoS-Regular', 'iAWriterQuattroS-Bold', 'IBMPlexMono-Regular']

  it('is the serif until the phone says otherwise, and for a font it does not know', async () => {
    const { bootFont, setBootFont } = await import('./look')
    expect(bootFont().key).toBe('serif')
    setBootFont('comic')
    expect(bootFont().key).toBe('serif')
    setBootFont(null)
  })

  it('is what a build from before can draw: its own fonts, and the system\'s typewriter', async () => {
    const { bootFont, phoneFonts, setBootFont } = await import('./look')
    setBootFont('typewriter')
    expect(bootFont().key).toBe('typewriter')
    expect(bootFont().ios).toBe('American Typewriter')
    expect(bootFont().android).toBe('serif-monospace')
    // A font the build does not have (kept by a build that had it, say) is the serif.
    setBootFont('duo')
    expect(bootFont().key).toBe('serif')
    expect(phoneFonts([]).map((f) => f.key)).toEqual(['serif', 'sans', 'typewriter', 'mono'])
    setBootFont(null)
  })

  it('is any of the ten on a build that embeds the shipped ones, whichever way it names them', async () => {
    const { bootFont, phoneFont, phoneFonts, setBootFont, FONTS } = await import('./look')
    for (const embedded of [android, ios]) {
      expect(phoneFonts(embedded).map((f) => f.key)).toEqual(FONTS.map((f) => f.key))
      expect(phoneFont('typewriter', embedded).ios).toBe('Courier Prime')
      expect(phoneFont('duo', embedded).android).toBe('iA Writer Duo S')
      setBootFont('plex', embedded)
      expect(bootFont().ios).toBe('IBM Plex Mono')
    }
    // Duo is not there because Quattro is.
    expect(phoneFont('duo', ['iAWriterQuattroS-Regular']).key).toBe('serif')
    setBootFont(null)
  })
})
