// Where everything in the picture of some lines goes (the toolbar's Share): the lines as the
// pad draws them, each wrapped to the picture's width, and HissyPad's name under them. No
// DOM here: the widths come from `measure`, so the test can run it; paint.ts draws the
// answer on a canvas.
import { LINE_WEB, TEXT_SIZE, sharePieces, type ShareLine } from '@hissypad/core'

export interface Font {
  size: number
  bold: boolean
  italic: boolean
  mono: boolean
  spacing: number // letter spacing, in px
}
export type Measure = (text: string, font: Font) => number

// A stretch of one drawn line, all in one style.
export interface Run {
  text: string
  x: number
  w: number
  font: Font
  strike: boolean
  underline: boolean
  highlight: boolean
  code: boolean
  pill: boolean // a link, drawn as its host in an outline
}
export interface RowLayout {
  line: ShareLine
  top: number
  mark: number // the middle of the bullet's column
  left: number // where the words start
  right: number
  lines: Run[][] // empty for a divider with no words
}
export interface CardLayout {
  width: number
  height: number
  rows: RowLayout[]
  foot: number // the top of the rule over HissyPad's name
}

export const CARD = {
  width: 440,
  pad: 28,
  top: 26,
  indent: 26,
  gutter: 24,
  line: LINE_WEB,
  size: TEXT_SIZE,
  footGap: 20,
  footHeight: 54,
  dividerSize: 12,
  pillSize: 0.82,
  pillPad: 0.5,
  codeSize: 0.86,
} as const

const font = (over: Partial<Font> = {}): Font => ({ size: CARD.size, bold: false, italic: false, mono: false, spacing: 0, ...over })

// Cut to what fits in `max`, with an ellipsis, for the things that stay on one line.
function clip(text: string, f: Font, max: number, measure: Measure): string {
  if (measure(text, f) <= max) return text
  let cut = text
  while (cut.length > 1 && measure(cut + '…', f) > max) cut = cut.slice(0, -1)
  return cut + '…'
}

type Atom = Omit<Run, 'x'> & { space: boolean }

function atoms(line: ShareLine, max: number, measure: Measure): Atom[] {
  const out: Atom[] = []
  for (const p of sharePieces(line.text)) {
    const base = { strike: p.strike, underline: p.underline, highlight: p.highlight, code: p.code, pill: false }
    const bold = p.bold || line.kind === 'header'
    if (p.link) {
      const f = font({ size: CARD.size * CARD.pillSize, bold, italic: p.italic })
      const padding = 2 * CARD.pillPad * f.size
      const text = clip(p.text, f, max - padding, measure)
      out.push({ ...base, text, w: measure(text, f) + padding, font: f, pill: true, space: false })
      continue
    }
    const f = font({ bold, italic: p.italic, mono: p.code, size: p.code ? CARD.size * CARD.codeSize : CARD.size })
    for (const word of p.text.split(/(\s+)/)) {
      if (word === '') continue
      const space = /^\s+$/.test(word)
      // A word wider than the line is cut into pieces that fit.
      let rest = space ? ' ' : word
      while (!space && measure(rest, f) > max && rest.length > 1) {
        let n = 1
        while (n < rest.length && measure(rest.slice(0, n + 1), f) <= max) n++
        out.push({ ...base, text: rest.slice(0, n), w: measure(rest.slice(0, n), f), font: f, space: false })
        rest = rest.slice(n)
      }
      out.push({ ...base, text: rest, w: measure(rest, f), font: f, space })
    }
  }
  return out
}

function wrap(line: ShareLine, left: number, max: number, measure: Measure): Run[][] {
  const lines: Run[][] = [[]]
  let x = 0
  for (const { space, ...a } of atoms(line, max, measure)) {
    const row = lines.at(-1)!
    if (space && row.length === 0) continue // no space starts a line
    if (!space && row.length > 0 && x + a.w > max) {
      // The space the line broke at is not drawn.
      while (row.length > 0 && row.at(-1)!.text === ' ' && !row.at(-1)!.pill) x -= row.pop()!.w
      lines.push([{ ...a, x: left }])
      x = a.w
      continue
    }
    row.push({ ...a, x: left + x })
    x += a.w
  }
  return lines.filter((l, i) => l.length > 0 || i === 0)
}

export function layoutCard(lines: readonly ShareLine[], measure: Measure): CardLayout {
  const rows: RowLayout[] = []
  let top: number = CARD.top
  const right = CARD.width - CARD.pad
  for (const line of lines) {
    const start = CARD.pad + line.depth * CARD.indent
    if (line.kind === 'divider') {
      const f = font({ size: CARD.dividerSize, spacing: CARD.dividerSize * 0.08 })
      const words = line.text.trim().toUpperCase()
      const max = right - start - 2 * 26
      const text = words === '' ? '' : clip(words, f, max, measure)
      const w = text === '' ? 0 : measure(text, f)
      const run: Run = { text, x: (start + right - w) / 2, w, font: f, strike: false, underline: false, highlight: false, code: false, pill: false }
      rows.push({ line, top, mark: start, left: start, right, lines: text === '' ? [] : [[run]] })
      top += CARD.line
      continue
    }
    const left = start + CARD.gutter
    // The pad keeps a wide gutter however deep a line is; a picture this narrow cannot, so
    // past the point where a line would have no room its words keep a third of the width.
    const from = Math.min(left, right - (right - CARD.pad) / 3)
    const wrapped = wrap(line, from, right - from, measure)
    rows.push({ line, top, mark: from - CARD.gutter + 9, left: from, right, lines: wrapped })
    top += CARD.line * wrapped.length
  }
  const foot = top + CARD.footGap
  return { width: CARD.width, height: foot + CARD.footHeight, rows, foot }
}
