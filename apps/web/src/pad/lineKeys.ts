// The letters that act on lines with no caret in one (the keyboard plan, phase 7): the
// selected lines, or the line under the cursor. The letters are the registry's (`key` on
// LINE_ACTIONS in state's actions.ts), so a letter runs what the toolbar's button runs and
// says what it says.
import { cmdMoveTo, cmdSetKind, lineAbilities, lineActionById, lineCount, lineKeyAction, LINE_KINDS, moveList, targets, usePad, type LineAction } from '@hissypad/state'
import { kindOf } from '@hissypad/core'
import { showToast } from '../app/toast'
import { MOD } from '../platform/os'
import type { KeyChoice } from './KeyMenu'

function say(a: LineAction, said: string | void) {
  if (said) showToast(a.group === 'clip' || a.group === 'share' ? said : `${said} ${MOD}+Z undoes it.`)
}
function run(a: LineAction | null): boolean {
  if (!a) return false
  const said = a.run()
  if (said instanceof Promise) void said.then((line) => say(a, line))
  else say(a, said)
  return true
}
const can = () => lineAbilities(usePad.getState().rows, targets())

// A letter pressed with lines to act on: true when it ran something.
export function runLineKey(key: string): boolean {
  if (targets().length === 0) return false
  return run(lineKeyAction(key, can()))
}
// The same for an action named by its id (Shift+Backspace is Delete, Cmd+Shift+C Copy link).
export function runLineAction(id: string): boolean {
  if (targets().length === 0) return false
  return run(lineActionById(id, can()))
}

// M: the places the lines can go to.
export function moveChoices(): KeyChoice[] {
  return moveList().map((p) => ({
    key: p.key,
    label: p.label,
    sub: p.subId !== null,
    run: () => {
      const moved = cmdMoveTo(p)
      if (moved) showToast(`Moved ${lineCount(moved)} to “${p.label}”.`)
    },
  }))
}
// T: the types a line can be. The first target's is marked, as the toolbar's switch has it.
export function typeChoices(): KeyChoice[] {
  const first = usePad.getState().rows[targets()[0] ?? '']
  const now = first ? kindOf(first) : null
  return LINE_KINDS.map((k) => ({ key: k.kind, label: k.name, on: k.kind === now, run: () => cmdSetKind(k.kind) }))
}
