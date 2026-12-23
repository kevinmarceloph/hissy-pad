// Focus (Kevin, 2026-12-16): the toolbar's and a card's full-screen button. The lines it is
// asked for are shown alone, each with what is under it, to buckle down on (the store's
// `focused`, core's focus.ts); what is over them is said in a line above, outermost first.
import { focusTrail, type NodeRow, type Rows } from '@hissypad/core'
import { closeFocus, focusShown, openFocus, usePad, type PadState } from './store'
import { targets } from './selection'

// Focus on the targets (the line being typed in, or the selection), or on the lines named.
// Says why not when none of them can be: an archived line is not in a pad to focus on.
export function cmdFocus(ids: readonly string[] = targets()): string | void {
  if (!openFocus(ids)) return 'Nothing to focus on: the line is archived, or gone.'
}

// The toolbar's button: into the focus, and out of it while it is on.
export function cmdToggleFocus(ids: readonly string[] = targets()): string | void {
  // (In the Focus view the button narrows it to the targets: leaving that comes back to the view.)
  if (focusShown() && !usePad.getState().doing) return closeFocus()
  return cmdFocus(ids)
}

// What is over the focused lines, outermost first, for the line above them: the pad (the
// Inbox when they are in none), then each line on the way down. `id` is the line a crumb
// widens the focus to; a pad has none, since a pad is not a line.
export interface FocusCrumb {
  key: string
  label: string
  id: string | null
}
const isPad = (r: NodeRow | undefined): boolean => !!r && r.pad && r.parentId === null
export function focusCrumbs(all: Rows, focused: readonly string[]): FocusCrumb[] {
  const trail = focusTrail(all, focused)
  const out: FocusCrumb[] = []
  if (!isPad(trail[0])) out.push({ key: 'inbox', label: 'Inbox', id: null })
  for (const r of trail) out.push({ key: r.id, label: r.text.trim() || '…', id: isPad(r) ? null : r.id })
  return out
}
export function useFocusCrumbs(): FocusCrumb[] | null {
  const all = usePad((s) => s.all)
  const focused = usePad((s: PadState) => (focusShown(s) ? s.focused : null))
  return focused ? focusCrumbs(all, focused) : null
}
