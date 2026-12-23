// Outline text <-> rows. The import side is how the Google Docs inbox moves over: Docs
// copies a nested list as lines with leading tabs or spaces and a bullet glyph per level
// (•, ○, ■, -, *, 1.). The export side is for copying a subtree back out as plain text.
import type { OpCtx, Rows } from './types'
import { ranksBetween } from './rank'
import { allocateRanks, buildIndex, childrenOf, flatten, listNumbers, topmost } from './tree'
import type { NodeRow } from './types'
import type { Placement } from './ops'

export interface OutlineLine {
  text: string
  depth: number
  numbered?: boolean // the line carried a "1." style marker
  header?: boolean   // the line carried a "# " marker (Markdown heading)
  divider?: boolean  // the line was a rule: "---", or "--- Words ---" for a section divider that says something
  checkbox?: boolean // the line carried a "[ ] " or "[x] " marker, after its bullet or alone (a Markdown task)
  done?: boolean     // a checkbox that came ticked
}

const BULLET = /^(?:[-*+•◦○●■▪►]|(\d{1,3})[.)]|[a-z][.)]|(#{1,6}))(?:\s+|$)/u
// Three or more hyphens (or one long dash, as a phone's keyboard makes of them), then words, then the same again or nothing.
const DIVIDER = /^(?:-{3,}|—+)(?:\s+(.*?))?(?:\s+(?:-{3,}|—+))?$/u
// A Markdown task's box, after the bullet ("- [ ] milk") or with none.
const BOX = /^\[([ xX]?)\](?:\s+|$)/u
const TAB_WIDTH = 4

function indentWidth(line: string): number {
  let w = 0
  for (const c of line) {
    if (c === ' ') w += 1
    else if (c === '\t') w += TAB_WIDTH - (w % TAB_WIDTH)
    else break
  }
  return w
}

// Depth comes from an indent stack (like a Python lexer), so 2-space, 4-space and tab
// indents all work as long as each file is consistent with itself. Blank lines become
// blank root nodes (spacers), runs of blanks collapse to one, and leading/trailing blanks
// are dropped.
export function parseOutline(text: string): OutlineLine[] {
  const lines = text.replace(/\r\n?/g, '\n').split('\n')
  const out: OutlineLine[] = []
  const stack: number[] = [0]
  for (const raw of lines) {
    const trimmedEnd = raw.replace(/\s+$/u, '')
    if (trimmedEnd.trim() === '') {
      if (out.length > 0 && (out.at(-1)!.text !== '' || out.at(-1)!.divider)) out.push({ text: '', depth: 0 })
      continue
    }
    const w = indentWidth(trimmedEnd)
    while (stack.length > 1 && w < stack.at(-1)!) stack.pop()
    if (w > stack.at(-1)!) stack.push(w)
    const depth = stack.length - 1
    const stripped = trimmedEnd.trimStart()
    const rule = DIVIDER.exec(stripped)
    if (rule) {
      out.push({ text: rule[1] ?? '', depth, divider: true })
      continue
    }
    const m = BULLET.exec(stripped)
    const marked = m ? stripped.slice(m[0].length) : stripped
    const box = m?.[1] === undefined && m?.[2] === undefined ? BOX.exec(marked) : null
    const body = box ? marked.slice(box[0].length) : marked
    const line: OutlineLine = { text: body, depth }
    if (m?.[1] !== undefined) line.numbered = true
    else if (m?.[2] !== undefined) line.header = true
    else if (box) {
      line.checkbox = true
      if (box[1] !== '' && box[1] !== ' ') line.done = true
    }
    out.push(line)
  }
  while (out.length > 0 && out.at(-1)!.text === '' && !out.at(-1)!.divider) out.pop()
  return out
}

// Insert parsed lines at a placement. depth 0 lines become siblings at the placement,
// deeper lines nest under the nearest shallower line above them (a jump of more than one
// level is clamped, so a ragged paste never loses a line). A line indented under a divider
// comes out beside it: a divider takes no lines.
export function insertOutline(
  rows: Rows,
  ctx: OpCtx,
  lines: readonly OutlineLine[],
  p: Placement,
): { rows: Rows; ids: string[] } {
  if (lines.length === 0) return { rows, ids: [] }
  const index = buildIndex(rows)

  // Pass 1: resolve each line's parent (line index, or -1 for the placement parent).
  const parentLine: number[] = []
  const lastAtDepth: number[] = []
  let prevDepth = -1
  lines.forEach((l, i) => {
    const depth = Math.min(l.depth, prevDepth + (i > 0 && lines[i - 1]!.divider ? 0 : 1))
    parentLine.push(depth === 0 ? -1 : lastAtDepth[depth - 1]!)
    lastAtDepth[depth] = i
    lastAtDepth.length = depth + 1
    prevDepth = depth
  })

  // Pass 2: one rank run per parent, so siblings get evenly split ranks.
  const counts = new Map<number, number>()
  for (const pl of parentLine) counts.set(pl, (counts.get(pl) ?? 0) + 1)
  const ranks = new Map<number, string[]>()
  const out: Record<string, Rows[string]> = { ...rows }
  for (const [pl, n] of counts) {
    if (pl === -1) {
      const sibs = childrenOf(index, p.parentId)
      const alloc = allocateRanks(sibs, p.afterId, n)
      ranks.set(pl, alloc.ranks)
      for (const f of alloc.fixes) out[f.id] = { ...out[f.id]!, rank: f.rank, updatedAt: ctx.now() }
    } else {
      ranks.set(pl, ranksBetween(null, null, n))
    }
  }

  const ids: string[] = []
  const used = new Map<number, number>()
  lines.forEach((l, i) => {
    const pl = parentLine[i]!
    const k = used.get(pl) ?? 0
    used.set(pl, k + 1)
    const id = ctx.newId()
    ids.push(id)
    const ticked = l.checkbox === true && l.done === true && l.numbered !== true && l.header !== true && l.divider !== true
    out[id] = {
      id,
      parentId: pl === -1 ? p.parentId : ids[pl]!,
      rank: ranks.get(pl)![k]!,
      text: l.text,
      done: ticked,
      doneAt: ticked ? ctx.now() : null,
      doing: false,
      cancelled: false,
      collapsed: false,
      numbered: l.numbered === true,
      header: l.header === true && l.numbered !== true,
      divider: l.divider === true,
      checkbox: l.checkbox === true && l.numbered !== true && l.header !== true && l.divider !== true,
      pad: false,
      slot: null,
      pinned: false,
      countHidden: false, icon: null, color: null, hidden: false, laterRank: null, slotRank: null,
      due: null,
      fresh: false, repeat: null, origin: null,
      updatedAt: ctx.now(),
      deletedAt: null,
      trashed: false,
    }
  })
  return { rows: out, ids }
}

export interface OutlineFormat {
  bullet?: string // prefix per line, default '- '
  indent?: string // per depth, default two spaces
  done?: string   // suffix for done nodes, default ' (done)'
  prefix?: (row: NodeRow) => string // put in front of a line's text, after its marker (a category's emoji)
  numbers?: ReadonlyMap<string, number> | undefined // each line's number, when `rows` is a view that lifts lines out of their lists (an hour)
}

// Plain-text outline of the given nodes (topmost only, with their subtrees), relative to
// the shallowest one. Numbered lines keep their "1. " marker, headers their "# " and a
// divider is "--- Words ---" (or "---"), so all three survive a round trip; a checkbox is "[ ] " after
// its bullet, or "[x] " ticked (which says it is done, so it gets no done suffix). Collapsed state is ignored: copy gives you everything.
export function toOutline(rows: Rows, ids: Iterable<string>, fmt: OutlineFormat = {}): string {
  const bullet = fmt.bullet ?? '- '
  const indent = fmt.indent ?? '  '
  const doneMark = fmt.done ?? ' (done)'
  const pre = fmt.prefix ?? (() => '')
  const index = buildIndex(rows)
  const numbers = fmt.numbers ?? listNumbers(index)
  const mark = (id: string) => (numbers.has(id) ? `${numbers.get(id)}. ` : rows[id]!.header ? '# ' : rows[id]!.checkbox ? `${bullet}[${rows[id]!.done ? 'x' : ' '}] ` : bullet)
  const line = (row: NodeRow) => (row.divider ? dividerText(row.text) : mark(row.id) + pre(row) + row.text + (row.done && !row.checkbox ? doneMark : ''))
  const lines: string[] = []
  for (const top of topmost(index, ids)) {
    lines.push(line(rows[top]!))
    for (const r of flatten(index, false, top)) lines.push(indent.repeat(r.depth + 1) + line(rows[r.id]!))
  }
  return lines.join('\n')
}

// A divider as plain text: what parseOutline reads back as one.
export function dividerText(text: string): string {
  return text.trim() === '' ? '---' : `--- ${text.trim()} ---`
}

function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

// The same nodes as nested HTML lists, for the rich-text half of the clipboard: a word
// processor or chat box pastes it as real bullets. Runs of numbered siblings become <ol>,
// everything else <ul>; headers are bold, done lines struck through. Single-line, no
// styling, so it pastes the same everywhere. With `numbers` (an hour's lines, lifted out of
// their lists) each numbered item says its own number.
export function toOutlineHtml(rows: Rows, ids: Iterable<string>, prefix: (row: NodeRow) => string = () => '', numbers?: ReadonlyMap<string, number>): string {
  const index = buildIndex(rows)
  const tops = topmost(index, ids).map((id) => rows[id]!)
  const item = (row: NodeRow): string => {
    if (row.divider) return `<li>${escapeHtml(dividerText(row.text))}</li>`
    const text = escapeHtml(prefix(row) + row.text)
    const body = row.header ? `<b>${text}</b>` : row.done ? `<s>${text}</s>` : text
    const value = numbers?.has(row.id) ? ` value="${numbers.get(row.id)}"` : ''
    return `<li${value}>${body}${lists(childrenOf(index, row.id))}</li>`
  }
  const lists = (siblings: readonly NodeRow[]): string => {
    let out = ''
    let i = 0
    while (i < siblings.length) {
      const numbered = siblings[i]!.numbered
      let j = i
      while (j < siblings.length && siblings[j]!.numbered === numbered) j++
      const tag = numbered ? 'ol' : 'ul'
      out += `<${tag}>${siblings.slice(i, j).map(item).join('')}</${tag}>`
      i = j
    }
    return out
  }
  return lists(tops)
}
