// Lines as a picture to send (the toolbar's Share, 2026-12-15): what the picture holds,
// with nothing of how it is drawn. The web paints it on a canvas and the phone lays it out
// as views and takes a shot of them, so the two start from the same lines.
import { inlineSpans, linkHost, URL_RE, type InlineSpan } from './inline'
import { buildIndex, flatten, listNumbers, topmost } from './tree'
import { kindOf, stateOf, type LineState, type NodeKind, type Rows } from './types'

export interface ShareLine {
  id: string
  depth: number // 0 for a line that was picked, one more for each level under it
  kind: NodeKind
  state: LineState
  text: string
  number: number | null // a numbered line's place in its list
}

// The picked lines and what is under each, as the pad shows them: a folded line's sub
// items are left out, and so is a blank line with nothing under it. `numbers` is each
// line's number where it lives, for a view that lifts lines out of their lists (an hour).
export function shareLines(rows: Rows, ids: Iterable<string>, numbers?: ReadonlyMap<string, number>): ShareLine[] {
  const index = buildIndex(rows)
  const nums = numbers ?? listNumbers(index)
  const out: ShareLine[] = []
  const add = (id: string, depth: number, kids: boolean) => {
    const r = rows[id]
    if (!r) return
    if (r.text.trim() === '' && !r.divider && !kids) return
    out.push({ id, depth, kind: kindOf(r), state: r.divider ? 'open' : stateOf(r), text: r.text, number: r.numbered ? (nums.get(id) ?? null) : null })
  }
  for (const top of topmost(index, ids)) {
    const under = rows[top]?.collapsed ? [] : flatten(index, true, top)
    add(top, 0, under.length > 0)
    under.forEach((f, i) => add(f.id, f.depth + 1, (under[i + 1]?.depth ?? -1) > f.depth))
  }
  return out
}

// A line's words in the stretches a picture draws: the inline marks as the pad has them,
// and each link (outside code) a stretch of its own that reads as its host, as the pad's
// pill does.
export interface SharePiece extends InlineSpan {
  link: boolean
}
export function sharePieces(text: string): SharePiece[] {
  const out: SharePiece[] = []
  for (const sp of inlineSpans(text)) {
    if (sp.code) { out.push({ ...sp, link: false }); continue }
    let last = 0
    for (const m of sp.text.matchAll(URL_RE)) {
      if (m.index > last) out.push({ ...sp, text: sp.text.slice(last, m.index), link: false })
      out.push({ ...sp, text: linkHost(m[0]), link: true })
      last = m.index + m[0].length
    }
    if (last < sp.text.length) out.push({ ...sp, text: sp.text.slice(last), link: false })
  }
  return out
}
