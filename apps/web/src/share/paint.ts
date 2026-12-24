// The picture of some lines, painted on a canvas from layout.ts's answer, in the page's own
// paper and inks (light or dark, read off the stylesheet's variables). The DOM is not
// photographed: a browser cannot be asked for a picture of its page, and the ways around
// that taint the canvas in Safari.
import { PAPER_LIGHT, SITE, linkHost, type PaperColors, type ShareLine } from '@hissypad/core'
import { CARD, layoutCard, type CardLayout, type Font, type RowLayout, type Run } from './layout'

const SERIF = "Charter, 'Iowan Old Style', 'Palatino Linotype', 'Book Antiqua', Georgia, serif"
const MONO = "ui-monospace, 'SF Mono', Menlo, Consolas, monospace"
// Safari on a phone refuses a canvas of more than this many pixels.
const MAX_AREA = 16_000_000

type Ctx = CanvasRenderingContext2D

function colors(): PaperColors {
  const css = getComputedStyle(document.documentElement)
  const read = (name: string, or: string) => css.getPropertyValue(name).trim() || or
  return {
    ...PAPER_LIGHT,
    paper: read('--paper', PAPER_LIGHT.paper),
    paperRaised: read('--paper-raised', PAPER_LIGHT.paperRaised),
    ink: read('--ink', PAPER_LIGHT.ink),
    inkSoft: read('--ink-soft', PAPER_LIGHT.inkSoft),
    inkMute: read('--ink-mute', PAPER_LIGHT.inkMute),
    rule: read('--rule', PAPER_LIGHT.rule),
    accent: read('--accent', PAPER_LIGHT.accent),
  }
}

// The page's font: the theme's, when one is picked (--font), as the pad draws its lines.
function pageFont(): string {
  try {
    return getComputedStyle(document.documentElement).getPropertyValue('--font').trim() || SERIF
  } catch {
    return SERIF
  }
}

function setFont(ctx: Ctx, f: Font) {
  ctx.font = `${f.italic ? 'italic ' : ''}${f.bold ? '700 ' : ''}${f.size}px ${f.mono ? MONO : pageFont()}`
  // Not every browser spaces a canvas's letters; where one does not, a divider's words are
  // only a little closer together.
  if ('letterSpacing' in ctx) (ctx as Ctx & { letterSpacing: string }).letterSpacing = `${f.spacing}px`
}

function measurer(ctx: Ctx) {
  return (text: string, f: Font) => {
    setFont(ctx, f)
    return ctx.measureText(text).width
  }
}

function stroke(ctx: Ctx, x1: number, y1: number, x2: number, y2: number, color: string, width = 1) {
  ctx.strokeStyle = color
  ctx.lineWidth = width
  ctx.beginPath()
  ctx.moveTo(x1, y1)
  ctx.lineTo(x2, y2)
  ctx.stroke()
}

function pillPath(ctx: Ctx, x: number, y: number, w: number, h: number) {
  const r = h / 2
  ctx.beginPath()
  ctx.moveTo(x + r, y)
  ctx.arcTo(x + w, y, x + w, y + h, r)
  ctx.arcTo(x + w, y + h, x, y + h, r)
  ctx.arcTo(x, y + h, x, y, r)
  ctx.arcTo(x, y, x + w, y, r)
  ctx.closePath()
}

// The bullet's column: a dot, a ring around it while the line is being done, a cross when
// it is done, a slashed ring when it was cancelled; "#" for a header and its number for a
// numbered line. The marks are the pad's, so nothing rests on color.
function paintMark(ctx: Ctx, row: RowLayout, c: PaperColors) {
  const { line, mark: x } = row
  const y = row.top + CARD.line / 2
  const over = line.state === 'done' || line.state === 'cancelled'
  if (line.kind === 'header' || line.kind === 'numbered') {
    const text = line.kind === 'header' ? '#' : `${line.number ?? 1}.`
    const f: Font = { size: CARD.size, bold: line.kind === 'header', italic: false, mono: false, spacing: 0 }
    setFont(ctx, f)
    const w = ctx.measureText(text).width
    // A number ends where the words' gutter does, so 9. and 10. line up on their dots.
    const left = line.kind === 'numbered' ? row.left - 7 - w : x - w / 2
    ctx.fillStyle = over ? c.inkMute : c.inkSoft
    ctx.fillText(text, left, y + 1)
    if (over) stroke(ctx, left - 1, y + 1, left + w + 1, y + 1, line.state === 'cancelled' ? c.inkMute : c.accent)
    if (line.state === 'doing') {
      ctx.strokeStyle = c.inkSoft
      ctx.lineWidth = 1.5
      pillPath(ctx, left - 4, y - 10, w + 8, 21)
      ctx.stroke()
    }
    return
  }
  if (line.state === 'done') {
    setFont(ctx, { size: CARD.size * 1.15, bold: false, italic: false, mono: false, spacing: 0 })
    ctx.fillStyle = c.inkMute
    ctx.fillText('×', x - ctx.measureText('×').width / 2, y)
    return
  }
  if (line.state === 'cancelled') {
    const r = 4.2
    ctx.strokeStyle = c.inkMute
    ctx.lineWidth = 1.5
    ctx.beginPath()
    ctx.arc(x, y, r, 0, Math.PI * 2)
    ctx.stroke()
    const d = r * Math.SQRT1_2
    stroke(ctx, x - d, y + d, x + d, y - d, c.inkMute, 1.5)
    return
  }
  ctx.fillStyle = c.inkSoft
  ctx.beginPath()
  ctx.arc(x, y, 3, 0, Math.PI * 2)
  ctx.fill()
  if (line.state === 'doing') {
    ctx.strokeStyle = c.inkSoft
    ctx.lineWidth = 1.5
    ctx.beginPath()
    ctx.arc(x, y, 6.3, 0, Math.PI * 2)
    ctx.stroke()
  }
}

function paintRun(ctx: Ctx, run: Run, y: number, line: ShareLine, c: PaperColors) {
  const over = line.state === 'done' || line.state === 'cancelled'
  const ink = over ? c.inkMute : c.ink
  const size = run.font.size
  if (run.highlight) {
    ctx.save()
    ctx.globalAlpha = 0.26
    ctx.fillStyle = c.accent
    ctx.fillRect(run.x, y - CARD.line * 0.05, run.w, CARD.line * 0.47)
    ctx.restore()
  }
  if (run.code) {
    ctx.save()
    ctx.globalAlpha = 0.07
    ctx.fillStyle = c.ink
    ctx.fillRect(run.x - 1, y - 10, run.w + 2, 20)
    ctx.restore()
  }
  setFont(ctx, run.font)
  if (run.pill) {
    const h = size * 1.45
    ctx.strokeStyle = c.rule
    ctx.lineWidth = 1
    pillPath(ctx, run.x + 0.5, y - h / 2 + 0.5, run.w - 1, h)
    ctx.stroke()
    ctx.fillStyle = over ? c.inkMute : c.inkSoft
    ctx.fillText(run.text, run.x + CARD.pillPad * size, y + 1)
  } else {
    ctx.fillStyle = line.kind === 'divider' ? c.inkMute : ink
    ctx.fillText(run.text, run.x, y + 1)
  }
  const mid = Math.round(y + size * 0.06) + 0.5
  if (run.underline) stroke(ctx, run.x, Math.round(y + size * 0.5) + 0.5, run.x + run.w, Math.round(y + size * 0.5) + 0.5, ink)
  if (run.strike) stroke(ctx, run.x, mid, run.x + run.w, mid, ink)
  // Done is the accent's strike and cancelled a gray one, over the words' own.
  if (over) stroke(ctx, run.x, mid, run.x + run.w, mid, line.state === 'cancelled' ? c.inkMute : c.accent)
}

function paintRow(ctx: Ctx, row: RowLayout, c: PaperColors) {
  const y = row.top + CARD.line / 2
  if (row.line.kind === 'divider') {
    const run = row.lines[0]?.[0]
    const at = Math.round(y) + 0.5
    if (!run) return stroke(ctx, row.left, at, row.right, at, c.rule)
    stroke(ctx, row.left, at, run.x - 10, at, c.rule)
    stroke(ctx, run.x + run.w + 10, at, row.right, at, c.rule)
    return paintRun(ctx, run, y, row.line, c)
  }
  paintMark(ctx, row, c)
  row.lines.forEach((runs, i) => runs.forEach((run) => paintRun(ctx, run, y + i * CARD.line, row.line, c)))
}

// HissyPad's name under the lines: the app's mark (an italic H and the accent's dot), the
// name, and where it lives.
function paintFoot(ctx: Ctx, card: CardLayout, c: PaperColors) {
  const at = Math.round(card.foot) + 0.5
  stroke(ctx, CARD.pad, at, card.width - CARD.pad, at, c.rule)
  const y = card.foot + CARD.footHeight / 2
  const box = 24
  const x = CARD.pad
  ctx.fillStyle = c.paperRaised
  ctx.strokeStyle = c.rule
  ctx.lineWidth = 1
  ctx.beginPath()
  ctx.roundRect(x + 0.5, y - box / 2 + 0.5, box - 1, box - 1, 5)
  ctx.fill()
  ctx.stroke()
  setFont(ctx, { size: 15, bold: false, italic: true, mono: false, spacing: 0 })
  ctx.fillStyle = c.ink
  ctx.fillText('H', x + box / 2 - ctx.measureText('H').width / 2 + 1, y + 1)
  ctx.fillStyle = c.accent
  ctx.beginPath()
  ctx.arc(x + 5.5, y + 2.5, 1.2, 0, Math.PI * 2)
  ctx.fill()
  // In italics, as the app writes its own name.
  setFont(ctx, { size: 15, bold: false, italic: true, mono: false, spacing: 0 })
  ctx.fillStyle = c.ink
  ctx.fillText('HissyPad', x + box + 9, y + 1)
  const site = linkHost(SITE)
  setFont(ctx, { size: 13, bold: false, italic: false, mono: false, spacing: 0 })
  ctx.fillStyle = c.inkMute
  ctx.fillText(site, card.width - CARD.pad - ctx.measureText(site).width, y + 1)
}

export function paintCard(lines: readonly ShareLine[]): HTMLCanvasElement {
  const canvas = document.createElement('canvas')
  const ctx = canvas.getContext('2d')!
  ctx.textBaseline = 'middle'
  const card = layoutCard(lines, measurer(ctx))
  // Twice the size for a sharp picture, less only for one too long for a canvas.
  const scale = Math.min(2, Math.sqrt(MAX_AREA / (card.width * card.height)))
  canvas.width = Math.round(card.width * scale)
  canvas.height = Math.round(card.height * scale)
  ctx.setTransform(scale, 0, 0, scale, 0, 0)
  ctx.textBaseline = 'middle'
  const c = colors()
  ctx.fillStyle = c.paper
  ctx.fillRect(0, 0, card.width, card.height)
  for (const row of card.rows) paintRow(ctx, row, c)
  paintFoot(ctx, card, c)
  return canvas
}

// The canvas as a PNG, made at once (toBlob answers later, and a share sheet has to be
// asked for while the press that asked is still fresh).
export function canvasPng(canvas: HTMLCanvasElement): Blob {
  const data = atob(canvas.toDataURL('image/png').split(',')[1] ?? '')
  const bytes = new Uint8Array(data.length)
  for (let i = 0; i < data.length; i++) bytes[i] = data.charCodeAt(i)
  return new Blob([bytes], { type: 'image/png' })
}
