// Editor commands shared by the textarea key handler (Row) and the selection-mode key
// handler (Pad). Each one picks its targets from the store and decides where the caret or
// selection goes afterwards.
import {
  buildIndex, childrenOf, countLines, setCollapsed, dedent, indent, insertAfter, insertAt, insertAtTop, insertBefore, mergeIntoPrev, moveNodes, moveSibling, moveToBottom, moveToTop, invertOrder, remove, removeDone, ungroup, splitOpen, duplicate,
  homeNumbers, setKind, setText as setTextOp, splitNode, togglePinned, toggleDone, toggleCancelled, setDone, setState, toggleNumbered, type LineState, type NodeRow, toOutline, toOutlineHtml, type NodeKind, type Placement, type Rows, NOW, type When,
} from '@hissypad/core'
// The platform registers how text reaches the clipboard (web: navigator.clipboard with a
// dialog fallback; mobile: expo-clipboard). `html` is the same outline as nested lists,
// for apps that paste rich text; it is absent when the copy is a single line.
export type ClipboardWriter = (text: string, html?: string) => Promise<boolean>
let copyText: ClipboardWriter = async () => false
export function setClipboard(fn: ClipboardWriter) {
  copyText = fn
}
// And how it is read back, for the toolbar's Paste (web: navigator.clipboard.readText,
// which the browser may refuse; mobile: expo-clipboard). Null when it could not be read.
export type ClipboardReader = () => Promise<string | null>
let readText: ClipboardReader = async () => null
export function setClipboardReader(fn: ClipboardReader) {
  readText = fn
}
// Whether the clipboard holds text, for a platform that can tell without reading it (the
// phone: expo-clipboard's hasStringAsync, which raises no paste banner). Paste is off
// while it says no. The web registers none: a browser cannot ask without
// reading, and a read pops Safari's paste bubble, so there Paste stays on and says so when
// there was nothing.
export type ClipboardProbe = () => Promise<boolean>
let probe: ClipboardProbe | null = null
export const useClipboard = create<{ hasText: boolean }>(() => ({ hasText: true }))
export function setClipboardProbe(fn: ClipboardProbe | null) {
  probe = fn
  if (!fn) useClipboard.setState({ hasText: true })
  else void refreshClipboard()
}
// Asks again: each app calls it when the toolbar shows and when the app comes back.
export async function refreshClipboard() {
  const p = probe
  if (!p) return
  let has = true
  try { has = await p() } catch { /* could not tell: leave Paste on */ }
  if (probe === p) useClipboard.setState({ hasText: has })
}
import { create } from 'zustand'
import { SITE, spotUrl } from '@hissypad/core'
import { shiftDay } from '@hissypad/core/hours'
import { apply, applyAll, archiveShown, everythingOnScreen, everythingShown, focusShown, dayNow, laterShown, importOutline, keepInView, lastOwn, sectionTop, dayHeads, headKey, usePad, type SectionRef } from './store'
import { dropLastOp } from './history'
import { caretWithin, cursorMode, cursorTo, edit, neighbor, select, stopEditing, targets, visibleIds } from './selection'

export function cmdSplit(id: string, caret: number) {
  let newId = ''
  apply((rows, ctx) => {
    const res = splitNode(rows, ctx, id, caret)
    newId = res.newId
    return res.rows
  }, { label: 'cmdSplit' })
  edit(newId, 0)
}

// Enter at the very start of a non-empty line: a blank line appears above and takes the
// caret, so the next thing typed goes in front. Anywhere else, the line splits at the caret.
export function cmdEnter(id: string, caret: number) {
  const row = usePad.getState().rows[id]
  if (row && caret === 0 && row.text.length > 0) {
    let newId = ''
    apply((rows, ctx) => {
      const res = insertBefore(rows, ctx, id, '')
      newId = res.newId
      return res.rows
    }, { label: 'cmdEnter' })
    edit(newId, 0)
    return
  }
  cmdSplit(id, caret)
}

// Toolbar "+ above" / "+ below": a new blank line next to the current one (the first or
// last of a selection), ready to type into. "+ below" pressed with the caret in the middle of
// the line's words splits the line there, as Enter does (Kevin, 2027-01-01): the words after
// the caret are the new line's. A caret at the start or the end splits nothing.
export function cmdAddAbove() {
  const ids = targets()
  const id = ids[0]
  if (!id) return
  let newId = ''
  apply((rows, ctx) => {
    const res = insertBefore(rows, ctx, id, '')
    newId = res.newId
    return res.rows
  }, { label: 'cmdAddAbove' })
  edit(newId, 0)
}

export function cmdAddBelow() {
  const ids = targets()
  const id = ids.at(-1)
  if (!id) return
  const at = caretWithin(id)
  if (at !== null) return cmdSplit(id, at)
  let newId = ''
  apply((rows, ctx) => {
    const res = insertAfter(rows, ctx, id, '')
    newId = res.newId
    return res.rows
  }, { label: 'cmdAddBelow' })
  edit(newId, 0)
}

// Toolbar "+ child": a new blank line as the last sub item of the current one (the last of
// a selection), unfolding it first so the new line shows. With the caret in the middle of the
// line's words, the ones after it are the sub item's, as Alt+Enter has it.
export function cmdAddChild() {
  const id = targets().at(-1)
  if (id) cmdAddChildOf(id, caretWithin(id) ?? undefined)
}

// A new sub item under one line of the view, after its last one, ready to type into: the
// small button on a card's own line (an hour's current item). With a caret in the middle of
// the line's words (Alt+Enter while typing, Kevin, 2026-12-27) the line splits there: the
// words before the caret stay and the ones after it are the new sub item's, as Enter splits
// a line. A caret at the start or the end splits nothing, so the line is never left blank.
export function cmdAddChildOf(id: string, caret?: number) {
  const row = usePad.getState().rows[id]
  if (!row) return
  const at = caret !== undefined && caret > 0 && caret < row.text.length ? caret : null
  let newId = ''
  apply((rows, ctx) => {
    const kids = childrenOf(buildIndex(rows), id)
    const open = rows[id]!.collapsed ? setCollapsed(rows, ctx, id, false) : rows
    const base = at === null ? open : setTextOp(open, ctx, id, row.text.slice(0, at))
    const res = insertAt(base, ctx, { parentId: id, afterId: kids.at(-1)?.id ?? null }, at === null ? '' : row.text.slice(at))
    newId = res.newId
    return res.rows
  }, { label: 'cmdAddChild' })
  edit(newId, 0)
}

// Alt+Shift+Enter: a new line one level out, right after the line this one is under (a
// sibling of its parent), ready to type into. A line at the top level of the view has no
// level to go out to: the new line goes after it and what is under it.
export function cmdAddAfterParent() {
  const id = targets().at(-1)
  if (id) cmdAddAfterParentOf(id)
}

export function cmdAddAfterParentOf(id: string) {
  const row = usePad.getState().rows[id]
  if (!row) return
  let newId = ''
  apply((rows, ctx) => {
    const at = rows[id]!
    const up = at.parentId !== null ? rows[at.parentId] : undefined
    const res = insertAt(rows, ctx, up ? { parentId: up.parentId, afterId: up.id } : { parentId: at.parentId, afterId: id }, '')
    newId = res.newId
    return res.rows
  }, { label: 'cmdAddAfterParent' })
  edit(newId, 0)
}

// The floating +: a new blank line at the very top of the pad, ready to type into.
// Returns its id.
// In Later's Remind the top is the top of Now (Kevin, 2026-12-11: Later has the + too): the
// line is a reminder for today.
export function cmdAddAtTop(): string {
  // Future (Kevin, 2026-12-11: Later is Future and Remind): the top of the lines given to a
  // later day, and the line is given to tomorrow, the nearest of those days.
  if (laterShown() && usePad.getState().laterPart === 'future') {
    const give = new Map<string, When>()
    let made = ''
    apply((rows, ctx) => {
      const res = insertAt(rows, ctx, { parentId: null, afterId: null }, '')
      made = res.newId
      give.set(made, { slot: shiftDay(dayNow().day, 1) })
      return res.rows
    }, { label: 'cmdAddAtTop', give })
    edit(made, 0)
    openedBlank(made)
    return made
  }
  if (laterShown()) return cmdAddAt({ parentId: null, afterId: null }, { section: 'away', group: NOW })
  let newId = ''
  apply((rows, ctx) => {
    const res = insertAtTop(rows, ctx, '')
    newId = res.newId
    return res.rows
  }, { label: 'cmdAddAtTop' })
  edit(newId, 0)
  openedBlank(newId)
  return newId
}

// The floating + dragged onto the pad and dropped: a new blank line at that spot, ready to
// type into. Returns its id.
// In Today and in Later the line takes the when of the line before it (its hour, the night,
// its day, its reminder's day): that is what a line made in those views does (unscopeSlot,
// unscopeLater). `into`: it was dropped under a section's heading, at its top, and takes the
// section's when instead (`sectionTop`), whether the section is folded or not.
export function cmdAddAt(placement: Placement, into?: SectionRef): string {
  const top = into ? sectionTop(into) : null
  const at = top?.placement ?? placement
  const give = new Map<string, When>()
  let newId = ''
  apply((rows, ctx) => {
    const res = insertAt(rows, ctx, at, '')
    newId = res.newId
    if (top?.when) give.set(newId, top.when)
    return res.rows
  }, { label: 'cmdAddAt', give })
  edit(newId, 0)
  openedBlank(newId)
  return newId
}

export function cmdSetText(id: string, text: string) {
  apply((rows, ctx) => setTextOp(rows, ctx, id, text), { label: 'cmdSetText', coalesce: `text:${id}` })
}

// Backspace at the start of a node.
export function cmdBackspaceAtStart(id: string) {
  const prev = neighbor(id, -1)
  const row = usePad.getState().rows[id]
  if (!row) return
  // An empty leaf just goes; anything else folds into the line above under mergeIntoPrev's
  // rules (core/ops.ts), which an empty line with sub items follows too.
  if (row.text === '' && childrenOf(buildIndex(usePad.getState().rows), id).length === 0) {
    // The first line of a pad stays. Under a zoomed line (a card's sub items in Sort or the
    // new item's card) it goes too, so the last sub item leaves no blank line behind.
    if (!prev) {
      if (usePad.getState().zoomId === null) return
      apply((rows, ctx) => remove(rows, ctx, [id], true), { label: 'cmdBackspaceAtStart' })
      stopEditing()
      return
    }
    apply((rows, ctx) => remove(rows, ctx, [id], true), { label: 'cmdBackspaceAtStart' })
    edit(prev, 'end')
    return
  }
  const landing: { prevId: string; caret: number }[] = []
  apply((rows, ctx) => {
    const res = mergeIntoPrev(rows, ctx, id)
    if (!res) return rows
    landing.push({ prevId: res.prevId, caret: res.caret })
    return res.rows
  }, { label: 'cmdBackspaceAtStart:merge' })
  const l = landing[0]
  if (l) edit(l.prevId, l.caret)
}

export function cmdIndent() {
  const ids = targets()
  if (ids.length) apply((rows, ctx) => indent(rows, ctx, ids), { label: 'cmdIndent' })
}

// A dedented line goes under the lines that were beside it, which can be off screen: the
// pad follows it there (Kevin, 2026-12-09). The line followed is the one being edited or
// focused, else the first of the selection.
export function cmdDedent() {
  const ids = targets()
  if (ids.length === 0) return
  apply((rows, ctx) => dedent(rows, ctx, ids), { label: 'cmdDedent' })
  const { editing, focusId, rows } = usePad.getState()
  const id = editing?.id ?? (focusId !== null && ids.includes(focusId) ? focusId : ids[0]!)
  if (rows[id]) keepInView(id)
}

// Ungroup: the children of each target come out to its own level, right after it.
export function cmdUngroup() {
  const ids = targets()
  if (ids.length) apply((rows, ctx) => ungroup(rows, ctx, ids), { label: 'cmdUngroup' })
}

// Split off open: each target's open sub items move to a copy of it right below, the done
// ones stay. The copies are selected. Returns how many lines were split.
export function cmdSplitOpen(): number {
  const ids = targets()
  let made: string[] = []
  if (ids.length) apply((rows, ctx) => {
    const res = splitOpen(rows, ctx, ids)
    made = res.newIds
    return res.rows
  }, { label: 'cmdSplitOpen' })
  if (made.length) select(made, made[0]!)
  return made.length
}

// The toolbar's Duplicate: a copy of each target, with all it holds, right after it. The
// copies are left selected.
export function cmdDuplicate(ids: readonly string[] = targets()): number {
  let made: string[] = []
  if (ids.length) apply((rows, ctx) => {
    const res = duplicate(rows, ctx, ids)
    made = res.newIds
    return res.rows
  }, { label: 'cmdDuplicate' })
  if (made.length) {
    stopEditing()
    select(made, made[0]!, made.at(-1)!)
  }
  return made.length
}

// In All Items a line at the edge of its pad's lines moves on to the pad drawn beside it:
// up from the first, it is the last line of the pad over it; down from the last, the first
// of the pad under it. (In the view the two places are one, between the two pads' lines.)
function crossPad(ids: readonly string[], dir: 'up' | 'down'): boolean {
  const view = everythingOnScreen()
  if (!view) return false
  const moving = new Set(ids)
  const mine = view.tops.filter((id) => moving.has(id))
  if (mine.length !== ids.length) return false
  const at = view.tops.indexOf(dir === 'up' ? mine[0]! : mine.at(-1)!)
  const beside = view.tops[dir === 'up' ? at - 1 : at + 1]
  if (beside === undefined || mine.some((id) => view.groups.get(id) !== view.groups.get(mine[0]!)) || view.groups.get(beside) === view.groups.get(mine[0]!)) return false
  applyAll((all, ctx) => {
    const index = buildIndex(all)
    const parentId = index.parentOf.get(beside) ?? null
    const sibs = childrenOf(index, parentId)
    const afterId = dir === 'up' ? beside : (sibs[sibs.findIndex((s) => s.id === beside) - 1]?.id ?? null)
    return moveNodes(all, ctx, mine, { parentId, afterId })
  }, { label: 'cmdMove:pad' })
  return true
}
export function cmdMove(dir: 'up' | 'down') {
  const ids = targets()
  if (ids.length && crossPad(ids, dir)) return
  if (ids.length) apply((rows, ctx) => moveSibling(rows, ctx, ids, dir), { label: 'cmdMove' })
}

// Move to top: first among its siblings.
export function cmdMoveToTop() {
  const ids = targets()
  if (ids.length) apply((rows, ctx) => moveToTop(rows, ctx, ids), { label: 'cmdMoveToTop' })
}

// Move to bottom: last among its siblings.
export function cmdMoveToBottom() {
  const ids = targets()
  if (ids.length) apply((rows, ctx) => moveToBottom(rows, ctx, ids), { label: 'cmdMoveToBottom' })
}

// Invert order: the targets of a level trade places, first with last (core's invertOrder).
// Where the screen has headings (Today, Remind, All Items, a pad's bottom sections) the
// top-level lines trade only within their own section: turning lines round is no way to
// give one another day, reminder or pad. Returns whether anything moved.
export function cmdInvertOrder(ids: readonly string[] = targets()): boolean {
  if (ids.length < 2) return false
  const s = usePad.getState()
  const heads = dayHeads(s)
  const zones = new Map<string, string>()
  if (heads && heads.size > 0) {
    let zone = ''
    for (const r of childrenOf(buildIndex(s.rows), null)) {
      const over = heads.get(r.id)
      if (over?.length) zone = headKey(over.at(-1)!)
      zones.set(r.id, zone)
    }
  }
  const before = s.rows
  apply((rows, ctx) => invertOrder(rows, ctx, ids, (id) => zones.get(id) ?? ''), { label: 'cmdInvertOrder' })
  return usePad.getState().rows !== before
}

// Pin: the top-level lines among the targets go to the very top of the pad, above the
// divider; when they are all pinned already, they come off and sit right under it. Only in
// a pad as itself: a zoomed line's sub items and an hour's lines are not a pad's top level.
// `held`: the lines to act on when the targets may be gone by the time it runs (the phone's
// More sheet can end the edit before an option is tapped).
export function cmdTogglePin(held?: readonly string[]) {
  const { zoomId, slotId } = usePad.getState()
  const ids = held ?? targets()
  if (ids.length && zoomId === null && slotId === null && !usePad.getState().archive && !usePad.getState().later && !usePad.getState().everything) apply((rows, ctx) => togglePinned(rows, ctx, ids), { label: 'cmdTogglePin' })
}

export function cmdToggleDone() {
  const ids = targets()
  if (ids.length) apply((rows, ctx) => toggleDone(rows, ctx, ids), { label: 'cmdToggleDone' })
}

// A checkbox line's box (2026-12-23): one press ticks it, which is done, and the next unticks
// it. The line named, whatever is selected or edited.
export function cmdTick(id: string) {
  apply((rows, ctx) => {
    const r = rows[id]
    return r ? setDone(rows, ctx, [id], !r.done) : rows
  }, { label: 'cmdTick' })
}

// Cancelled: done as dropped, not finished; with every target cancelled already, they open
// again. `held` as for cmdTogglePin.
export function cmdToggleCancelled(held?: readonly string[]) {
  const ids = held ?? targets()
  if (ids.length) apply((rows, ctx) => toggleCancelled(rows, ctx, ids), { label: 'cmdToggleCancelled' })
}

// The floating switch: each side puts the lines in its state (open, doing, done). Doing
// gives a line no hour (Kevin, 2026-12-10; it added the hour it is now from 2026-11-27
// until then): the hour picker's Right Now is how a line gets this hour.
export function cmdSetState(state: LineState) {
  const ids = targets()
  if (ids.length) apply((rows, ctx) => setState(rows, ctx, ids, state), { label: 'cmdSetState' })
}

// Fold or unfold. With every target that has lines under it already folded, they all
// open; otherwise they all fold. So the toolbar's button can say which one it will do.
export function cmdToggleCollapsed() {
  const ids = targets()
  if (ids.length === 0) return
  apply((rows, ctx) => {
    const index = buildIndex(rows)
    const parents = ids.filter((id) => childrenOf(index, id).length > 0)
    const fold = !parents.every((id) => rows[id]!.collapsed)
    let out = rows
    for (const id of parents) out = setCollapsed(out, ctx, id, fold)
    return out
  }, { label: 'cmdToggleCollapsed' })
}

// Archive the selection and land on the row that takes its place: the first line after
// the selection that is still there (its own children go with it, so they do not count),
// else the nearest one before it. With `trashed` the lines are deleted instead (the
// toolbar's Delete, under More): out of the Archive and of Search, kept under Deleted. In
// the Archive's own view a removal is always a delete (core's unscopeArchive).
// `held`: the lines to take when the selection may be gone by now (the phone's More menu).
export function cmdDeleteSelection(trashed = false, held?: readonly string[]) {
  const selection = held && held.length ? held.filter((id) => id in usePad.getState().rows) : targets()
  if (selection.length === 0) return
  // In Normal mode (the web: nothing selected, the cursor on the line) the cursor lands on
  // the line that takes its place, and nothing is selected.
  const byCursor = cursorMode() && !(held && held.length) && usePad.getState().selection.length === 0 && usePad.getState().editing === null
  const vis = visibleIds()
  const from = vis.indexOf(selection.at(-1)!)
  const to = vis.indexOf(selection[0]!)
  apply((rows, ctx) => {
    const out = remove(rows, ctx, selection, trashed)
    // Never leave the pad with nothing to type into.
    // (An open hour is left empty: a line made for it would land in Today.)
    // (Nor are the focused lines given one: with the last of them gone the focus is over.)
    const anyLive = usePad.getState().slotId !== null || archiveShown() || laterShown() || everythingShown() || focusShown() || Object.values(out).some((r) => r.deletedAt === null)
    return anyLive ? out : insertAt(out, ctx, { parentId: null, afterId: null }, '').rows
  }, { label: trashed ? 'cmdTrashSelection' : 'cmdDeleteSelection' })
  const left = new Set(visibleIds())
  const landing = vis.slice(from + 1).find((id) => left.has(id)) ?? vis.slice(0, Math.max(0, to)).reverse().find((id) => left.has(id)) ?? visibleIds()[0]
  if (landing && byCursor) cursorTo(landing)
  else if (landing) select([landing], landing)
}

export function cmdTrashSelection(held?: readonly string[]) {
  cmdDeleteSelection(true, held)
}

// Copy as outline: "- " bullets and two-space indents in the plain-text half (so a text
// box shows dashes), nested <ul>/<ol> in the HTML half (so a rich-text box shows real
// bullets). A lone line copies as bare text, like copying from a text field.
// Something to put in front of a copied line's text. Nothing sets it since 2026-12-09: a
// line with a category of its own copied with the category's emoji until then.
let copyPrefix: (row: NodeRow) => string = () => ''
export function setCopyPrefix(fn: (row: NodeRow) => string) {
  copyPrefix = fn
}

// `numbers` is each line's number where it lives, for a view that lifts lines out of their
// lists (an hour): the third of a list copies as "3.", not "1.".
export function copyPayload(rows: Rows, ids: readonly string[], numbers?: ReadonlyMap<string, number>): { text: string; html?: string } {
  const text = toOutline(rows, ids, { done: '', prefix: copyPrefix, numbers })
  if (!text.includes('\n')) return { text: toOutline(rows, ids, { bullet: '', done: '', prefix: copyPrefix, numbers }) }
  return { text, html: toOutlineHtml(rows, ids, copyPrefix, numbers) }
}

export function cmdCopySelection(ids: readonly string[] = targets()): string {
  const { rows, all, slotId } = usePad.getState()
  const { text, html } = copyPayload(rows, ids, slotId !== null ? homeNumbers(all) : undefined)
  void copyText(text, html)
  if (text.trim() !== '') useClipboard.setState({ hasText: true })
  return text
}

// A link to the line (core/spot.ts), on the clipboard: it opens the line wherever it lives by
// then, its pad, Today or the Archive, on any device signed in to the account. One line: the
// first of the targets. Returns false with nothing to link to.
export function cmdCopyLink(): boolean {
  const id = targets()[0]
  if (!id) return false
  void copyText(spotUrl(SITE, { to: 'line', id }))
  return true
}

export function cmdCutSelection(ids?: readonly string[]) {
  cmdCopySelection(ids)
  cmdDeleteSelection(false, ids)
}

// Paste into a textarea: single-line text goes through the browser; multi-line becomes
// nodes after the current one (replacing it when it was empty).
export function cmdPasteInto(id: string, text: string): boolean {
  if (!text.includes('\n')) return false
  const empty = usePad.getState().rows[id]?.text === ''
  const ids = importOutline(text, { afterId: id })
  if (ids.length === 0) return false
  if (empty) apply((rows, ctx) => remove(rows, ctx, [id], true), { label: 'cmdPasteInto' })
  edit(ids.at(-1)!, 'end')
  return true
}

// A native text input reporting its whole value after a change (the mobile app has no
// paste event): several newlines at once is a paste, one newline is Enter, otherwise the
// text is typed. Returns what the input should show for `id` now. The head (text before
// the first newline) is written before the rest becomes lines, because cmdPasteInto drops
// the row when the store still says it is empty.
export function cmdTextChanged(id: string, text: string): string {
  const late = lateText(id, text)
  if (late !== null) return late
  const first = text.indexOf('\n')
  if (first < 0) {
    entered.delete(id)
    cmdSetText(id, text)
    // The stored text, which an emoji turned into a category may have shortened.
    return usePad.getState().all[id]?.text ?? text
  }
  const head = text.slice(0, first)
  if (text.indexOf('\n', first + 1) >= 0) {
    cmdSetText(id, head)
    if (cmdPasteInto(id, text.slice(first + 1))) return head
  }
  const flat = head + text.slice(first + 1)
  cmdSetText(id, flat)
  const before = first === 0 && flat.length > 0
  cmdEnter(id, first)
  const to = usePad.getState().editing?.id
  if (to && to !== id) {
    entered.delete(id)
    entered.set(id, { at: first, to, rest: flat.slice(first), before })
    if (entered.size > ENTERED_MAX) entered.delete(entered.keys().next().value!)
  }
  return flat
}

// The lines Enter was last pressed in, by id: where the newline was, the line the caret went
// to, and what was after the newline. A phone's input can outlive its Enter: until the new
// line's input is up, the keys typed go to the old one, which still holds the newline, and
// each of them arrived here as one more Enter (2026-12-15, the Oppo: "Mercury" typed right
// after Enter left "M", "Me", "Mer"... as lines of their own).
type Entered = { at: number; to: string; rest: string; before: boolean }
const entered = new Map<string, Entered>()
const ENTERED_MAX = 16

// Text from an input whose Enter was already taken: what was typed after its newline is
// the new line's. Answers with the old line's text as stored, or null when the text is not that.
function lateText(id: string, text: string): string | null {
  const was = entered.get(id)
  const st = usePad.getState()
  if (!was || st.editing?.id === id) return null
  const row = st.rows[id]
  const next = st.rows[was.to]
  if (!row || !next || next.deletedAt !== null || text[was.at] !== '\n') return null
  const tail = text.slice(was.at + 1)
  const kept = tail.endsWith(was.rest)
  // Enter at the start of a line left its words where they were and put a blank line above.
  if (was.before ? !kept || row.text !== was.rest : text.slice(0, was.at) !== row.text) return null
  const typed = was.before ? tail.slice(0, tail.length - was.rest.length) : tail
  if (typed === next.text) return row.text
  cmdTextChanged(was.to, typed)
  const now = usePad.getState()
  // The caret goes after what was typed, in front of what Enter carried down.
  if (now.editing?.id === was.to && !typed.includes('\n')) edit(was.to, was.before || !kept ? 'end' : typed.length - was.rest.length)
  return row.text
}

export function cmdPasteAfterSelection(text: string) {
  const { selection } = usePad.getState()
  const last = selection.at(-1)
  const ids = last ? importOutline(text, { afterId: last }) : importOutline(text, 'bottom')
  if (ids.length) select(ids, ids[0]!, ids.at(-1)!)
}

// The toolbar's Paste (below; 'above' is left for callers): the clipboard's text becomes lines before the
// first target or after the last one, at its level, and they are left selected. Resolves
// to how many lines came in, or null when the clipboard could not be read or was empty.
export async function cmdPaste(where: 'above' | 'below', ids: readonly string[] = targets()): Promise<number | null> {
  const first = ids[0]
  const last = ids.at(-1)
  if (!first || !last) return null
  const text = await readText()
  if (!text || text.trim() === '') return null
  const rows = usePad.getState().rows
  if (!rows[first] || rows[first]!.deletedAt !== null || !rows[last] || rows[last]!.deletedAt !== null) return null
  let made: string[]
  if (where === 'below') made = importOutline(text, { afterId: last })
  else {
    const index = buildIndex(rows)
    const parentId = index.parentOf.get(first) ?? null
    const sibs = childrenOf(index, parentId)
    const prev = sibs[sibs.findIndex((r) => r.id === first) - 1]
    made = importOutline(text, { parentId, afterId: prev?.id ?? null })
  }
  if (made.length === 0) return null
  stopEditing()
  select(made, made[0]!, made.at(-1)!)
  return made.length
}

export function cmdToggleNumbered() {
  const ids = targets()
  if (ids.length) apply((rows, ctx) => toggleNumbered(rows, ctx, ids), { label: 'cmdToggleNumbered' })
}

// The toolbar's type switcher: every target becomes plain, numbered or a header.
export function cmdSetKind(kind: NodeKind) {
  const ids = targets()
  if (ids.length) apply((rows, ctx) => setKind(rows, ctx, ids, kind), { label: `cmdSetKind:${kind}` })
}

// Delete every crossed-out line. Returns how many lines went (subtrees included), so the
// caller can say so and point at undo.
export function cmdDeleteDone(): number {
  stopEditing()
  const before = countLines(Object.values(usePad.getState().rows).filter((r) => r.deletedAt === null))
  if (archiveShown()) return 0
  apply((rows, ctx) => {
    const out = removeDone(rows, ctx)
    // (An open hour is left empty: a line made for it would land in Today.)
    const anyLive = usePad.getState().slotId !== null || laterShown() || everythingShown() || Object.values(out).some((r) => r.deletedAt === null)
    return anyLive ? out : insertAt(out, ctx, { parentId: null, afterId: null }, '').rows
  }, { label: 'cmdDeleteDone' })
  const after = countLines(Object.values(usePad.getState().rows).filter((r) => r.deletedAt === null))
  usePad.setState({ selection: [], anchorId: null, focusId: null })
  return Math.max(0, before - after)
}

// Click below the last row: reuse an empty last line or add one.
export function cmdAppendAtEnd() {
  // The end of the pad's own lines: in Later, above the lines that are out on a boomerang;
  // in Today, above the Scheduled section.
  const rows = usePad.getState().rows
  if (archiveShown()) return
  const last = lastOwn(rows)
  if (last && last.text === '' && (last.collapsed || childrenOf(buildIndex(rows), last.id).length === 0)) return edit(last.id, 'end')
  let newId = ''
  apply((rows, ctx) => {
    const res = insertAt(rows, ctx, { parentId: null, afterId: last?.id ?? null }, '')
    newId = res.newId
    return res.rows
  }, { label: 'cmdAppendAtEnd' })
  edit(newId, 0)
  openedBlank(newId)
}

export function cmdEditNeighbor(id: string, dir: -1 | 1) {
  const n = neighbor(id, dir)
  if (n) edit(n, dir < 0 ? 'end' : 0)
}

// ---- a new line left empty ---------------------------------------------------------
//
// A line opened by a tap on empty space (the end of the pad, the space under a header) or
// by the floating + is cancelled when the user leaves it without typing: the line goes,
// and so does its undo step. Anything done in between (a letter typed, Enter, an indent)
// is an op of its own and makes the line stay, blank or not.

let blank: { id: string; depth: number } | null = null

function openedBlank(id: string) {
  blank = { id, depth: usePad.getState().past.length }
}

usePad.subscribe((s) => {
  const b = blank
  if (!b || s.editing?.id === b.id) return
  blank = null
  const row = s.all[b.id]
  if (s.past.length === b.depth && row && row.deletedAt === null && row.text === '') dropLastOp()
})
