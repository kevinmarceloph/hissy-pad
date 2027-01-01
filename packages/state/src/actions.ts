// The line toolbar as data. Web (SelectionBar) and the phone (Toolbar) both draw their
// buttons from LINE_ACTIONS, so a new action is one entry here plus its command, and it
// shows up on both. Two widgets are not plain buttons and stay with each app: the line
// type switcher (drawn after the 'mark' group) and the "Move to…" pad menu (a round button
// with the 'move' icon, floating beside Hour… and Category…). Actions marked `more` sit in
// a dropdown (⋯) on both, and a group named in ACTION_MENUS (Duplicate, Copy, Cut, Paste) is
// one dropdown on the bar: both draw `barItems(can)`. An action with an `icon` is drawn as that icon, by each app's own
// icon set. Actions marked `floats` (Done, Hour…, Category…, Boomerang…) are not on the bar: both apps
// draw them as round buttons floating above it, Done as the open / doing / done switch.
// Hour… and Later… have a second half while a target has what they give (`clear`): the button
// is then two in one, its icon, which opens the picker as ever, and a × that takes the
// schedule or the reminder off (Kevin, 2026-12-11).
import { buildIndex, childrenOf, FOREVER, isBoomeranged, isSubPad, isTemplate, topmost, type NodeKind, type Rows } from '@hissypad/core'
import {
  cmdAddAbove, cmdAddBelow, cmdAddChild, cmdCopySelection, cmdCopyLink, cmdCutSelection, cmdDuplicate, cmdDedent, cmdDeleteSelection, cmdTrashSelection, cmdIndent, cmdMove, cmdMoveToBottom, cmdMoveToTop, cmdInvertOrder, cmdPaste, cmdTogglePin, cmdToggleCollapsed, cmdSplitOpen, cmdToggleDone, cmdToggleCancelled, cmdUngroup, useClipboard,
} from './commands'
import { cmdLineToPad, cmdRaisePad, cmdUnlist } from './pads'
import { cmdOutOfHour, cmdPickSlot, cmdSetSlot } from './hours/slots'
import { clearSelection, stopEditing, targets } from './selection'
import { archiveShown, everythingShown, focusShown, usePad } from './store'
import { cmdToggleFocus } from './focus'
import { cmdClearLater, cmdPickBoomerang } from './boomerang'
import { cmdShareImage } from './shareImage'
import { cmdPullBegin } from './pull'

// What the current targets allow, so an impossible action reads as disabled instead of
// silently doing nothing.
export interface LineAbilities {
  indent: boolean   // some target has an unselected sibling right above it to nest under
  dedent: boolean   // some target is not at the top level
  up: boolean
  down: boolean
  children: boolean // some target has lines under it (fold, ungroup)
  folded: boolean   // every target with lines under it is folded (so Fold reads Unfold)
  single: boolean   // the targets come down to one line with its subtree (make pad)
  mixed: boolean    // some target has both done and open sub items (split off open)
  hour: boolean     // the lines are an open hour's (the store shows that hour, not a pad)
  pads: boolean     // the rows are a pad as itself: not an open hour, not a zoomed line's sub items
  pin: boolean      // some target is one of the pad's top-level lines (it can be pinned)
  pinned: boolean   // every such target is pinned already (so Pin reads Unpin)
  child: boolean    // the last target can take a sub item 
  paste: boolean    // the clipboard may hold text (off only where the platform can tell it does not)
  cancelled: boolean // every target that can be done is cancelled (so Mark as Cancelled reads Reopen)
  archive: boolean  // the rows are the Archive's: a line there is edited where it is, and cannot be moved among the others
  slotted: boolean  // some target is scheduled: it has a day, an hour or a night (a recurring item's template has none of its own)
  reminded: boolean // some target has a reminder, so it is in Later (a template is out for good, which is no reminder)
  focused: boolean  // the rows are the focused lines' (so Focus reads Leave focus)
  invert: boolean   // two targets or more share a level and a side of the pins: there is an order to invert
  listed: boolean   // the one target is a sub-pad: a line that is listed with the pads (so Make pad reads Not a pad)
}

// `hour`: the rows are an open hour's lines. The hour keeps its own order (core's
// unscopeSlot, `slotRank`), so one of its lines moves past any other, whatever pad it is in.
// Pinned lines move only among the pins, and the others only under them (core's pins.ts).
export function lineAbilities(
  rows: Rows, ids: readonly string[], hour: boolean = usePad.getState().slotId !== null, zoomed: boolean = usePad.getState().zoomId !== null,
  paste: boolean = useClipboard.getState().hasText, archive: boolean = archiveShown(), focused: boolean = focusShown() && !usePad.getState().doing,
): LineAbilities {
  const index = buildIndex(rows)
  // A target can be gone from the rows for a moment: an hour's last line, just archived, is
  // still the selection while the hour's view no longer holds it.
  const tops = topmost(index, ids).filter((id) => rows[id] !== undefined)
  const set = new Set(tops)
  const pads = !hour && !zoomed && !archive && !everythingShown()
  const can: LineAbilities = { listed: false, indent: false, dedent: false, up: false, down: false, children: false, folded: false, single: tops.length === 1, mixed: false, hour, pads, pin: false, pinned: false, child: false, paste, cancelled: false, archive, slotted: false, reminded: false, focused, invert: false }
  let open = false
  let unpinned = false
  const levels = new Set<string>()
  for (const id of tops) {
    const parent = index.parentOf.get(id) ?? null
    const level = `${parent ?? ''}|${rows[id]!.pinned ? 1 : 0}`
    if (levels.has(level)) can.invert = true
    levels.add(level)
    const sibs = childrenOf(index, parent)
    const i = sibs.findIndex((s) => s.id === id)
    const pinned = rows[id]!.pinned
    const before = sibs.slice(0, i).filter((s) => !set.has(s.id))
    if (before.length) { can.indent = true; if (before.some((s) => s.pinned === pinned)) can.up = true }
    if (sibs.slice(i + 1).some((s) => !set.has(s.id) && s.pinned === pinned)) can.down = true
    if (pads && parent === null && !rows[id]!.pad) { can.pin = true; if (!pinned) unpinned = true }
    if (parent !== null) can.dedent = true
    const kids = childrenOf(index, id)
    if (kids.length > 0) {
      can.children = true
      if (kids.some((k) => k.done) && kids.some((k) => !k.done)) can.mixed = true
      if (!rows[id]?.collapsed) open = true
    }
  }
  const last = tops.at(-1)
  can.child = last !== undefined
  can.folded = can.children && !open
  can.pinned = can.pin && !unpinned
  const doable = ids.filter((id) => rows[id] && !rows[id]!.pad)
  can.cancelled = doable.length > 0 && doable.every((id) => rows[id]!.cancelled)
  // From the whole table: a view lifts its lines to the top level.
  const all = usePad.getState().all
  can.listed = tops.length === 1 && isSubPad(all, all[tops[0]!])
  can.slotted = ids.some((id) => !!rows[id]?.slot && !isTemplate(rows[id]))
  can.reminded = ids.some((id) => isBoomeranged(rows[id]) && rows[id]!.due !== FOREVER)
  // The Archive keeps the order things were archived in: nothing moves there.
  if (archive) Object.assign(can, { indent: false, dedent: false, up: false, down: false, mixed: false, invert: false })
  return can
}

export type LineActionGroup = 'mark' | 'add' | 'move' | 'tree' | 'clip' | 'pad' | 'remove'

// The icons the toolbars draw. 'move' is also the Sort mode's icon in the top bar, and the
// "Move to…" menu's button.
export type LineIcon = 'addAbove' | 'addBelow' | 'addChild' | 'pull' | 'dedent' | 'indent' | 'down' | 'up' | 'top' | 'bottom' | 'fold' | 'unfold' | 'duplicate' | 'copy' | 'cut' | 'paste' | 'share' | 'move' | 'archive' | 'hour' | 'boomerang' | 'focus' | 'unfocus' | 'more'

export interface LineAction {
  id: string
  group: LineActionGroup
  label: string    // what the button shows when it has no icon, and its line in a menu
  name: string     // its accessible name (the same as the label when that already says it)
  hint: string     // tooltip on the web
  icon?: LineIcon
  keys?: string    // the keyboard shortcut, as written on a Mac
  // The key that runs it with no caret in a line (the web's Normal and Select modes): one
  // letter, a capital for the letter with Shift. `lineKeyAction` finds it.
  key?: string
  danger?: boolean
  // Less used: these sit in the toolbar's dropdown (⋯) instead of on the bar.
  more?: boolean
  // Drawn floating above the bar instead of on it (see the header).
  floats?: boolean
  enabled?: (can: LineAbilities) => boolean
  // Where the action is offered at all: absent means everywhere. "Out of this hour" is only
  // in an open hour, "Make pad" everywhere but there.
  offered?: (can: LineAbilities) => boolean
  // What the button reads instead when the targets call for the opposite (Fold: Unfold).
  flip?: { when: (can: LineAbilities) => boolean; label: string; name: string; hint: string; icon?: LineIcon }
  // The button's second half, drawn beside its icon while `when` holds: it takes off what the
  // action gives (the schedule, the reminder). Only the floating buttons have one.
  clear?: { when: (can: LineAbilities) => boolean; name: string; hint: string; run: () => string | void }
  // Returns a line to show the user (a toast on the web), or nothing. A promise when the
  // action has to wait on the platform (Paste reads the clipboard).
  run: () => string | void | Promise<string | void>
  // The same for lines named by the caller, where the targets may be gone by the time a
  // choice is made: the phone's menus are the system's alerts, which can end an edit.
  runOn?: (ids: readonly string[]) => string | void | Promise<string | void>
}

// The action as it should read for these targets: itself, or its flipped face.
export function actionFace(a: LineAction, can: LineAbilities): Pick<LineAction, 'label' | 'name' | 'hint' | 'icon'> {
  const f = a.flip && a.flip.when(can) ? a.flip : a
  const icon = f.icon ?? a.icon
  return { label: f.label, name: f.name, hint: f.hint, ...(icon ? { icon } : {}) }
}

async function paste(where: 'above' | 'below', ids?: readonly string[]): Promise<string | void> {
  const n = await cmdPaste(where, ids)
  if (n === null) return 'Nothing to paste: the clipboard is empty, or could not be read.'
}

// A line that lost its schedule or its reminder may have left the view with it (an open
// hour, Today, Later): what is gone from the rows is let go of.
function letGoOfGone() {
  const { rows, selection, editing } = usePad.getState()
  if (selection.some((id) => !(id in rows))) clearSelection()
  if (editing && !(editing.id in rows)) stopEditing()
}

// The Hour… button's second half: the targets are not scheduled any more.
export function cmdClearSchedule(ids: readonly string[] = targets()): string | void {
  const { all } = usePad.getState()
  const had = ids.filter((id) => !!all[id]?.slot && !isTemplate(all[id]))
  if (had.length === 0) return
  cmdSetSlot(null, had)
  letGoOfGone()
  return `Took ${lineCount(had.length)} off the schedule.`
}

// The Later… button's second half: the targets have no reminder any more.
export function cmdClearReminder(ids: readonly string[] = targets()): string | void {
  const n = cmdClearLater(ids)
  if (n === 0) return
  letGoOfGone()
  return `Took the reminder off ${lineCount(n)}.`
}

export const LINE_ACTIONS: readonly LineAction[] = [
  { id: 'done', key: 'd', group: 'mark', label: 'Done', name: 'Done', hint: 'Cross out', keys: '⌘Enter', floats: true, run: cmdToggleDone },
  {
    // The fourth state, a way of being done: dropped, not finished. Drawn with ⊘ in place of
    // the cross; the floating switch lights its Done side for it (2026-12-01).
    id: 'cancel', key: 'c', group: 'mark', label: 'Mark as Cancelled', name: 'Mark as Cancelled', hint: 'Done as cancelled: dropped, not finished', more: true,
    run: () => cmdToggleCancelled(),
    flip: { when: (c) => c.cancelled, label: 'Reopen', name: 'Reopen', hint: 'Not cancelled: open again' },
  },
  // The arrows in the order Kevin set on 2026-11-27: left, right, bottom, down, up, top.
  { id: 'dedent', group: 'move', label: '←', name: 'Outdent', hint: 'Outdent', icon: 'dedent', keys: 'Shift+Tab', enabled: (c) => c.dedent, run: cmdDedent },
  { id: 'indent', group: 'move', label: '→', name: 'Indent', hint: 'Indent', icon: 'indent', keys: 'Tab', enabled: (c) => c.indent, run: cmdIndent },
  { id: 'bottom', group: 'move', label: 'Bottom', name: 'Move to bottom', hint: 'Move to the bottom of its level', icon: 'bottom', enabled: (c) => c.down, run: cmdMoveToBottom },
  { id: 'down', group: 'move', label: '↓', name: 'Move down', hint: 'Move down', icon: 'down', keys: 'Alt+↓', enabled: (c) => c.down, run: () => cmdMove('down') },
  { id: 'up', group: 'move', label: '↑', name: 'Move up', hint: 'Move up', icon: 'up', keys: 'Alt+↑', enabled: (c) => c.up, run: () => cmdMove('up') },
  { id: 'top', group: 'move', label: 'Top', name: 'Move to top', hint: 'Move to the top of its level', icon: 'top', enabled: (c) => c.up, run: cmdMoveToTop },
  {
    // Kept at the top of the pad, above a divider; Move to top then stops under the pins.
    id: 'pin', group: 'move', label: 'Pin to top', name: 'Pin to top', hint: 'Pin to the top of the pad, above a divider', more: true,
    offered: (c) => c.pads, enabled: (c) => c.pin, run: () => cmdTogglePin(),
    flip: { when: (c) => c.pinned, label: 'Unpin', name: 'Unpin', hint: 'Unpin: it goes back to the top of the lines under the divider' },
  },
  {
    // The selected lines of a level trade places, first with last; the rest stay (2026-12-24).
    id: 'invert', group: 'move', label: 'Invert order', name: 'Invert order', hint: 'Invert order: the selected lines trade places, the first with the last', more: true,
    enabled: (c) => c.invert,
    run: () => (cmdInvertOrder() ? undefined : 'Nothing to invert: it needs two lines of the same level and section.'),
  },
  // A new line beside it: the first two buttons of the second row at phone width.
  { id: 'addAbove', key: 'O', group: 'add', label: '+ above', name: 'Add a line above', hint: 'New line above', icon: 'addAbove', run: cmdAddAbove },
  { id: 'addBelow', key: 'o', group: 'add', label: '+ below', name: 'Add a line below', hint: 'New line below', icon: 'addBelow', run: cmdAddBelow },
  { id: 'addChild', group: 'add', label: '+ child', name: 'Add a sub item', hint: 'New sub item, under its last one', icon: 'addChild', enabled: (c) => c.child, run: cmdAddChild },
  // A line that exists, found with Search and moved under this one, after its last sub item
  // (pull.ts; Kevin, 2027-01-01). For one line, and not in the Archive, where nothing moves.
  {
    id: 'pull', key: 'p', group: 'add', label: 'Pull in…', name: 'Pull a line in as a sub item', hint: 'Pull in: find a line in any pad and move it under this one, as its last sub item', icon: 'pull',
    offered: (c) => !c.archive, enabled: (c) => c.single, run: () => void cmdPullBegin(), runOn: (ids) => void cmdPullBegin(ids),
  },
  {
    id: 'fold', group: 'tree', label: 'Fold', name: 'Fold', hint: 'Fold: hide its sub items', icon: 'fold', keys: '⌘.', enabled: (c) => c.children, run: cmdToggleCollapsed,
    flip: { when: (c) => c.folded, label: 'Unfold', name: 'Unfold', hint: 'Unfold: show its sub items', icon: 'unfold' },
  },
  {
    // The lines alone on the screen, each with what is under it; the same button leaves (focus.ts).
    id: 'focus', key: 'f', group: 'tree', label: 'Focus', name: 'Focus', hint: 'Focus: these lines and what is under them, alone on the screen', icon: 'focus',
    offered: (c) => !c.archive, run: () => cmdToggleFocus(), runOn: (ids) => cmdToggleFocus(ids),
    flip: { when: (c) => c.focused, label: 'Leave focus', name: 'Leave focus', hint: 'Leave focus: back to where the lines are', icon: 'unfocus' },
  },
  { id: 'ungroup', group: 'tree', label: 'Ungroup', name: 'Ungroup', hint: 'Ungroup: its sub items come out to its own level', more: true, enabled: (c) => c.children && !c.archive, run: cmdUngroup },
  {
    id: 'splitOpen', group: 'tree', label: 'Split off open', name: 'Split off open', hint: 'Split off open: a copy of the line right below takes its open sub items, the done ones stay', more: true,
    enabled: (c) => c.mixed,
    run: () => {
      const n = cmdSplitOpen()
      return n ? undefined : 'Nothing to split: it needs both done and open sub items.'
    },
  },
  { id: 'duplicate', group: 'clip', label: 'Duplicate', name: 'Duplicate', hint: 'Duplicate: a copy of each line, with its sub items, right below it', icon: 'duplicate', run: () => void cmdDuplicate(), runOn: (ids) => void cmdDuplicate(ids) },
  { id: 'copy', group: 'clip', label: 'Copy', name: 'Copy', hint: 'Copy as outline', icon: 'copy', keys: '⌘C', run: () => void cmdCopySelection(), runOn: (ids) => void cmdCopySelection(ids) },
  { id: 'cut', group: 'clip', label: 'Cut', name: 'Cut', hint: 'Cut: copy as outline, then delete', icon: 'cut', keys: '⌘X', run: () => cmdCutSelection(), runOn: (ids) => cmdCutSelection(ids) },
  { id: 'copyLink', group: 'clip', label: 'Copy link', name: 'Copy link', keys: '⌘⇧C', hint: 'Copy a link to this line: it opens the line wherever it is by then', more: true, enabled: (c) => c.single, run: () => (cmdCopyLink() ? 'Link copied.' : undefined) },
  { id: 'paste', group: 'clip', label: 'Paste', name: 'Paste', hint: 'Paste the clipboard as lines below', icon: 'paste', enabled: (c) => c.paste, run: () => paste('below'), runOn: (ids) => paste('below', ids) },
  // The lines as text or as a picture with HissyPad's name under them, to send on: the share
  // screen asks which (shareImage.ts). Last of the Copy… dropdown since 2027-01-01 (Kevin; a
  // button of its own on the bar before). The id stays: the Mac's menu names it.
  { id: 'shareImage', key: 's', group: 'clip', label: 'Share…', name: 'Share', hint: 'Share: the lines as text or as a picture, to send or save', icon: 'share', run: () => cmdShareImage(), runOn: (ids) => cmdShareImage(ids) },
  {
    id: 'slot', key: 'h', group: 'pad', label: 'Hour…', name: 'Put in an hour', hint: 'Put in an hour of a day (Hours counts what is done there)', icon: 'hour', floats: true, run: cmdPickSlot,
    clear: { when: (c) => c.slotted, name: 'Clear the schedule', hint: 'Not scheduled: take its day and hour off', run: () => cmdClearSchedule() },
  },
  // A reminder, for now or a later day: the line stays in its pad and is listed in Later (boomerang.ts).
  {
    id: 'boomerang', key: 'l', group: 'pad', label: 'Later…', name: 'Later: remind me now or on a later day', hint: 'Later: a reminder for now or a later day; the line stays in its pad and is listed in Later', icon: 'boomerang', floats: true, run: cmdPickBoomerang,
    clear: { when: (c) => c.reminded, name: 'Clear the reminder', hint: 'No reminder: take it out of Later', run: () => cmdClearReminder() },
  },
  {
    // The lines leave the hour and stay where they are in their pads, still given to the
    // hour's day (with no hour). The selection goes with them: they are out of view.
    id: 'outOfHour', group: 'pad', label: 'Out of this hour', name: 'Take out of this hour', hint: 'Take out of this hour: the line stays in its pad', more: true,
    offered: (c) => c.hour,
    run: () => {
      const n = cmdOutOfHour()
      clearSelection()
      return n ? `Took ${lineCount(n)} out of the hour.` : undefined
    },
  },
  {
    // The line is listed where it is, as a sub-pad of the pad it is in (2026-12-31; moved to
    // the root as a pad of its own before). A sub-pad reads Not a pad, which
    // takes it off the lists and leaves the line. The id stays: the Mac's menu names it.
    id: 'makePad', group: 'pad', label: 'Make pad', name: 'Make pad', hint: 'Make this line a pad where it is: it is listed with the pads and lines can be moved to it', more: true,
    flip: { when: (c) => c.listed, label: 'Not a pad', name: 'Not a pad', hint: 'Not a pad: off the list of pads, the line and what is under it stay' },
    // Not in an hour: a pad is not a line, so it would drop out of the hour it was made in.
    offered: (c) => !c.hour && !c.archive,
    enabled: (c) => c.single,
    run: () => {
      if (lineAbilities(usePad.getState().rows, targets()).listed) {
        const name = cmdUnlist()
        return name !== null ? `“${name}” is not a pad any more.` : undefined
      }
      const res = cmdLineToPad()
      return res ? `“${res.name}” is a pad under ${res.under} now.` : undefined
    },
  },
  {
    // A sub-pad taken out to the top level as a pad of its own (Kevin, 2027-01-01).
    id: 'topPad', group: 'pad', label: 'Make top-level pad', name: 'Make top-level pad', hint: 'Make this sub-pad a pad of its own at the top level, with what is under it', more: true,
    offered: (c) => c.listed && !c.hour && !c.archive,
    enabled: (c) => c.single,
    run: () => {
      const name = cmdRaisePad()
      return name !== null ? `“${name}” is a pad of its own now.` : undefined
    },
  },
  // Out of the pads, into the Archive: still found by Search, still editable there. Not in
  // the Archive itself, where a line is archived already.
  { id: 'delete', group: 'remove', label: 'Archive', name: 'Archive', hint: 'Archive: out of the pad, kept in the Archive', icon: 'archive', keys: 'Backspace', danger: true, offered: (c) => !c.archive, run: () => cmdDeleteSelection() },
  // Gone for good as far as the app shows: not in the Archive, not in Search. The rows are
  // kept and listed under Deleted in the menu, where they can be restored (2026-12-01).
  { id: 'trash', group: 'remove', label: 'Delete', name: 'Delete', keys: '⇧Backspace', hint: 'Delete: out of the pads, the Archive and Search (Deleted, in the menu, can restore it)', more: true, danger: true, run: () => cmdTrashSelection() },
]

// The action a key runs for these targets (the keyboard plan, phase 7), or null: one that is
// offered there and not off. The letters are in Shortcuts.tsx too.
export function lineKeyAction(key: string, can: LineAbilities): LineAction | null {
  const a = LINE_ACTIONS.find((x) => x.key === key)
  if (!a || (a.offered && !a.offered(can)) || (a.enabled && !a.enabled(can))) return null
  return a
}
export function lineActionById(id: string, can: LineAbilities): LineAction | null {
  const a = LINE_ACTIONS.find((x) => x.id === id)
  if (!a || (a.offered && !a.offered(can)) || (a.enabled && !a.enabled(can))) return null
  return a
}

// The actions offered for these targets, in order: what both toolbars draw from.
export function lineActions(can: LineAbilities): readonly LineAction[] {
  return LINE_ACTIONS.filter((a) => !a.offered || a.offered(can))
}

// The groups whose buttons are one dropdown on the bar (Kevin, 2026-12-15: Duplicate, Copy,
// Cut and Paste, each a button of its own before; Share is its last line since 2027-01-01).
// Their keys work as ever.
export interface ActionMenu {
  group: LineActionGroup
  label: string
  name: string
  hint: string
  icon: LineIcon
}
export const ACTION_MENUS: readonly ActionMenu[] = [
  { group: 'clip', label: 'Copy…', name: 'Copy, cut and paste', hint: 'Duplicate, Copy, Cut, Paste, Share', icon: 'copy' },
]

// What is on the bar itself for these targets, in order: a button for each action that
// neither floats nor is tucked under More, and one dropdown, where its first action would
// be, for each group that has a menu. Both toolbars draw this.
export type BarItem = { action: LineAction; menu?: undefined } | { menu: ActionMenu; actions: LineAction[]; action?: undefined }
export function barItems(can: LineAbilities): BarItem[] {
  const out: BarItem[] = []
  const menus = new Map<LineActionGroup, LineAction[]>()
  for (const a of lineActions(can)) {
    if (a.floats || a.more) continue
    const menu = ACTION_MENUS.find((m) => m.group === a.group)
    if (!menu) { out.push({ action: a }); continue }
    let actions = menus.get(a.group)
    if (!actions) {
      actions = []
      menus.set(a.group, actions)
      out.push({ menu, actions })
    }
    actions.push(a)
  }
  return out
}
export const barGroup = (item: BarItem): LineActionGroup => item.menu ? item.menu.group : item.action.group

// The four line types, for the switcher both toolbars draw. (A fifth, the section divider,
// was retired on 2026-12-25: core's divider.ts.)
export const LINE_KINDS: readonly { kind: NodeKind; glyph: string; name: string; hint: string; keys?: string }[] = [
  { kind: 'plain', glyph: '·', name: 'Bullet', hint: 'Plain bullet' },
  { kind: 'header', glyph: '#', name: 'Header', hint: 'Header: bold, with a # bullet' },
  { kind: 'numbered', glyph: '1.', name: 'Numbered list', hint: 'Numbered list', keys: '⌘⇧7' },
  { kind: 'checkbox', glyph: '☐', name: 'Checkbox', hint: 'Checkbox: a bullet with a box beside it that one click ticks (done) or unticks' },
]

// "1 line" / "3 lines", for the counts the app reports.
export function lineCount(n: number): string {
  return `${n} ${n === 1 ? 'line' : 'lines'}`
}
