// What is selected and what is being edited, in the pad shown. Selection is a list of
// row ids in visible order with an anchor (where a shift-range starts) and a focus (where
// it ends); editing is one row id with a caret.
import { buildIndex, childrenOf, groupPad, isLive, setCollapsed, type SectionHead } from '@hissypad/core'
import { log } from './log'
import { apply, cmdFoldEverything, cmdFoldLater, cmdFoldSection, dayHeads, headKey, inSortMode, unfoldedIds, usePad, type Caret, type PadState } from './store'

const get = () => usePad.getState()
const set = usePad.setState

export function edit(id: string, caret: Caret = 'end') {
  const cur = get().editing
  log('edit', { id: id.slice(0, 8), caret })
  set({ editing: { id, caret, rev: (cur?.rev ?? 0) + 1 }, selection: [], anchorId: null, focusId: null, cursorId: id })
}

// A picker (Hour…), Search or any other dialog takes focus, and that ends the edit.
// holdEditing notes the line being edited as it opens, with where the caret is in it;
// resumeEditing, called when it has closed, puts the caret back there, unless something else
// got edited or selected meanwhile, or the line is no longer on screen (Search went to a line).
// Where the caret is, is the platform's to say (`setCaretReader`: the web reads its
// textarea); with no reader the caret comes back at the line's end.
let held: { id: string; caret: Caret } | null = null
let caretReader: (() => number | null) | null = null
export function setCaretReader(read: (() => number | null) | null) {
  caretReader = read
}
// Where the caret is in a line, when it is the one being typed in, nothing is selected and
// the caret is between two of its words' characters: where a toolbar's new line splits it.
export function caretWithin(id: string): number | null {
  const s = get()
  if (s.editing?.id !== id || s.selection.length > 0) return null
  const at = caretReader?.() ?? null
  const len = s.rows[id]?.text.length ?? 0
  return at !== null && at > 0 && at < len ? at : null
}
export function holdEditing() {
  // With no line being typed in, the last note stays: the press that led here (the sidebar's
  // +) may have ended the edit a moment before, and noted it as it did.
  const id = get().editing?.id ?? null
  if (id !== null) held = { id, caret: caretReader?.() ?? 'end' }
}
export function resumeEditing() {
  const was = held
  held = null
  const s = get()
  if (!was || s.editing || s.selection.length > 0 || !isLive(s.rows[was.id])) return
  edit(was.id, was.caret)
}

export function stopEditing() {
  if (get().editing) log('edit:stop')
  set({ editing: null })
}

export function visibleIds(state: PadState = get()): string[] {
  // (A day's view leaves out the rows of its folded sections.)
  return unfoldedIds(state)
}

export function select(ids: string[], anchorId: string | null, focusId: string | null = anchorId) {
  const order = new Map(visibleIds().map((id, i) => [id, i]))
  const sorted = [...new Set(ids)].filter((id) => order.has(id)).sort((a, b) => order.get(a)! - order.get(b)!)
  log('select', { n: sorted.length, ids: sorted.slice(0, 6).map((i) => i.slice(0, 8)) })
  set({ selection: sorted, anchorId, focusId, editing: null, cursorId: focusId ?? anchorId ?? sorted.at(-1) ?? get().cursorId })
}

export function clearSelection() {
  set({ selection: [], anchorId: null, focusId: null })
}

// Tap on a bullet. Shift ranges from the anchor. Once anything is selected, a plain tap
// toggles the line in or out (no modifier needed, so it works on a phone); the toolbar's
// × or Esc clears. With nothing selected a tap selects just that line.
export function clickSelect(id: string, mods: { shift: boolean; meta: boolean }) {
  const { selection, anchorId } = get()
  if (mods.shift && anchorId) return selectRange(anchorId, id)
  if (mods.meta || selection.length > 0) {
    const has = selection.includes(id)
    const next = has ? selection.filter((x) => x !== id) : [...selection, id]
    return select(next, has ? (next.at(-1) ?? null) : id)
  }
  select([id], id)
}

export function selectRange(anchorId: string, focusId: string) {
  const vis = visibleIds()
  const a = vis.indexOf(anchorId)
  const b = vis.indexOf(focusId)
  if (a < 0 || b < 0) return select([focusId], focusId)
  const [lo, hi] = a < b ? [a, b] : [b, a]
  select(vis.slice(lo, hi + 1), anchorId, focusId)
}

// A finger drawn down (or up) the bullets in selection mode: the lines from the bullet it
// started on to the one under it now join `base`, what was selected when it started. Drawn
// back, they leave again.
export function paintSelect(base: readonly string[], fromId: string, toId: string) {
  const vis = visibleIds()
  const a = vis.indexOf(fromId)
  const b = vis.indexOf(toId)
  if (a < 0 || b < 0) return
  const [lo, hi] = a < b ? [a, b] : [b, a]
  select([...base, ...vis.slice(lo, hi + 1)], fromId, toId)
}

// Shift+Up or Shift+Down while editing, with the caret on the line's first or last visual
// line (Kevin, 2026-11-27): the edit ends and the line is selected with its previous or next
// sibling, as a range from the line, so more Shift+arrows carry on from there. With no
// sibling that way, just the line.
export function selectWithSibling(id: string, dir: -1 | 1) {
  const r = get().rows[id]
  if (!r) return
  const sibs = childrenOf(buildIndex(get().rows), r.parentId)
  const sib = sibs[sibs.findIndex((x) => x.id === id) + dir]
  if (!sib) return select([id], id)
  select([id, sib.id], id, sib.id)
}

export function selectAll() {
  const vis = visibleIds()
  select(vis, vis[0] ?? null, vis.at(-1) ?? null)
}

// Arrow keys in selection mode.
export function stepSelection(dir: -1 | 1, extend: boolean) {
  const { focusId, anchorId, selection } = get()
  const vis = visibleIds()
  const cur = focusId ?? selection.at(dir > 0 ? -1 : 0) ?? null
  const i = cur ? vis.indexOf(cur) : -1
  const next = vis[Math.min(vis.length - 1, Math.max(0, i + dir))]
  if (!next) return
  if (extend && anchorId) selectRange(anchorId, next)
  else select([next], next)
}

// The ids an action applies to: the selection, else the node being edited.
// With the cursor on (a device with a keyboard: Normal mode), the line under it when nothing
// is selected or typed in.
export function targets(): string[] {
  const { selection, editing, cursorId, rows } = get()
  // (Only lines that are on screen: a selection can outlast the view it was made in, and an
  // op handed a line it does not have wrote a row with no id, which blanked the app, 2026-12-31.)
  if (selection.length > 0) return selection.every((id) => id in rows) ? selection : selection.filter((id) => id in rows)
  if (editing) return editing.id in rows ? [editing.id] : []
  return cursorMode() && cursorId !== null && cursorId in rows ? [cursorId] : []
}

// ---- Normal mode: the cursor ----------------------------------------------------------------
// Wherever lines are shown the keyboard is in one of three modes (Kevin, 2026-12-24; PLAN.md
// under "Full keyboard navigation"). Normal, the default: the cursor is on a line and nothing
// is selected. Select: lines are selected and the cursor is still there, on any line; Space
// selects the line under it or lets go of it. Insert: a caret in a line, which the cursor is
// on. A command acts on the selected lines, or on the line under the cursor with none.
// A platform with a keyboard turns it on (`setCursorMode`: the web); the phone has no cursor.
let cursorOn = false
export function setCursorMode(on: boolean) {
  cursorOn = on
  if (on) settleCursor(get(), null)
}
// Not in Sort: there the arrows deal the card, and a card's sub items keep the two modes
// they had (a caret, or lines selected).
export const cursorMode = (): boolean => cursorOn && !inSortMode()

export function cursorTo(id: string | null) {
  set({ cursorId: id })
}

// Up and Down. A plain one moves the cursor and leaves the selection as it is, so lines that
// are apart can be picked with Space; with Shift the lines it passes are selected, from the
// line it started on. With the cursor nowhere (or folded away) it lands on the first or last line.
export function moveCursor(dir: -1 | 1, extend = false) {
  const { cursorId, anchorId, selection } = get()
  // With Shift only lines are passed: a heading is nothing to select.
  const vis = extend ? visibleIds() : cursorStops()
  if (vis.length === 0) return
  const i = cursorId ? vis.indexOf(cursorId) : -1
  const next = i < 0 ? vis[dir > 0 ? 0 : vis.length - 1]! : vis[Math.min(vis.length - 1, Math.max(0, i + dir))]!
  if (!extend) return set({ cursorId: next })
  const from = anchorId && selection.length > 0 ? anchorId : i < 0 ? next : vis[i]!
  selectRange(from, next)
}

// Home and End.
export function cursorToEdge(dir: -1 | 1) {
  const vis = cursorStops()
  if (vis.length > 0) set({ cursorId: vis[dir > 0 ? vis.length - 1 : 0]! })
}

// The cursor also stops on a section's heading (Today's sections, Remind's days, a pad's two
// bottom sections), so a folded section can be opened with no mouse. A heading's stop is
// `head:` and its key; it is in no table, so `targets()` and Space have nothing there.
const HEAD = 'head:'
export const headStop = (h: Pick<SectionHead, 'section' | 'group'>): string => HEAD + headKey(h)
export const isHeadStop = (id: string | null): boolean => id !== null && id.startsWith(HEAD)
// Every place the cursor can be, in the order the screen draws them: each line, and each
// heading before the line it is drawn over (the ones after the last line at the end).
export function cursorStops(s: PadState = get()): string[] {
  const vis = visibleIds(s)
  const heads = dayHeads(s)
  if (!heads || heads.size === 0) return vis
  const out: string[] = []
  for (const id of vis) {
    for (const h of heads.get(id) ?? []) out.push(headStop(h))
    out.push(id)
  }
  for (const h of heads.get(null) ?? []) out.push(headStop(h))
  return out
}
// The heading the cursor is on, if it is on one.
export function cursorHead(s: PadState = get()): SectionHead | null {
  if (!isHeadStop(s.cursorId)) return null
  for (const list of dayHeads(s)?.values() ?? []) for (const h of list) if (headStop(h) === s.cursorId) return h
  return null
}
function foldHead(h: SectionHead, on: boolean) {
  if (h.group !== undefined && groupPad(h.group) !== undefined) cmdFoldEverything(h.group, on)
  else if (h.group !== undefined) cmdFoldLater(h.group, on)
  else cmdFoldSection(h.section, on)
}

// Left and Right, as a tree has them. Left folds what the cursor is on (a heading's section,
// a line's sub items), and on a line with nothing to fold goes to the line it is under.
// Right opens it, and on an open line goes to its first sub item. Enter and Space on a
// heading turn it (`on` left out).
export function cursorFold(on?: boolean) {
  const h = cursorHead()
  if (h) foldHead(h, on ?? !h.folded)
}
export function cursorSide(dir: -1 | 1) {
  const s = get()
  const h = cursorHead(s)
  if (h) {
    if (dir < 0 && !h.folded) foldHead(h, true)
    else if (dir > 0 && h.folded) foldHead(h, false)
    else if (dir > 0) moveCursor(1)
    return
  }
  const id = s.cursorId
  const row = id !== null ? s.rows[id] : undefined
  if (!id || !row) return
  const kids = childrenOf(buildIndex(s.rows), id)
  if (dir < 0) {
    if (kids.length > 0 && !row.collapsed) return apply((rows, ctx) => setCollapsed(rows, ctx, id, true), { label: 'cursorFold' })
    if (row.parentId !== null && visibleIds(s).includes(row.parentId)) set({ cursorId: row.parentId })
    return
  }
  if (kids.length === 0) return
  if (row.collapsed) return apply((rows, ctx) => setCollapsed(rows, ctx, id, false), { label: 'cursorUnfold' })
  const first = kids[0]!.id
  if (visibleIds(s).includes(first)) set({ cursorId: first })
}

// Space: the line under the cursor joins the selection, or leaves it.
export function toggleCursor() {
  const { cursorId, selection, rows } = get()
  if (cursorId === null || !(cursorId in rows)) return
  const next = selection.includes(cursorId) ? selection.filter((id) => id !== cursorId) : [...selection, cursorId]
  if (next.length === 0) return clearSelection()
  select(next, cursorId, cursorId)
}

// "/" in Normal mode: find a line on this screen. The lines on screen whose words hold the
// query, any case, in the order they are drawn. Folded lines are not looked in: Search
// (every pad) unfolds what it goes to, and this never writes a row.
export function findOnScreen(query: string): string[] {
  const q = query.trim().toLowerCase()
  if (q === '') return []
  const { rows } = get()
  return visibleIds().filter((id) => rows[id]?.text.toLowerCase().includes(q))
}

// The match to go to: the first at or after the line `from` (where the cursor was when the
// find began), so typing more never jumps back over lines already passed; `step` goes on
// from the cursor, round the ends.
export function findStep(matches: readonly string[], from: string | null, step: -1 | 0 | 1): string | null {
  if (matches.length === 0) return null
  const vis = visibleIds()
  const order = new Map(vis.map((id, i) => [id, i]))
  if (step === 0) {
    const at = from !== null ? (order.get(from) ?? 0) : 0
    return matches.find((id) => (order.get(id) ?? 0) >= at) ?? matches[0]!
  }
  const cur = get().cursorId
  const i = cur !== null ? matches.indexOf(cur) : -1
  if (i >= 0) return matches[(i + step + matches.length) % matches.length]!
  const at = cur !== null ? (order.get(cur) ?? 0) : 0
  return step > 0 ? (matches.find((id) => (order.get(id) ?? 0) > at) ?? matches[0]!) : ([...matches].reverse().find((id) => (order.get(id) ?? 0) < at) ?? matches.at(-1)!)
}

// The cursor is always on a line that is on screen. A screen that is opened puts it on the
// line it was on when that screen was last up, else on its first; a line that goes from under
// it (archived, moved away, gone to Today) leaves it on the line that takes its place.
const viewKey = (s: PadState): string => [s.padId, s.dayId, s.partId, s.slotId, s.zoomId, s.archive, s.later && s.laterPart, s.focused?.join(',')].join('|')
const lastIn = new Map<string, string>()
function settleCursor(s: PadState, prev: PadState | null) {
  if (!cursorOn || s.load !== 'ready') return
  const key = viewKey(s)
  const moved = prev !== null && viewKey(prev) !== key
  if (!moved && s.cursorId !== null && s.cursorId in s.rows) {
    // Still there, but perhaps off the screen: under a line that was folded (the cursor goes
    // to that line), or in a section that was (to the same place in the list, below).
    if (prev === null || s.editing) return
    if (prev.rows !== s.rows) {
      let up = s.rows[s.cursorId]!.parentId
      let hidden: string | null = null
      for (let n = 0; up !== null && s.rows[up] && n < 100; n++) {
        if (s.rows[up]!.collapsed) hidden = up
        up = s.rows[up]!.parentId
      }
      if (hidden !== null) set({ cursorId: hidden })
      return
    }
    if (prev.folded === s.folded && prev.laterTurned === s.laterTurned) return
    if (visibleIds(s).includes(s.cursorId)) return
  }
  // On a heading: it stays while nothing that could take the heading away has changed.
  if (!moved && isHeadStop(s.cursorId)) {
    if (prev !== null && prev.rows === s.rows && prev.folded === s.folded && prev.laterTurned === s.laterTurned) return
    if (cursorStops(s).includes(s.cursorId!)) return
  }
  if (!moved && s.cursorId === null && prev !== null && prev.rows === s.rows && prev.load === s.load) return
  let next: string | null = null
  if (moved) {
    if (prev!.cursorId !== null) lastIn.set(viewKey(prev!), prev!.cursorId)
    const was = lastIn.get(key)
    const vis = visibleIds(s)
    next = was !== undefined && vis.includes(was) ? was : (s.editing?.id ?? s.selection.at(-1) ?? vis[0] ?? null)
  } else {
    const vis = visibleIds(s)
    let at = 0
    if (prev !== null && prev.cursorId !== null) {
      try { at = Math.max(0, visibleIds(prev).indexOf(prev.cursorId)) } catch { at = 0 }
    }
    next = vis[Math.min(at, vis.length - 1)] ?? null
  }
  if (next !== s.cursorId) set({ cursorId: next })
}
usePad.subscribe((s, prev) => settleCursor(s, prev))

export function neighbor(id: string, dir: -1 | 1): string | null {
  const vis = visibleIds()
  const i = vis.indexOf(id)
  return i < 0 ? null : (vis[i + dir] ?? null)
}

