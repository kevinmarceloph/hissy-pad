// F6 goes between the areas of the window (the keyboard plan, phase 6): the lines, the
// toolbar while lines are selected, the nav (the sidebar or the top bar) and the screen's own
// controls (a pad's name, menu and Sort, Hours' arrows, Today's tabs). Shift+F6 goes the
// other way. In an area that is not the lines the arrows go through its controls, Tab does
// what a browser has it do, Enter presses the control and, from the nav, goes back to the
// lines, and Esc goes back to the lines. Tab in the lines is the outline's key, so F6 is the
// way out of them and the way back.
import { holdEditing, resumeEditing, usePad } from '@hissypad/state'

export type Area = 'lines' | 'bar' | 'nav' | 'screen'

const CONTROL = 'button:not([disabled]), a[href], select:not([disabled]), input:not([disabled]), [role="button"]:not([aria-disabled="true"]), [role="tab"], [tabindex]:not([tabindex="-1"])'
// Something is open over the window: its own keys are its own.
const OVER = 'dialog[open], [aria-modal="true"], [role="menu"], .find'

export function areaOf(el: Element | null): Area {
  if (!el || el === document.body) return 'lines'
  if (el.closest('.bar')) return 'bar'
  if (el.closest('header.top')) return 'nav'
  if (el.closest('.pad')) return 'lines'
  return el.closest('main.app') ? 'screen' : 'lines'
}

const seen = (el: HTMLElement): boolean => el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden'

// The controls of an area, in the order the page has them.
export function controlsOf(area: Area): HTMLElement[] {
  if (area === 'lines') return []
  const root = document.querySelector('main.app')
  if (!root) return []
  return [...root.querySelectorAll<HTMLElement>(CONTROL)].filter((el) => areaOf(el) === area && !(area === 'bar' && !el.closest('.selbar')) && el.tabIndex >= 0 && seen(el))
}

// The areas there are right now, in F6's order. The toolbar only while lines are selected:
// while a line is typed in, leaving it ends the edit and the toolbar with it.
export function areasNow(): Area[] {
  const out: Area[] = ['lines']
  if (usePad.getState().selection.length > 0 && controlsOf('bar').length > 0) out.push('bar')
  if (controlsOf('nav').length > 0) out.push('nav')
  if (controlsOf('screen').length > 0) out.push('screen')
  return out
}

// Whether a line was being typed in when the lines were left: the caret goes back then.
let typed = false
export function toLines() {
  const el = document.activeElement as HTMLElement | null
  if (el && el !== document.body) el.blur()
  if (typed) resumeEditing()
  typed = false
}

export function toArea(area: Area) {
  if (area === 'lines') return toLines()
  const list = controlsOf(area)
  if (list.length === 0) return
  if (usePad.getState().editing) {
    typed = true
    holdEditing()
  }
  const here = list.find((el) => el.matches('[aria-current="page"], [aria-current="true"], [aria-selected="true"]')) ?? list.find((el) => el.matches('[aria-pressed="true"]')) ?? list[0]!
  here.focus()
}

export function stepArea(dir: -1 | 1) {
  const list = areasNow()
  const at = list.indexOf(areaOf(document.activeElement))
  toArea(list[(Math.max(0, at) + dir + list.length) % list.length]!)
}

// A control the keyboard went to (F6, Tab), not one a press of the mouse left the focus on:
// after a click on a toolbar's button the arrows are still the lines'.
export function byKeys(el: Element | null): boolean {
  if (!el || areaOf(el) === 'lines') return false
  // A dialog closed with Esc keeps the focus until it is taken off the page: no control.
  if (el.closest('dialog:not([open])')) return false
  try { return el.matches(':focus-visible') } catch { return false }
}

export function watchAreas() {
  window.addEventListener('keydown', (e) => {
    if (e.defaultPrevented) return
    if (document.querySelector(OVER)) return
    const mod = e.metaKey || e.ctrlKey || e.altKey
    if (e.key === 'F6' && !mod) {
      e.preventDefault()
      e.stopPropagation()
      stepArea(e.shiftKey ? -1 : 1)
      return
    }
    const t = e.target as HTMLElement
    const area = areaOf(t)
    if (area === 'lines' || mod || !byKeys(t)) return
    // A field keeps its own keys (the arrows move its caret, Esc is its own).
    const field = t.matches('input, select, textarea, [contenteditable="true"]')
    if (e.key === 'Escape' && !field) {
      e.preventDefault()
      e.stopPropagation()
      toLines()
      return
    }
    if (field || e.shiftKey) return
    const step = e.key === 'ArrowDown' || e.key === 'ArrowRight' ? 1 : e.key === 'ArrowUp' || e.key === 'ArrowLeft' ? -1 : 0
    if (step !== 0 || e.key === 'Home' || e.key === 'End') {
      const list = controlsOf(area)
      if (list.length === 0) return
      e.preventDefault()
      e.stopPropagation()
      const i = list.indexOf(t.closest<HTMLElement>(CONTROL) ?? t)
      const to = e.key === 'Home' ? 0 : e.key === 'End' ? list.length - 1 : i < 0 ? 0 : Math.min(list.length - 1, Math.max(0, i + step))
      list[to]!.focus()
      return
    }
    // Enter on a control of the nav goes somewhere: the keyboard is back in the lines there,
    // unless the press opened something that took the focus.
    if (e.key === 'Enter' && area === 'nav') {
      const was = document.activeElement
      setTimeout(() => { if (document.activeElement === was && !document.querySelector(OVER)) toLines() }, 0)
    }
  }, true)
}
