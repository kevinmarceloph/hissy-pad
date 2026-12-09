// Pad commands: switch, create, rename, delete, move lines across, and the fresh start.
// The data side is core's pads.ts; this file picks targets from the store and lands the
// selection afterwards.
import { create } from 'zustand'
import { buildIndex, countLines, FIXED_PADS, fixedPadOf, isFixedName, isLegacyName, isLegacyPad, isBack, laterOrder, boomerang, unscheduledCount, dayKey, slotHolds, type FixedPad, descendantIds, padCounts, padLines, listSubPads, moveToPlace, unarchiveTo, setSlot, onRepeatDay, placeOf, isPlace, MAIN_PLACE, type Place, createPad, setCountHidden, freshStart, lineToPad, padToLine, movePad, topmost, insertAt, isPadNode, listPads, remove, setCategory, setText, hasLook, lookKey, setLook, setHidden, type PadId, type Rows, type Sides } from '@hissypad/core'
import { cleanIcon } from '@hissypad/core/hours'
import { apply, applyAll, archiveShown, laterShown, getLocalStore, dayNow, openLater, openPad, openToday, revealRow, setOnEmptied, shownSlot, usePad } from './store'
import { edit, stopEditing, targets } from './selection'
import { log } from './log'
import { padOf } from './lists'

// The root level's name. It was Main until 2026-11-24; it is the Inbox tab now.
export const MAIN_PAD_NAME = 'Inbox'

export function padName(all: Rows, padId: PadId): string {
  if (padId === null) return MAIN_PAD_NAME
  return all[padId]?.text || 'Untitled pad'
}

// The pads in switcher order: the fixed three (Today, Inbox, Later; Inbox is the root level),
// then the others by root rank. Today or Later is left out only before the store has settled
// (see settleFixedPads). `count` is the pad's open top-level lines, blank ones left out; the
// switcher shows it when it is not 0. `subs` are the pad's sub-pads (its top-level headers),
// top first, each with its own count. `fixed` names a fixed pad: it cannot be renamed, moved,
// folded in or deleted. `countShown` is false when the pad's sheet turned its count off
// (`countHidden` on its row); a fixed pad has no sheet and always shows it.
// `category`: the sub-pad's (its header line's) or the pad's own, for the lists to show (Kevin, 2026-11-27).
export interface SubPadItem { id: string; name: string; count: number; category: string | null }
// `fixed`: Today and Later are views, not pads: their id is null like the Inbox's.
export type FixedTab = FixedPad | 'Later'
// `hidden`: the pad is left out of the lists of pads (its sheet's box; `tabList`).
export interface PadItem { id: PadId; name: string; count: number; subs: SubPadItem[]; fixed: FixedTab | null; countShown: boolean; category: string | null; hidden: boolean }

// A sub-pad's name in a list is its first line up to an em dash: what follows the dash is
// a description, shown on the pad itself only. A line that starts with the dash keeps it all.
export function subName(text: string): string {
  const line = text.split('\n')[0]!.trim()
  return line.split('\u2014')[0]!.trim() || line || 'Untitled'
}

export function padList(all: Rows): PadItem[] {
  const { day, start } = dayNow()
  const counts = padCounts(all, day)
  const index = buildIndex(all)
  const subs = (id: PadId): SubPadItem[] => listSubPads(index, id).map((r) => ({ id: r.id, name: subName(r.text), count: padLines(index, r.id, true, day).length, category: hasLook(r) ? r.id : r.category }))
  const item = (id: PadId, name: string, fixed: FixedPad | null): PadItem => ({ id, name, count: counts.get(id) ?? 0, subs: subs(id), fixed, countShown: fixed !== null || id === null || all[id]?.countHidden !== true, category: id === null ? null : hasLook(all[id]) ? id : (all[id]?.category ?? null), hidden: id !== null && all[id]?.hidden === true })
  // Today is a view, not a pad: its id is null like the Inbox's, and `fixed` tells them
  // apart (open it with openToday). Its count is the day's own open lines, the ones with no
  // hour yet.
  // The Inbox's count leaves out what Today holds, as its view does, and its pinned lines.
  const key = dayKey(day, start)
  const inbox = () => ({ ...item(null, 'Inbox', 'Inbox'), count: padLines(index, null, true, day).filter((r) => !r.pinned && !slotHolds(r, key)).length })
  const fixed: PadItem[] = FIXED_PADS.map((name) => (name === 'Inbox' ? inbox() : { ...item(null, name, name), count: unscheduledCount(all, key), subs: [] }))
  // Later is a view too (core/later.ts), after the Inbox: its count is its Now, the open
  // lines whose day has come.
  const now = laterOrder(all, day).filter((r) => isBack(r, day) && !r.done).length
  fixed.push({ id: null, name: 'Later', count: now, subs: [], fixed: 'Later', countShown: true, category: null, hidden: false })
  return [...fixed, ...listPads(all).map((r) => item(r.id, r.text || 'Untitled pad', null))]
}

// The tabs of the Pads side: the Inbox and the user's pads. Today is not one of them since
// 2026-12-04: it is behind Hours' Today button.
// A hidden pad (Kevin, 2026-12-09: Sleep) is left out, unless the hidden ones are being
// shown (`useHiddenPads`, the lists' "Hidden pads" entry) or it is the pad that is open:
// its lines are still in Today, Hours and Later, and Move to… still offers it.
export function tabList(all: Rows, hidden: boolean = useHiddenPads.getState().shown, open: PadId = usePad.getState().padId): PadItem[] {
  return padList(all).filter((p) => p.fixed !== 'Today' && (!p.hidden || hidden || p.id === open))
}

// Whether the lists of pads show the hidden ones too. Per session: a reload hides them again.
export const useHiddenPads = create<{ shown: boolean }>(() => ({ shown: false }))
export function setHiddenPadsShown(shown: boolean) {
  useHiddenPads.setState({ shown })
}
// How many pads are hidden: what the "Hidden pads" entry says. 0 means no entry.
export function hiddenPadCount(all: Rows): number {
  return listPads(all).filter((r) => r.hidden === true).length
}
// The places of the jump list: every pad and sub-pad but the hidden ones, unless those are
// shown or one is open. Move to… draws `placeList` itself, hidden pads included.
export function jumpList(all: Rows, hidden: boolean = useHiddenPads.getState().shown, open: PadId = usePad.getState().padId): PlaceItem[] {
  return placeList(all).filter((p) => p.padId === null || all[p.padId]?.hidden !== true || hidden || p.padId === open)
}

// A tab of the list above: its key, whether it is the one on screen, and opening it. Today
// is no pad (its id is null like the Inbox's), so the apps go through these three.
export function padKey(p: Pick<PadItem, 'id' | 'fixed'>): string {
  return p.fixed === 'Today' ? 'today' : p.fixed === 'Later' ? 'later' : (p.id ?? 'main')
}
export function isPadItemOpen(p: Pick<PadItem, 'id' | 'fixed'>, s: Pick<ReturnType<typeof usePad.getState>, 'padId' | 'dayId'> & { later?: boolean } = usePad.getState()): boolean {
  const later = s.later ?? usePad.getState().later
  if (p.fixed === 'Later') return later && s.dayId === null
  return p.fixed === 'Today' ? s.dayId !== null : s.dayId === null && !later && p.id === s.padId
}
export function openPadItem(p: Pick<PadItem, 'id' | 'fixed'>) {
  if (p.fixed === 'Today') openToday()
  else if (p.fixed === 'Later') openLater()
  else openPad(p.id)
}

export function isFixedPad(all: Rows, padId: PadId): boolean {
  // The rows of the old Today and Later are kept on purpose: not renamed, moved or removed.
  return fixedPadOf(all, padId) !== null || (padId !== null && isLegacyPad(all[padId]))
}

// Every place a line can be sent to, for any list of pads: each pad, then its sub-pads as
// "Pad → Sub-pad". `key` is one string for the place (a select's value, a stored choice):
// 'main', a pad's id, or a sub-pad's row id.
export const PLACE_ARROW = '→'
export interface PlaceItem extends Place { key: string; label: string; count: number; category: string | null }

export function placeKey(place: Place): string {
  return place.subId ?? place.padId ?? 'main'
}

export function placeFromKey(all: Rows, key: string): Place | null {
  return key === 'main' ? MAIN_PLACE : placeOf(all, key)
}

export function placeName(all: Rows, place: Place): string {
  const pad = padName(all, place.padId)
  return place.subId === null ? pad : `${pad} ${PLACE_ARROW} ${subName(all[place.subId]?.text ?? '')}`
}

export function placeList(all: Rows): PlaceItem[] {
  return padList(all).filter((p) => p.fixed !== 'Today' && p.fixed !== 'Later').flatMap((p) => [
    { padId: p.id, subId: null, key: placeKey({ padId: p.id, subId: null }), label: p.name, count: p.count, category: p.category },
    ...p.subs.map((s) => ({ padId: p.id, subId: s.id, key: s.id, label: `${p.name} ${PLACE_ARROW} ${s.name}`, count: s.count, category: s.category })),
  ])
}

// Jump to a sub-pad: open its pad if another one is shown, then scroll to its header.
export function openSubPad(subId: string): boolean {
  const place = placeOf(usePad.getState().all, subId)
  if (!place || place.subId === null) return false
  if (usePad.getState().padId !== place.padId) openPad(place.padId)
  revealRow(subId)
  return true
}

// How many top-level lines a pad holds, crossed-out ones included and blank ones not: what
// "Archive pad" says goes with it.
export function padTopLines(all: Rows, padId: PadId): number {
  return padLines(buildIndex(all), padId).length
}

// The lines the app counts among `ids`: blank ones are left out.
export function countOf(ids: Iterable<string>, rows: Rows = usePad.getState().rows): number {
  let n = 0
  for (const id of ids) n += countLines([rows[id]])
  return n
}

// A pad shown with nothing in it gets one blank line to type into (the same rule as
// deleting the last line). Returns that line's id, or null when the pad has lines.
setOnEmptied(() => void ensureLine())
export function ensureLine(): string | null {
  // An open hour may be empty: a line made for it would land in Today, in the hour.
  // (Nor is the Archive given one: nothing is made there from nothing.)
  if (usePad.getState().slotId !== null || usePad.getState().archive || usePad.getState().later) return null
  if (Object.keys(usePad.getState().rows).length > 0) return null
  let id = ''
  apply((rows, ctx) => {
    const res = insertAt(rows, ctx, { parentId: null, afterId: null }, '')
    id = res.newId
    return res.rows
  }, { label: 'ensureLine' })
  return id
}

// A new pad, opened at once with its first blank line ready to type into. Returns its id. A
// fixed pad's name opens that pad instead ('' for the Inbox, which is the root level).
export function cmdNewPad(name: string): string {
  const hit = isFixedName(name) ? (FIXED_PADS.find((n) => n.toLowerCase() === name.trim().toLowerCase()) ?? null) : null
  // Later was a pad once and its name is still taken: what it held is in the Inbox now.
  if (hit === 'Today' || name.trim().toLowerCase() === 'today') {
    openToday()
    return ''
  }
  // Later is a view (2026-12-09): its name opens it.
  if (name.trim().toLowerCase() === 'later') {
    openLater()
    return ''
  }
  if (hit === 'Inbox' || isLegacyName(name)) {
    openPad(null)
    return ''
  }
  let id = ''
  applyAll((all, ctx) => {
    const res = createPad(all, ctx, name.trim() || 'Untitled pad')
    id = res.padId
    return res.rows
  }, { label: 'cmdNewPad' })
  openPad(id)
  const line = ensureLine()
  if (line) edit(line, 0)
  return id
}

export function cmdRenamePad(padId: string, name: string) {
  const text = name.trim()
  if (!text || isFixedName(text) || isFixedPad(usePad.getState().all, padId)) return
  applyAll((all, ctx) => (isPadNode(all[padId]) ? setText(all, ctx, padId, text) : all), { label: 'cmdRenamePad' })
}

// Show or leave out a pad's count on its tab, for every device (a column on the pad row).
// The fixed pads always show theirs.
export function cmdSetPadCount(padId: string, shown: boolean) {
  if (isFixedPad(usePad.getState().all, padId)) return
  applyAll((all, ctx) => setCountHidden(all, ctx, padId, !shown), { label: 'cmdSetPadCount' })
}

// The category of the pad a line is in, or null. A line carrying that same category does not
// show its icon there: in a category's own pad, the bullet's color says it (Kevin, 2026-11-27).
export function usePadCategoryOf(id: string): string | null {
  return usePad((s) => {
    const pad = padOf(s.all, id)
    return pad ? lookKey(s.all, pad) : null
  })
}

// A pad's or a sub-pad's own icon and color (the pad is the category, Kevin, 2026-12-09):
// what its lines are drawn with wherever pads mix. '' or null takes one away.
export function cmdSetLook(id: string, look: { icon?: string | null; color?: string | null }) {
  applyAll((all, ctx) => setLook(all, ctx, id, look.icon == null ? look : { ...look, icon: cleanIcon(look.icon) }), { label: 'cmdSetLook' })
}

// Leave a pad out of the list of pads, or list it again.
export function cmdSetPadHidden(padId: string, hidden: boolean) {
  if (isFixedPad(usePad.getState().all, padId)) return
  applyAll((all, ctx) => setHidden(all, ctx, padId, hidden), { label: 'cmdSetPadHidden' })
}

// A pad's category (one of Hours' ids, or null for none): every line moved into the pad
// afterwards takes it (inheritPadCategory in core, run on each edit).
export function cmdSetPadCategory(padId: string, category: string | null) {
  if (!isPadNode(usePad.getState().all[padId])) return
  applyAll((all, ctx) => setCategory(all, ctx, [padId], category), { label: 'cmdSetPadCategory' })
}

// Move a pad one place left or right in the switcher. Returns false at either end.
export function cmdMovePad(padId: string, dir: -1 | 1): boolean {
  const before = usePad.getState().all
  if (isFixedPad(before, padId)) return false
  return applyAll((all, ctx) => (isPadNode(all[padId]) ? movePad(all, ctx, padId, dir) : all), { label: 'cmdMovePad' }) !== before
}

// Archive a pad with everything in it (undo or the Archive panel brings it all back). Returns how many lines
// went with it (blank ones not counted). The fixed pads cannot be archived.
export function cmdDeletePad(padId: string): number {
  const { all, padId: current } = usePad.getState()
  if (!isPadNode(all[padId]) || isFixedPad(all, padId)) return 0
  const n = countOf(descendantIds(buildIndex(all), padId), all)
  if (current === padId) openPad(null)
  applyAll((rows, ctx) => remove(rows, ctx, [padId]), { label: 'cmdDeletePad' })
  return n
}

// Move the selection (or the line being edited) to the top of another pad. Returns how
// many lines moved, subtrees included; 0 when the target is the pad shown.
export function cmdMoveToPad(padId: PadId): number {
  return cmdMoveTo({ padId, subId: null })
}

// Today in a "Move to…" list: not a place (a line stays in its pad), so it has a key of its
// own and cmdMoveTo hands it to cmdMoveToToday. `moveList` is the list both toolbars draw:
// Today first, unless the day is what is on screen, then the places a line can go to (in an
// hour, a day or the Archive every pad, since the lines come from any of them; else the
// pad shown is left out).
export const TODAY_PLACE_KEY = 'today'
export function isTodayPlace(place: Place): boolean {
  return (place as Partial<PlaceItem>).key === TODAY_PLACE_KEY
}
export function moveList(s: Pick<ReturnType<typeof usePad.getState>, 'all' | 'padId' | 'slotId' | 'zoomId' | 'dayId' | 'partId' | 'archive'> & { later?: boolean } = usePad.getState()): PlaceItem[] {
  const any = shownSlot(s) !== null || s.archive || (s.later ?? usePad.getState().later)
  const places = placeList(s.all).filter((p) => any || p.subId !== null || p.padId !== s.padId)
  if (s.zoomId !== null || (s.slotId === null && s.dayId !== null)) return places
  return [{ padId: null, subId: null, key: TODAY_PLACE_KEY, label: 'Today', count: 0, category: null }, ...places]
}

// "Move to… Today": the lines are given today with no hour, where they are in their pads
// (out of the Archive, alive again at the top of the pad they were in). In an open hour
// that takes them out of it. A recurring item's template is left as it is. Returns how
// many lines were given the day, blank ones not counted.
export function cmdMoveToToday(): number {
  const { all, rows } = usePad.getState()
  const { day } = dayNow()
  const ids = topmost(buildIndex(rows), targets()).filter((id) => all[id] && !all[id]!.repeat && all[id]!.slot !== day)
  if (ids.length === 0) return 0
  const leaving = archiveShown()
  const reach = shownSlot() !== null
  applyAll((table, ctx) => setSlot(leaving ? unarchiveTo(table, ctx, ids) : table, ctx, ids, day, reach), { label: 'cmdMoveToToday' })
  log('pad:moveToday', { n: ids.length })
  return countOf(ids, usePad.getState().all)
}

// "Also remind me" on Move to… (Kevin, 2026-12-09): the lines moved are given a reminder
// for now too, so they are in Later's Now as well as in their new pad. Unticked to start
// with; the last answer is kept per device.
const REMIND_KEY = 'move.remind'
export const useMoveRemind = create<{ on: boolean }>(() => ({ on: false }))
export function setMoveRemind(on: boolean) {
  if (on === useMoveRemind.getState().on) return
  useMoveRemind.setState({ on })
  void getLocalStore().setMeta(REMIND_KEY, on ? '1' : '0').catch(() => {})
}
export async function loadMoveRemind(): Promise<void> {
  const on = (await getLocalStore().getMeta(REMIND_KEY).catch(() => null)) === '1'
  useMoveRemind.setState({ on })
}

// The same for any place: a pad, or a sub-pad (one of the pad shown included). Returns how
// many lines moved, subtrees included and blank ones not counted; 0 when nothing moved.
// `remind`: the lines are given a reminder for now as well ("Also remind me"); left out, the
// device's last answer is not read: the toolbars pass it.
export function cmdMoveTo(place: Place, remind = false): number {
  if (isTodayPlace(place)) return cmdMoveToToday()
  const { padId: current, all, rows } = usePad.getState()
  // In an open hour, a day or a category's view the lines come from any pad, the open one included.
  // In the Archive a move is the way out: the lines come back alive, at the top of the place.
  const archived = archiveShown()
  if (!isPlace(all, place) || (shownSlot() === null && !archived && !laterShown() && place.subId === null && place.padId === current)) return 0
  const index = buildIndex(rows)
  const ids = topmost(index, targets()).filter((id) => place.subId === null || (id !== place.subId && rows[id]?.parentId !== place.subId))
  if (ids.length === 0) return 0
  // In a pad as itself the move waits for the focus to leave: the lines stay under the hand,
  // drawn where they were with a chip that says where they went (the store's `holds`).
  const waits = shownSlot() === null && !archived && !laterShown() && usePad.getState().zoomId === null
  if (!waits) stopEditing()
  const n = countOf(ids.flatMap((id) => [id, ...descendantIds(index, id)]), rows)
  // Out of an hour or a day, the lines stop being scheduled: they and what is under them
  // lose their day and hour, so they are in the place and nowhere else (Kevin, 2026-12-09).
  // A recurring item's lines are left to settleRepeats.
  const unslot = shownSlot() === null ? [] : ids.flatMap((id) => [id, ...descendantIds(index, id)]).filter((id) => rows[id]?.slot && !onRepeatDay(rows[id]!.slot))
  applyAll((table, ctx) => {
    const moved = archived ? unarchiveTo(table, ctx, ids, place) : moveToPlace(table, ctx, ids, place)
    const out = unslot.length ? setSlot(moved, ctx, unslot, null, true) : moved
    return remind ? boomerang(out, ctx, ids, dayNow().day, dayNow().day) : out
  }, { label: 'cmdMoveTo', hold: waits })
  if (!waits) usePad.setState({ selection: [], anchorId: null, focusId: null })
  // The menu took the focus: the caret goes back in the line that was being typed in.
  const typing = usePad.getState().editing
  if (waits && typing) usePad.setState({ editing: { ...typing, caret: 'end', rev: typing.rev + 1 } })
  ensureLine()
  log('pad:move', { n, to: placeKey(place).slice(0, 8) })
  return n
}

// The one line a "Make pad" would convert: the selection (or the line being edited) when
// it comes down to a single line with its subtree; null otherwise.
export function padCandidate(): string | null {
  const tops = topmost(buildIndex(usePad.getState().rows), targets())
  return tops.length === 1 ? tops[0]! : null
}

// Turn that line into a pad: its text names the pad and its sub items become the pad's
// lines. The pad shown stays open. Returns the new pad's id and name, or null.
export function cmdLineToPad(): { padId: string; name: string } | null {
  const id = padCandidate()
  if (!id) return null
  stopEditing()
  let name = ''
  applyAll((all, ctx) => {
    const res = lineToPad(all, ctx, id)
    if (!res) return all
    name = res.name
    return res.rows
  }, { label: 'cmdLineToPad' })
  if (!name) return null
  usePad.setState({ selection: [], anchorId: null, focusId: null })
  ensureLine()
  log('pad:fromLine', { id: id.slice(0, 8), name })
  return { padId: id, name }
}

// The opposite of Make pad: fold a pad into another place (a pad or a sub-pad) as a line at
// its top, the pad's lines under it. If the folded pad was the one shown, the pad it went into
// opens. Returns the folded pad's name, or null when refused. One undo step.
export function cmdPadToLine(padId: string, into: Place): string | null {
  const { all, padId: current } = usePad.getState()
  if (!isPadNode(all[padId]) || isFixedPad(all, padId) || into.padId === padId || !isPlace(all, into)) return null
  const name = padName(all, padId)
  stopEditing()
  if (current === padId) openPad(into.padId)
  applyAll((rows, ctx) => padToLine(rows, ctx, padId, into) ?? rows, { label: 'cmdPadToLine' })
  log('pad:toLine', { id: padId.slice(0, 8), into: placeKey(into).slice(0, 8) })
  return name
}

// "Before 2 Nov 2026", or "Work, before 2 Nov 2026" for a pad of its own.
export function archiveNameFor(all: Rows, padId: PadId, date = new Date()): string {
  const day = date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })
  return padId === null ? `Before ${day}` : `${padName(all, padId)}, before ${day}`
}

// Commit a fresh start on the pad shown: the right side stays, the left side becomes a
// new pad named `archiveName`. One undo step.
export function cmdFreshStart(sides: Sides, archiveName: string): { archiveId: string; moved: number } {
  const { padId } = usePad.getState()
  stopEditing()
  let out = { archiveId: '', moved: 0 }
  applyAll((all, ctx) => {
    const res = freshStart(all, ctx, padId, sides, archiveName.trim() || archiveNameFor(all, padId))
    out = { archiveId: res.archiveId, moved: res.moved }
    return res.rows
  }, { label: 'cmdFreshStart' })
  usePad.setState({ selection: [], anchorId: null, focusId: null })
  ensureLine()
  log('pad:freshStart', out)
  return out
}
