// The Diary's rich text (Kevin, 2026-12-29: "I do want rich text"): agos's ranges.js, marks.js
// and doc.js as they were on that day, in one file and typed. A paragraph's words are
// `{ text, styles }`: bold and the other styles are stretches beside the text, never symbols
// in it, and typed Markdown becomes a style when it is finished. A list is in the text: an
// item is a line that starts with "- " or "1. ", two spaces more for each level it is under
// another, and "# " starts a heading; a screen draws those signs as dots, numbers and big
// letters. Pure: no DOM. A fix here may be worth taking back to agos, and the other way.

export type Cut = [number, number]
export const DOC_STYLES = ['bold', 'italic', 'underline', 'strike', 'highlight', 'code'] as const
export type DocStyle = (typeof DOC_STYLES)[number]
export type DocStyles = Partial<Record<DocStyle, Cut[]>>
export interface Doc { text: string; styles: DocStyles }
export type DocKind = 'heading' | 'bullet' | 'number' | null
export interface DocSign { kind: DocKind; size: number; depth: number; n: number }
// A line of a text: from `from` to `to`, the line break in neither, the words from `start` on.
export interface DocLine extends DocSign { from: number; start: number; to: number }
// A marked stretch, `len` being how long the symbols are at each end.
export interface DocMark { from: number; to: number; mark: DocStyle | 'link'; len: number }
// What moves the cursor answers with the words and where it is.
export interface DocAt { doc: Doc; at: number }

// ---- stretches of a text, and its styles --------------------------------------------------
// A stretch is [from, to]. Lists of them are sorted and apart. `styles` holds one list per
// style that is used. Every function answers with a new value and leaves the old one alone.

export function addCut(cut: readonly Cut[], from: number, to: number): Cut[] {
  if (to <= from) return [...cut]
  const out: Cut[] = []
  for (const [a, b] of cut) {
    if (b < from || a > to) out.push([a, b])
    else { from = Math.min(from, a); to = Math.max(to, b) }
  }
  out.push([from, to])
  return out.sort((x, y) => x[0] - y[0])
}

export function dropCut(cut: readonly Cut[], from: number, to: number): Cut[] {
  const out: Cut[] = []
  for (const [a, b] of cut) {
    if (b <= from || a >= to) { out.push([a, b]); continue }
    if (a < from) out.push([a, from])
    if (b > to) out.push([to, b])
  }
  return out
}

// Changes every list with `change(list, style)`. The styles come out in one order, and none is empty.
export function restyle(styles: DocStyles, change: (list: Cut[], style: DocStyle) => Cut[]): DocStyles {
  const out: DocStyles = {}
  for (const style of DOC_STYLES) {
    const list = change(styles[style] ?? [], style).reduce<Cut[]>((all, [a, b]) => addCut(all, a, b), [])
    if (list.length) out[style] = list
  }
  return out
}

// The styles once the text from `from` to `to` has made way for `size` new letters, in the styles `on`.
export function shiftStyles(styles: DocStyles, from: number, to: number, size: number, on: readonly DocStyle[] = []): DocStyles {
  const by = size - (to - from)
  return restyle(styles, (list, style) => {
    const moved = dropCut(list, from, to).flatMap<Cut>(([a, b]) => (b <= from ? [[a, b]] : a >= to ? [[a + by, b + by]] : [[a, from], [from + size, b + by]]))
    return on.includes(style) ? addCut(moved, from, from + size) : moved
  })
}

// The styles of a part of the text, as that part has them.
const within = (styles: DocStyles, from: number, to: number) => restyle(styles, (list) => list.map<Cut>(([a, b]) => [Math.max(a, from) - from, Math.min(b, to) - from]))

// Which styles the letter after `at` has.
export const stylesAt = (styles: DocStyles, at: number): DocStyle[] => DOC_STYLES.filter((style) => styles[style]?.some(([a, b]) => a <= at && b > at))

const both = (a: DocStyles, b: DocStyles) => restyle(a, (list, style) => [...list, ...(b[style] ?? [])])

// Styles as stored or sent, in today's shape: lists of whole stretches inside the text.
export function cleanStyles(raw: unknown, size: number): DocStyles {
  if (!raw || typeof raw !== 'object') return {}
  const from = raw as Record<string, unknown>
  return restyle({}, (_, style) => {
    const list = from[style]
    if (!Array.isArray(list)) return []
    return list
      .filter((c): c is Cut => Array.isArray(c) && Number.isInteger(c[0]) && Number.isInteger(c[1]) && c[0] >= 0 && c[1] > c[0])
      .map<Cut>(([a, b]) => [Math.min(a, size), Math.min(b, size)])
      .filter(([a, b]) => b > a)
  })
}

// ---- Markdown marks -----------------------------------------------------------------------
// **bold**, *italic* or _italic_, __underline__, ~~strikethrough~~, ==highlight==, `code` and
// links. The inline rules are the pad's (inline.ts): an opening mark touches the word after
// it and no letter before it, a closing one the other way around, so 2 * 3 * 4 and
// snake_case stay plain. Nothing in code or in a link is a mark, and a backslash keeps a
// symbol plain. If one changes, look at the other.

const DOC_URL_RE = /https?:\/\/[^\s<>"')\]]*[^\s<>"')\]*_~=`.,;:!?]/g
const WORD = /[\p{L}\p{N}]/u
const SPACE = /\s/
const PUNCT = /[!-/:-@[-`{-~]/
const MARKS: Record<string, DocStyle> = { '**': 'bold', '*': 'italic', _: 'italic', __: 'underline', '~~': 'strike', '==': 'highlight' }

// The code spans (backticks included) and the positions a backslash made plain.
function literals(text: string): { code: Cut[]; escaped: Set<number> } {
  const code: Cut[] = []
  const escaped = new Set<number>()
  let i = 0
  while (i < text.length) {
    const ch = text[i]!
    if (ch === '\\' && i + 1 < text.length && PUNCT.test(text[i + 1]!)) {
      escaped.add(i + 1)
      i += 2
    } else if (ch === '`') {
      let j = i
      while (text[j] === '`') j++
      const n = j - i
      let end = -1
      for (let k = j; k < text.length && text[k] !== '\n'; ) {
        if (text[k] !== '`') { k++; continue }
        let m = k
        while (text[m] === '`') m++
        if (m - k === n) { end = m; break }
        k = m
      }
      if (end > j) {
        code.push([i, end])
        i = end
      } else i = j
    } else i++
  }
  return { code, escaped }
}

interface Token { at: number; len: number; sym: string; open: boolean; close: boolean }
function tokens(text: string, code: readonly Cut[], escaped: ReadonlySet<number>): Token[] {
  const skip: Cut[] = [...code]
  for (const m of text.matchAll(DOC_URL_RE)) skip.push([m.index, m.index + m[0].length])
  const out: Token[] = []
  let i = 0
  while (i < text.length) {
    const ch = text[i]!
    if ((ch !== '*' && ch !== '_' && ch !== '~' && ch !== '=') || escaped.has(i)) { i++; continue }
    let j = i
    while (text[j] === ch && !escaped.has(j)) j++
    const at = i
    const n = j - i
    i = j
    if (skip.some(([a, b]) => at >= a && at < b)) continue
    const prev = text[at - 1]
    const next = text[j]
    const open = next !== undefined && !SPACE.test(next) && (prev === undefined || !WORD.test(prev))
    const close = prev !== undefined && !SPACE.test(prev) && (next === undefined || !WORD.test(next))
    if (!open && !close) continue
    const one = { open, close }
    if (ch === '~' || ch === '=') {
      if (n === 2) out.push({ at, len: 2, sym: ch + ch, ...one })
    } else if (n === 1 || n === 2) {
      out.push({ at, len: n, sym: ch.repeat(n), ...one })
    } else if (n === 3) {
      // ***both***: the double mark is the outer one on either side.
      const outer = { len: 2, sym: ch + ch, ...one }
      const inner = { len: 1, sym: ch, ...one }
      if (close && !open) out.push({ at, ...inner }, { at: at + 1, ...outer })
      else out.push({ at, ...outer }, { at: at + 2, ...inner })
    }
  }
  return out
}

const urls = (text: string): DocMark[] => [...text.matchAll(DOC_URL_RE)].map((m) => ({ from: m.index, to: m.index + m[0].length, mark: 'link', len: 0 }))

function inLine(text: string): DocMark[] {
  if (!/[*_~=`]/.test(text)) return urls(text)
  const { code, escaped } = literals(text)
  const out: DocMark[] = code.map(([from, to]) => ({ from, to, mark: 'code', len: /^`+/.exec(text.slice(from, to))![0].length }))
  // A closer takes the nearest opener of its own symbol, and what was opened after that one is dropped.
  const stack: Token[] = []
  for (const t of tokens(text, code, escaped)) {
    let k = -1
    if (t.close) for (let s = stack.length - 1; s >= 0; s--) {
      if (stack[s]!.sym !== t.sym) continue
      if (stack[s]!.at + stack[s]!.len < t.at) k = s
      break
    }
    if (k >= 0) {
      out.push({ from: stack[k]!.at, to: t.at + t.len, mark: MARKS[t.sym]!, len: t.len })
      stack.length = k
    } else if (t.open) stack.push(t)
  }
  return [...out, ...urls(text).filter((l) => !code.some(([a, b]) => l.from >= a && l.from < b))]
}

// The marked stretches of a text. A mark does not go on into the next line.
export function docMarks(text: string): DocMark[] {
  let at = 0
  return text.split('\n').flatMap((line) => {
    const from = at
    at += line.length + 1
    return inLine(line).map((m) => ({ ...m, from: m.from + from, to: m.to + from }))
  })
}

// ---- the words and what the keys do to them -----------------------------------------------

const DEEP = 5
const SIGN = new RegExp(`^(?:((?:  ){0,${DEEP}})(?:- |(\\d{1,3})\\. )|# )`)

// How a line starts.
export function docSign(line: string): DocSign {
  const m = SIGN.exec(line)
  if (!m) return { kind: null, size: 0, depth: 0, n: 0 }
  if (m[1] === undefined) return { kind: 'heading', size: 2, depth: 0, n: 0 }
  return { kind: m[2] ? 'number' : 'bullet', size: m[0].length, depth: m[1].length / 2, n: Number(m[2] ?? 0) }
}
const item = (line: DocSign) => line.kind === 'bullet' || line.kind === 'number'
const signOf = (kind: DocKind, depth: number, n: number) => '  '.repeat(depth) + (kind === 'number' ? `${n}. ` : '- ')

// A plain field cannot draw a sign, so it shows a bullet's as the mark a locked paragraph has
// for its level, in the sign's own two places: a place in what is shown is a place in the text.
export const BULLETS = ['•', '◦', '▪'] as const
export const bulletOf = (depth: number): string => BULLETS[depth % 3]!
export const docDrawn = (text: string): string => text.split('\n').map((line) => {
  const s = docSign(line)
  return s.kind === 'bullet' ? `${line.slice(0, s.size - 2)}${bulletOf(s.depth)} ${line.slice(s.size)}` : line
}).join('\n')
const DRAWN = new RegExp(`^((?:  ){0,${DEEP}})[${BULLETS.join('')}] `)
export const docUndrawn = (shown: string): string => shown.split('\n').map((line) => line.replace(DRAWN, '$1- ')).join('\n')

export function docLines(text: string): DocLine[] {
  let at = 0
  return text.split('\n').map((line) => {
    const from = at
    const s = docSign(line)
    at += line.length + 1
    return { ...s, from, start: from + s.size, to: from + line.length }
  })
}
const lineAt = (text: string, at: number): DocLine => docLines(text).findLast((line) => line.from <= at)!

export const docPart = ({ text, styles }: Doc, from: number, to: number): Doc => ({ text: text.slice(from, to), styles: within(styles, from, to) })
export const EMPTY_DOC: Doc = { text: '', styles: {} }
// Is there nothing but signs?
export const docBare = ({ text }: Pick<Doc, 'text'>): boolean => docLines(text).every((line) => !text.slice(line.start, line.to).trim())

// Puts `words` in place of a part, in the styles `on`.
export const docSplice = ({ text, styles }: Doc, from: number, to: number, words: string, on: readonly DocStyle[] = []): Doc => ({ text: text.slice(0, from) + words + text.slice(to), styles: shiftStyles(styles, from, to, words.length, on) })

// The styles new words get by themselves: those of what they replace, else of the letter before them.
export function docUsual({ text, styles }: Doc, from: number, to = from): DocStyle[] {
  return stylesAt(styles, to > from || from <= lineAt(text, from).start ? from : from - 1)
}

// Gives several lines a new sign. `signs` is [line, sign] by place.
function resign(doc: Doc, at: number, signs: readonly (readonly [DocLine, string])[]): DocAt {
  for (const [line, put] of [...signs].reverse()) {
    if (at >= line.start) at += put.length - line.size
    else if (at > line.from) at = line.from + put.length
    doc = docSplice(doc, line.from, line.start, put)
  }
  return { doc, at }
}

// Numbers count on from the first of their list. A list under an item is a list of its own.
export function docRenumber(doc: Doc, at: number): DocAt {
  const last: (number | undefined)[] = []
  const signs: [DocLine, string][] = []
  for (const line of docLines(doc.text)) {
    if (!item(line)) { last.length = 0; continue }
    last.length = Math.min(last.length, line.depth + 1)
    const n: number | undefined = line.kind === 'number' ? (last[line.depth] ?? line.n - 1) + 1 : undefined
    last[line.depth] = n
    if (n && n !== line.n && n < 1000) signs.push([line, signOf('number', line.depth, n)])
  }
  return resign(doc, at, signs)
}

// Moves the items from `from` to `to` one level in (1) or out (-1), and what is under them
// along. Null when none can: an item goes at most one level under the one before it.
export function docNest(doc: Doc, from: number, to: number, by: number): (DocAt & { to: number }) | null {
  const signs: [DocLine, string][] = []
  let before: number | null = null
  let moving = -1
  for (const line of docLines(doc.text)) {
    const picked = item(line) && line.to >= from && line.from <= to
    if (!item(line)) { before = null; moving = -1; continue }
    let { depth } = line
    if (moving >= 0 && depth > moving) depth += by
    else {
      moving = -1
      const can = by < 0 ? depth > 0 : before !== null && depth <= before
      if (picked && can) { moving = depth; depth += by }
    }
    depth = Math.max(0, Math.min(DEEP, depth))
    if (depth !== line.depth) signs.push([line, signOf(line.kind, depth, 1)])
    before = depth
  }
  if (!signs.length) return null
  const a = resign(doc, from, signs)
  const b = resign(doc, to, signs)
  const one = docRenumber(a.doc, a.at)
  const two = docRenumber(a.doc, b.at)
  return { doc: one.doc, at: one.at, to: two.at }
}

// Backspace at the start of a line's words: out one level, then no sign at all. Null anywhere else.
export function docUnsign(doc: Doc, at: number): DocAt | null {
  const line = lineAt(doc.text, at)
  if (!line.size || at !== line.start) return null
  if (line.depth) return docNest(doc, at, at, -1)
  // The next number takes the place of the one that is gone.
  const below = docLines(doc.text).find((other) => other.from === line.to + 1)
  if (line.kind === 'number' && below?.kind === 'number' && !below.depth) doc = docSplice(doc, below.from, below.start, signOf('number', 0, line.n))
  return docRenumber(docSplice(doc, line.from, line.start, ''), line.from)
}

// Enter: the paragraphs to lock, what stays, and the cursor in it. A list goes on, anything else is locked.
export function docEnter(doc: Doc, from: number, to: number): DocAt & { lock: Doc[] } {
  doc = docSplice(doc, from, to, '')
  const { text } = doc
  const line = lineAt(text, from)
  if (item(line)) {
    if (text.slice(line.start, line.to).trim()) {
      const put = `\n${signOf(line.kind, line.depth, line.n + 1)}`
      return { lock: [], ...docRenumber(docSplice(doc, from, from, put), from + put.length) }
    }
    // In an item with nothing in it: out one level, or the list is over.
    if (line.depth) { const out = docNest(doc, from, from, -1)!; return { lock: [], doc: out.doc, at: out.at } }
    return { lock: [docPart(doc, 0, line.from)].filter((d) => !docBare(d)), doc: docPart(doc, Math.min(line.to + 1, text.length), text.length), at: 0 }
  }
  const done = docPart(doc, 0, from)
  return docBare(done) ? { lock: [], doc, at: from } : { lock: [done], doc: docPart(doc, from, text.length), at: 0 }
}

// Pasting: a paragraph a line, but the items of a list stay together.
export function docPaste(doc: Doc, from: number, to: number, put: Doc): DocAt & { lock: Doc[] } {
  const { size } = docSign(put.text)
  if (size && from > lineAt(doc.text, from).from) put = docPart(put, size, put.text.length) // the line has its start already
  const spliced = docSplice(doc, from, to, put.text)
  const end = from + put.text.length
  const whole: Doc = { text: spliced.text, styles: both(spliced.styles, shiftStyles(put.styles, 0, 0, from)) }
  const all = docLines(whole.text)
  const stops = [0]
  all.forEach((line, i) => {
    const gap = line.from - 1 // the line break before this line
    if (i && gap >= from && gap < end && !(item(line) && item(all[i - 1]!))) stops.push(line.from)
  })
  const parts = stops.map((a, i) => docPart(whole, a, i + 1 < stops.length ? stops[i + 1]! - 1 : whole.text.length))
  const last = parts.pop()!
  return { lock: parts.filter((d) => !docBare(d)).map((d) => docRenumber(d, 0).doc), ...docRenumber(last, Math.max(0, last.text.length - (whole.text.length - end))) }
}

// Text from elsewhere: its lists in our signs, whatever they were indented with, and its Markdown as styles.
export function docTidy(text: string): Doc {
  const deep: number[] = []
  const said = text.replace(/\r\n?/g, '\n').split('\n').map((line) => {
    const m = /^([ \t]*)(?:[-*+\u2022\u25e6\u25aa]|(\d{1,3})[.)])[ \t]+(?=\S)/.exec(line)
    if (!m) { deep.length = 0; return line }
    const wide = m[1]!.replaceAll('\t', '    ').length
    while (deep.length && deep.at(-1)! >= wide) deep.pop()
    deep.push(wide)
    return signOf(m[2] ? 'number' : 'bullet', Math.min(DEEP, deep.length - 1), Number(m[2])) + line.slice(m[0].length)
  }).join('\n')
  return docStyled({ text: said, styles: {} }).doc
}

// Markdown marks become styles, and their symbols go. All of them, or those in `found`.
export function docStyled(doc: Doc, at = 0, found: readonly DocMark[] = docMarks(doc.text).filter((m) => m.mark !== 'link')): DocAt {
  let { styles } = doc
  for (const m of found) styles = restyle(styles, (list, style) => (style === m.mark ? addCut(list, m.from + m.len, m.to - m.len) : list))
  doc = { text: doc.text, styles }
  for (const [a, b] of found.flatMap<Cut>((m) => [[m.from, m.from + m.len], [m.to - m.len, m.to]]).sort((x, y) => y[0] - x[0])) {
    doc = docSplice(doc, a, b, '')
    if (at >= b) at -= b - a; else if (at > a) at = a
  }
  return { doc, at }
}

// What was just typed, up to `at`, may have finished a mark or a sign. Null when it did not.
// `off` is the styles that were just closed: the next letter does not have them.
export function docFinish(doc: Doc, at: number): (DocAt & { off: DocStyle[] }) | null {
  const { text } = doc
  const line = lineAt(text, at)
  if (text.slice(line.from, at) === '* ') return { doc: docSplice(doc, line.from, at, '- '), at, off: [] }
  const found = docMarks(text.slice(line.from, line.to)).map((m) => ({ ...m, from: m.from + line.from, to: m.to + line.from })).filter((m) => m.mark !== 'link' && m.to === at)
  return found.length ? { ...docStyled(doc, at, found), off: found.map((m) => m.mark as DocStyle) } : null
}

// Puts a style on the words from `from` to `to`, or takes it off if they all have it. Signs and line breaks have none.
const spans = (text: string, from: number, to: number) => docLines(text).map<Cut>((line) => [Math.max(from, line.start), Math.min(to, line.to)]).filter(([a, b]) => b > a)
export function docHas({ text, styles }: Doc, from: number, to: number, style: DocStyle): boolean {
  const all = spans(text, from, to)
  return all.length > 0 && all.every(([a, b]) => (styles[style] ?? []).some(([x, y]) => x <= a && y >= b))
}
export function docToggle(doc: Doc, from: number, to: number, style: DocStyle): Doc {
  const change = docHas(doc, from, to, style) ? dropCut : addCut
  const all = spans(doc.text, from, to)
  return { text: doc.text, styles: restyle(doc.styles, (list, s) => (s === style ? all.reduce((l, [a, b]) => change(l, a, b), list) : list)) }
}

// What was put in to get from one text to the other, with the cursor after it: [from, to, words], in place of from-to.
export function docChanged(old: string, text: string, at: number): [number, number, string] {
  const after = text.slice(at)
  let end = old.endsWith(after) ? after.length : 0
  if (!end) while (end < Math.min(old.length, text.length) && old[old.length - 1 - end] === text[text.length - 1 - end]) end++
  const most = Math.min(old.length, text.length) - end
  let from = 0
  while (from < most && old[from] === text[from]) from++
  return [from, old.length - end, text.slice(from, text.length - end)]
}

export const docInList = ({ text }: Pick<Doc, 'text'>, at: number): boolean => item(lineAt(text, at))
// Is this the start of an item's words?
export const docStarts = ({ text }: Pick<Doc, 'text'>, at: number): boolean => { const line = lineAt(text, at); return item(line) && line.start === at }

// How many words a text has: its signs are none.
export function docWords(text: string): number {
  let n = 0
  for (const line of docLines(text)) n += text.slice(line.start, line.to).split(/\s+/).filter(Boolean).length
  return n
}
