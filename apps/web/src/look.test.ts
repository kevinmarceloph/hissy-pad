import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { existsSync } from 'node:fs'
import { FONTS, LINE_RATIO_WEB, LINE_WEB, PAPER_DARK, PAPER_LIGHT, TEXT_SIZE } from '@hissypad/core'

// The stylesheet cannot import the shared sizes (core/look.ts), so this holds it to them:
// the pad here, the phone's pad and Hours all draw a line of text from the same numbers.
describe('the pad\'s type sizes', () => {
  const css = readFileSync(join(process.cwd(), 'src/styles.css'), 'utf8')
  const token = (name: string) => new RegExp(`--${name}:\\s*([^;]+);`).exec(css)?.[1]?.trim()

  it('are the shared ones', () => {
    expect(token('size')).toBe(`${TEXT_SIZE}px`)
    expect(Number(token('lh'))).toBe(LINE_RATIO_WEB)
    expect(LINE_WEB).toBe(25.5)
  })

  // The stylesheet's colors, by block: the light ones first, then the dark ones twice (the
  // device's setting, and the Dark choice in the menu).
  it('draws in the shared paper and inks, light and dark', () => {
    const blocks = css.split('}').filter((b) => b.includes('--paper:'))
    const read = (block: string, name: string) => new RegExp(`--${name}:\\s*([^;]+);`).exec(block)?.[1]?.trim()
    const names = { paper: 'paper', paperRaised: 'paper-raised', ink: 'ink', inkSoft: 'ink-soft', inkMute: 'ink-mute', rule: 'rule', accent: 'accent' } as const
    expect(blocks).toHaveLength(3)
    for (const [key, name] of Object.entries(names) as [keyof typeof names, string][]) {
      expect(read(blocks[0]!, name)).toBe(PAPER_LIGHT[key])
      expect(read(blocks[1]!, name)).toBe(PAPER_DARK[key])
      expect(read(blocks[2]!, name)).toBe(PAPER_DARK[key])
    }
  })
})

// A font that is not the device's own is a file of the build: every such choice has its
// faces in fonts/fonts.css, each face's file is there, and its license is beside it.
describe('the fonts shipped with the app', () => {
  const dir = join(process.cwd(), 'src/fonts')
  const css = readFileSync(join(dir, 'fonts.css'), 'utf8')
  const SYSTEM = ['serif', 'sans', 'mono']

  it('has a regular face for every font that is not the device\'s own', () => {
    const shipped = FONTS.filter((f) => !SYSTEM.includes(f.key))
    expect(shipped.length).toBeGreaterThan(0)
    for (const f of shipped) {
      const family = /^'?([^',]+)'?,/.exec(f.web)![1]!
      expect(css, f.name).toMatch(new RegExp(`font-family: '${family}';\\s*font-style: normal;[^}]*font-weight: 400;`))
    }
  })

  it('has every file a face names, with the family\'s license', () => {
    const files = [...css.matchAll(/url\(\.\/([^)]+)\)/g)].map((m) => m[1]!)
    expect(files.length).toBeGreaterThan(20)
    for (const file of files) {
      expect(existsSync(join(dir, file)), file).toBe(true)
      expect(existsSync(join(dir, file.split('/')[0]!, 'LICENSE')), file).toBe(true)
    }
  })
})
