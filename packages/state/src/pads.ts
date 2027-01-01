// Pad commands: switch, create, rename, delete, move lines across, and the fresh start.
// The data side is core's pads.ts; this file picks targets from the store and lands the
// selection afterwards.
import { create } from 'zustand'
import { buildIndex, byOutline, countLines, doingRoots, FIXED_PADS, fixedPadOf, isFixedName, isLegacyName, isLegacyPad, isBack, laterOrder, unscheduledCount, hoursPlanned, slotsPlanned, slotKey, dayKey, slotHolds, type FixedPad, descendantIds, padCounts, padLines, setListed, listSubPads, moveToPlace, unarchiveTo, raisePad, isSubItem, setHome, setNone, clearNone, homeNone, HOME_NONE, homePlace, placeOf, isPlace, MAIN_PLACE, type Place, createPad, setCountHidden, freshStart, padToLine, movePad, topmost, insertAt, isPadNode, listPads, remove, setText, hasLook, isSubPad, isScreen, lookKey, lookRow, lookOfRow, setLook, setHidden, setPadType, padTypeOf, padTypeGroups, type PadType, type PadId, type Rows, type Sides } from '@hissypad/core'
import { cleanIcon, dayKey as calendarDay, daySlots } from '@hissypad/core/hours'
import { apply, applyAll, archiveShown, everythingShown, focusShown, laterShown, dayNow, openLater, openPad, openToday, setOnEmptied, shownSlot, usePad } from './store'
import { edit, select, stopEditing, targets } from './selection'
import { log } from './log'
import { padOf } from './lists'

// The root level's name. It was Main until 2026-11-24; it is the Inbox tab now.
export const MAIN_PAD_NAME = 'Inbox'

export function padName(all: Rows, padId: PadId): string {
  if (padId === null) return MAIN_PAD_NAME
  const r = all[padId]
  // A sub-pad on screen as itself is named as the lists name it.
  if (r && !r.pad && isSubPad(all, r)) return subName(r.text)
  return r?.text || 'Untitled pad'
}

// A sub-pad that is on screen as itself (2026-12-31, the pads as one tree, step 3: any listed
// row opens as its own screen): its name, its look, and the way up, the nearest listed row
// over it or else its pad (the Inbox's id is null). null for a pad's own row and the Inbox.
export interface SubScreen { id: string; name: string; category: string | null; up: { id: PadId; name: string } }
export function subScreen(all: Rows, padId: PadId): SubScreen | null {
  const r = padId === null ? undefined : all[padId]
  if (!r || (r.pad && r.parentId === null) || !isSubPad(all, r)) return null
  let over: PadId = null
  for (let cur = r.parentId === null ? undefined : all[r.parentId], n = 0; cur && n < 256; cur = cur.parentId === null ? undefined : all[cur.parentId], n++) {
    if (isScreen(all, cur)) { over = cur.id; break }
  }
  return { id: r.id, name: subName(r.text), category: hasLook(r) ? r.id : null, up: { id: over, name: padName(all, over) } }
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
// `type`: a pad's type (core's padtype.ts: a Project, a List or a Habit), which the lists are
// grouped by; null for the Inbox and the views, which have none.
export interface PadItem { id: PadId; name: string; count: number; subs: SubPadItem[]; fixed: FixedTab | null; countShown: boolean; category: string | null; hidden: boolean; type: PadType | null }

// A sub-pad's name in a list is its first line up to an em dash: what follows the dash is
// a description, shown on the pad itself only. A line that starts with the dash keeps it all.
export function subName(text: string): string {
  const line = text.split('\n')[0]!.trim()
  return line.split('\u2014')[0]!.trim() || line || 'Untitled'
}

// The numbers beside the nav's Today and Hours (Kevin, 2026-12-10; on Hours' Today button
// before): how many of today's lines wait for an hour (the Today screen's tab says the
// same), and of the hours left today, from the one it is now, how many have a line, to do or done.
export function navCounts(all: Rows, now: Date = new Date()): { waiting: number; planned: number; left: number } {
  const { day, start } = dayNow()
  const hours = daySlots(day, start).map((s) => slotKey(s.day, s.hour))
  return { waiting: waitingCount(all, day, start), ...hoursPlanned(hours, slotsPlanned(all), slotKey(calendarDay(now), now.getHours())) }
}

// (What is made from the whole table without reading a line's words is kept for every table
// of the same outline, core's byOutline: a key typed in a line makes none of it again.
// 2026-12-14: the lists of pads and their counts were made four times over for each key.)
// Today's number: how many of the day's lines wait for an hour.
export function waitingCount(all: Rows, day: string, start: number): number {
  return byOutline(all, `waiting ${day} ${start}`, () => unscheduledCount(all, dayKey(day, start)))
}

// Focus's number: how many lines are being done (one under another counts with it).
export function doingCount(all: Rows): number {
  return doingRoots(all).length
}

// Later's Now: how many open lines have a reminder whose day has come.
export function laterNowCount(all: Rows, day: string = dayNow().day): number {
  return byOutline(all, `came ${day}`, () => laterOrder(all, day).filter((r) => isBack(r, day) && !r.done).length)
}

export function padList(all: Rows): PadItem[] {
  const { day, start } = dayNow()
  return byOutline(all, `pads ${day} ${start}`, () => makePadList(all))
}
function makePadList(all: Rows): PadItem[] {
  const { day, start } = dayNow()
  const counts = padCounts(all, day)
  const index = buildIndex(all)
  const subs = (id: PadId): SubPadItem[] => listSubPads(all, id).map((r) => ({ id: r.id, name: subName(r.text), count: padLines(index, r.id, true, day).length, category: hasLook(r) ? r.id : null }))
  const item = (id: PadId, name: string, fixed: FixedPad | null): PadItem => ({ id, name, count: counts.get(id) ?? 0, subs: subs(id), fixed, countShown: fixed !== null || id === null || all[id]?.countHidden !== true, category: id !== null && hasLook(all[id]) ? id : null, hidden: id !== null && all[id]?.hidden === true, type: id !== null && fixed === null ? padTypeOf(all[id]) : null })
  // Today is a view, not a pad: its id is null like the Inbox's, and `fixed` tells them
  // apart (open it with openToday). Its count is the day's own open lines, the ones with no
  // hour yet.
  // The Inbox's count leaves out what Today holds, as its view does, and its pinned lines.
  const key = dayKey(day, start)
  const inbox = () => ({ ...item(null, 'Inbox', 'Inbox'), count: padLines(index, null, true, day).filter((r) => !r.pinned && !slotHolds(r, key)).length })
  const fixed: PadItem[] = FIXED_PADS.map((name) => (name === 'Inbox' ? inbox() : { ...item(null, name, name), count: unscheduledCount(all, key), subs: [] }))
  // Later is a view too (core/later.ts; a tab of the Today screen, so `tabList` leaves it out): its count is its Now, the open
  // lines whose day has come.
  const now = laterNowCount(all, day)
  fixed.push({ id: null, name: 'Later', count: now, subs: [], fixed: 'Later', countShown: true, category: null, hidden: false, type: null })
  return [...fixed, ...listPads(all).map((r) => item(r.id, r.text || 'Untitled pad', null))]
}

// The tabs of the Pads side: the Inbox and the user's pads. Today is not one of them since
// 2026-12-04: it is behind Hours' Today button. Nor is Later since 2026-12-10: it is a tab
// of the Today screen (Kevin: time and pad are two things).
// A hidden pad (Kevin, 2026-12-09: Sleep) is left out, unless the hidden ones are being
// shown (`useHiddenPads`, the lists' "Hidden pads" entry) or it is the pad that is open:
// its lines are still in Today, Hours and Later, and Move to… still offers it.
export function tabList(all: Rows, hidden: boolean = useHiddenPads.getState().shown, open: PadId = usePad.getState().padId): PadItem[] {
  return padList(all).filter((p) => p.fixed !== 'Today' && p.fixed !== 'Later' && (!p.hidden || hidden || p.id === open))
}

// A list of pads as both apps draw it (Kevin, 2026-12-27: Pad Types): the ones with no type
// first (the Inbox), then a group for each type that has a pad in the list, in the types'
// order, each with its heading. `tabList` already has the pads in that order.
export interface PadSection { type: PadType; title: string; pads: PadItem[] }
export function padSections(pads: PadItem[]): { fixed: PadItem[]; sections: PadSection[] } {
  return { fixed: pads.filter((p) => p.type === null), sections: padTypeGroups(pads.filter((p) => p.type !== null), (p) => p.type!) }
}

// Whether a pad can go up or down a place in a list: among the pads of its type.
export function padMoves(pads: PadItem[], padId: string): { up: boolean; down: boolean } {
  const type = pads.find((p) => p.id === padId)?.type ?? null
  const group = pads.filter((p) => p.type === type && p.id !== null)
  const i = group.findIndex((p) => p.id === padId)
  return { up: i > 0, down: i >= 0 && i < group.length - 1 }
}

// Whether the lists of pads show the hidden ones too. Per session: a reload hides them again.
export const useHiddenPads = create<{ shown: boolean }>(() => ({ shown: false }))
export function setHiddenPadsShown(shown: boolean) {
  useHiddenPads.setState({ shown })
}
// How many pads are hidden: what the "Hidden pads" entry says. 0 means no entry.
export function hiddenPadCount(all: Rows): number {
  return byOutline(all, 'hidden', () => listPads(all).filter((r) => r.hidden === true).length)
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
  // (All Items stands where the pad does: no pad is the one on screen then.)
  return p.fixed === 'Today' ? s.dayId !== null : s.dayId === null && !later && !usePad.getState().everything && p.id === s.padId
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
// (`none`: Move to…'s "No pad", which is no place: the lines stay where they are and are of no pad.)
export interface PlaceItem extends Place { key: string; label: string; count: number; category: string | null; none?: boolean }
export const NO_PAD = 'No pad'
const NONE_ITEM: PlaceItem = { padId: null, subId: null, key: 'none', label: NO_PAD, count: 0, category: null, none: true }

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

// Open a sub-pad as a screen of its own: its lines are what is under it (2026-12-31; until
// then its pad was opened and scrolled to it). False for a row that is no sub-pad.
export function openSubPad(subId: string): boolean {
  const place = placeOf(usePad.getState().all, subId)
  if (!place || place.subId === null) return false
  return openPad(subId)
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
  if (usePad.getState().slotId !== null || usePad.getState().archive || usePad.getState().later || usePad.getState().everything || focusShown()) return null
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
export function cmdNewPad(name: string, type: PadType = 'project'): string {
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
    const res = createPad(all, ctx, name.trim() || 'Untitled pad', type)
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

// Make a pad a Project, a List or a Habit: it goes to the end of that group in the lists.
export function cmdSetPadType(padId: string, type: PadType) {
  if (isFixedPad(usePad.getState().all, padId)) return
  applyAll((all, ctx) => setPadType(all, ctx, padId, type), { label: 'cmdSetPadType' })
}

// Move a pad one place up or down among the pads of its type. Returns false at either end.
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

// `moveList` is the list both toolbars draw for Move to…: the places a line can go to (in
// an hour, a day, Later or the Archive every pad, since the lines come from any of them;
// else the pad shown is left out). Only places: Move to… is about where a line lives, and
// when it is for is the hour picker's and Later's (Kevin, 2026-12-10; from 2026-12-09 until
// then the list started with Today and had an "Also remind me" box).
// `homed`: a target is a sub item given another pad than its line's (core's home.ts), so the
// pad shown is a choice too: it is how the sub item is given back to its line's pad.
export function moveList(s: Pick<ReturnType<typeof usePad.getState>, 'all' | 'padId' | 'slotId' | 'zoomId' | 'dayId' | 'partId' | 'archive'> & { later?: boolean } = usePad.getState(), homed: boolean = targetsHomed()): PlaceItem[] {
  // (The focused lines too: they are of any pad, and the one that is open is not on screen.)
  const any = homed || shownSlot(s) !== null || s.archive || (s.later ?? usePad.getState().later) || usePad.getState().everything || (s.zoomId !== null && focusShown())
  const places = placeList(s.all).filter((p) => any || p.subId !== null || p.padId !== s.padId)
  // No pad is the list's first choice (Kevin, 2027-01-01), but in the Archive, where a move
  // is the way out.
  return s.archive ? places : [NONE_ITEM, ...places]
}

// Whether a target is a sub item with a pad of its own: what `moveList` asks.
export function targetsHomed(s: Pick<ReturnType<typeof usePad.getState>, 'all'> = usePad.getState()): boolean {
  return targets().some((id) => homePlace(s.all, s.all[id]) !== null || homeNone(s.all, s.all[id]))
}

// The pad a sub item was given, in words, where no icon says it: a pad with no look, or the
// Inbox. null for any other line. Each app's `Row` draws it as a chip after the words.
export function homeSaid(s: Pick<ReturnType<typeof usePad.getState>, 'all'>, id: string): string | null {
  const r = s.all[id]
  if (!r?.home) return null
  const place = homePlace(s.all, r)
  return place && lookKey(s.all, id) === null ? placeName(s.all, place) : null
}

// What Move to…'s button says (Kevin, 2026-12-27): where the lines are now. The category
// they are of (a pad's or a sub-pad's look, a sub item's own pad included), by its name with
// `category` for its icon; a pad with no look or the Inbox by its name, with no category (the
// button draws the Inbox's icon); and `mixed`, "(mixed)", when the lines are not all of one.
// Whether a line is of no pad: it says so, or a line over it does (and nothing between gives a pad).
function noPad(all: Rows, id: string): boolean {
  for (let cur = all[id], n = 0; cur && n < 64; cur = cur.parentId === null ? undefined : all[cur.parentId], n++) {
    if (homeNone(all, cur)) return true
    if (cur.home || cur.pad || isSubPad(all, cur)) return false
  }
  return false
}
export interface MoveFace { label: string; category: string | null; mixed: boolean }
export const MOVE_MIXED = '(mixed)'
export function moveFace(all: Rows, ids: readonly string[]): MoveFace {
  let face: (MoveFace & { key: string }) | null = null
  for (const id of ids) {
    const r = all[id]
    if (!r) continue
    const look = lookRow(all, id)
    const padId = look ? null : (homePlace(all, r) ?? { padId: padOf(all, id) }).padId
    const at = !look && noPad(all, id) ? { key: 'none', label: NO_PAD, category: null, mixed: false } : look ? { key: look.id, label: lookOfRow(look).label || 'Untitled pad', category: look.id, mixed: false } : { key: `pad:${padId ?? ''}`, label: padName(all, padId), category: null, mixed: false }
    if (face && face.key !== at.key) return { label: MOVE_MIXED, category: null, mixed: true }
    face = at
  }
  return face ? { label: face.label, category: face.category, mixed: false } : { label: MAIN_PAD_NAME, category: null, mixed: false }
}

// What the last cmdMoveTo did, for the words said after it: true when no line moved and sub
// items were given the place as their pad.
let stayed = false
// What a toolbar says after a move of `n` lines (cmdMoveTo's answer) to the place named.
export function moveSaid(n: number, label: string): string {
  const lines = `${n} ${n === 1 ? 'line' : 'lines'}`
  if (label === NO_PAD) return `${lines} now of no pad, where ${n === 1 ? 'it was' : 'they were'}.`
  return stayed ? `${lines} now of “${label}”, still under ${n === 1 ? 'its' : 'their'} line.` : `Moved ${lines} to “${label}”.`
}

// The same for any place: a pad, or a sub-pad (one of the pad shown included). Returns how
// many lines moved, subtrees included and blank ones not counted; 0 when nothing moved.
// A sub item (a line under an ordinary line) is not moved (Kevin, 2026-12-27; it went to the
// top of the place before, out from under its line): it stays where it is and is given the
// place as its own pad, with what is under it (core's setHome). To take a sub item out to a
// pad, it is brought to the top level first.
export function cmdMoveTo(place: Place & { none?: boolean }): number {
  if (place.none) return cmdNoPad()
  const { padId: current, all, rows } = usePad.getState()
  // In an open hour, a day or a category's view the lines come from any pad, the open one included.
  // In the Archive a move is the way out: the lines come back alive, at the top of the place.
  const archived = archiveShown()
  if (!isPlace(all, place)) return 0
  const index = buildIndex(rows)
  const picked = topmost(index, targets()).filter((id) => place.subId === null || (id !== place.subId && rows[id]?.parentId !== place.subId))
  const subs = archived ? [] : picked.filter((id) => isSubItem(all, all[id]))
  // (The pad shown is no place to move one of its own lines to.)
  const here = shownSlot() === null && !archived && !laterShown() && !everythingShown() && !focusShown() && ((place.subId === null && place.padId === current) || (current !== null && place.subId === current))
  const tops = here ? [] : picked.filter((id) => !subs.includes(id))
  // A line of no pad that is given its own pad back: it does not move, it only stops saying none.
  const back = here ? picked.filter((id) => !subs.includes(id) && all[id]?.home === HOME_NONE) : []
  const ids = [...tops, ...subs, ...back]
  if (ids.length === 0) return 0
  // In a pad as itself the move waits for the focus to leave: the lines stay under the hand,
  // drawn where they were with a chip that says where they went (the store's `holds`).
  const waits = shownSlot() === null && !archived && !laterShown() && !everythingShown() && usePad.getState().zoomId === null
  if (!waits) stopEditing()
  // Time and pad are two things (Kevin, 2026-12-10): a move to a place changes where the
  // lines live and nothing else, so from an hour or a day they keep their day and hour and
  // stay on screen there. (From 2026-12-09 until then such a move cleared the slot.)
  // An open hour or a day lists its archived lines, and one of those moves as it is, still
  // archived (2026-12-21: the op refused a line that is not alive, and the phone's app closed).
  const kept = shownSlot() !== null
  const before = usePad.getState().all
  const after = applyAll((table, ctx) => (archived ? unarchiveTo(table, ctx, ids, place) : setHome(clearNone(moveToPlace(table, ctx, tops, place, kept), ctx, [...tops, ...back]), ctx, subs, place, kept)), { label: 'cmdMoveTo', hold: waits && tops.length > 0 })
  // How many it was: the lines that moved, and the sub items whose pad changed.
  const done = ids.filter((id) => after[id] !== before[id])
  stayed = done.length > 0 && done.every((id) => subs.includes(id) || back.includes(id))
  const n = countOf(done.flatMap((id) => [id, ...descendantIds(index, id)]), rows)
  if (!waits) usePad.setState({ selection: [], anchorId: null, focusId: null })
  // The menu took the focus: the caret goes back in the line that was being typed in.
  const typing = usePad.getState().editing
  if (waits && typing) usePad.setState({ editing: { ...typing, caret: 'end', rev: typing.rev + 1 } })
  ensureLine()
  log('pad:move', { n, to: placeKey(place).slice(0, 8) })
  return n
}

// Move to…'s "No pad" (Kevin, 2027-01-01): the targets stay where they are and are of no pad,
// each with what is under it (core's setNone). Returns how many lines changed.
export function cmdNoPad(): number {
  const { rows } = usePad.getState()
  if (archiveShown()) return 0
  const ids = topmost(buildIndex(rows), targets())
  const before = usePad.getState().all
  const after = applyAll((table, ctx) => setNone(table, ctx, ids, shownSlot() !== null), { label: 'cmdNoPad' })
  const done = ids.filter((id) => after[id] !== before[id])
  stayed = done.length > 0
  return done.length
}

// Move to… for one line named by its id, whatever is selected: the round button over a card
// (the current item of an open hour). The same move as the toolbar's.
export function cmdMoveLineTo(id: string, place: Place & { none?: boolean }): number {
  if (!usePad.getState().rows[id]) return 0
  stopEditing()
  select([id], id)
  const n = cmdMoveTo(place)
  usePad.setState({ selection: [], anchorId: null, focusId: null })
  return n
}

// The one line a "Make pad" would convert: the selection (or the line being edited) when
// it comes down to a single line with its subtree; null otherwise.
export function padCandidate(): string | null {
  const tops = topmost(buildIndex(usePad.getState().rows), targets())
  return tops.length === 1 ? tops[0]! : null
}

// Make that line a pad where it is (Kevin, 2026-12-31: listing is a flag and moves nothing;
// until then the line was moved to the root and made a pad's row): it is listed under the pad
// it is in, the Inbox for a line there, as a sub-pad, and stays the line it was. Returns the
// row's id, its name and the name of the pad it is listed under, or null.
export function cmdLineToPad(): { padId: string; name: string; under: string } | null {
  const id = padCandidate()
  if (!id) return null
  let done = false
  applyAll((all, ctx) => {
    const rows = setListed(all, ctx, id, true)
    done = rows !== all
    return rows
  }, { label: 'cmdLineToPad' })
  if (!done) return null
  const all = usePad.getState().all
  log('pad:fromLine', { id: id.slice(0, 8) })
  return { padId: id, name: subName(all[id]!.text), under: padName(all, placeOf(all, id)?.padId ?? null) }
}

// A sub-pad made a pad of its own at the top level (Kevin, 2027-01-01): the line leaves the
// pad it is in, with what is under it, and is listed among the Projects. Returns its name.
export function cmdRaisePad(): string | null {
  const id = padCandidate()
  if (!id) return null
  let name: string | null = null
  applyAll((all, ctx) => {
    const res = raisePad(all, ctx, id)
    if (!res) return all
    name = res.name
    return res.rows
  }, { label: 'cmdRaisePad' })
  if (name !== null) {
    usePad.setState({ selection: [], anchorId: null, focusId: null })
    ensureLine()
    log('pad:raise', { id: id.slice(0, 8) })
  }
  return name
}

// The opposite, for a sub-pad: the line is taken off the lists of pads and stays where it
// is, with what is under it. A header from before, which was a sub-pad for being a header,
// is a plain header after. Returns its name, or null when the line is no sub-pad.
export function cmdUnlist(): string | null {
  const id = padCandidate()
  if (!id) return null
  let name: string | null = null
  applyAll((all, ctx) => {
    const rows = setListed(all, ctx, id, false)
    if (rows !== all) name = subName(all[id]!.text)
    return rows
  }, { label: 'cmdUnlist' })
  if (name !== null) log('pad:unlist', { id: id.slice(0, 8) })
  return name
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
