// Whatever opens over the lines gives the caret back (the keyboard plan, phase 2): one watch
// over every <dialog> of the page, so a new dialog needs nothing. A dialog that takes the
// focus from the line being typed in is noted (the store's holdEditing, with where the caret
// was), and when the last such dialog has closed the caret goes back there, unless something
// was gone to or selected meanwhile (resumeEditing's own rule).
// Two dialogs hold the lines themselves (the new item's card and a focus): a line typed in
// inside one is given back while that dialog is still up.
import { edit, holdEditing, resumeEditing, usePad } from '@hissypad/state'
import { caretNow } from './caretNow'

const editingRow = (): Element | null => {
  const id = usePad.getState().editing?.id
  return id ? document.querySelector(`.row[data-id="${CSS.escape(id)}"]`) : null
}

// A dialog that is open over the line: any open one the line is not in.
const over = (line: Element | null): boolean => [...document.querySelectorAll('dialog[open]')].some((d) => !line || !d.contains(line))

// Called by a line as it loses the focus, before the edit ends: was it a dialog that took
// it, or a control outside the lines that may open one (the + of the sidebar, Search's
// button)? The caret is noted for either; a press that opens nothing leaves a note that the
// next edit or selection makes void.
export function heldByDialog(ta: HTMLElement, to: EventTarget | null): boolean {
  const mine = ta.closest('dialog')
  const el = to instanceof Element ? to : null
  const theirs = el ? el.closest('dialog') : [...document.querySelectorAll('dialog[open]')].find((d) => d !== mine && !d.contains(ta)) ?? null
  // (A control of the dialog the line is in, the card's own buttons, is not one.)
  const control = el !== null && el.closest('button, a, [role="button"]') !== null && el.closest('.pad, .bar') === null && (mine === null || el.closest('dialog') !== mine)
  if ((!theirs || theirs === mine) && !control) return false
  holdEditing()
  return true
}

export function watchDialogs(): () => void {
  // A press on the toolbar keeps the edit while the button has the focus; a dialog that
  // button opens takes the focus next, with the edit still on.
  const onFocusIn = (e: FocusEvent) => {
    const d = e.target instanceof Element ? e.target.closest('dialog') : null
    if (!d || !usePad.getState().editing) return
    const line = editingRow()
    if (line && d.contains(line)) return
    holdEditing()
  }
  const back = () => {
    const s = usePad.getState()
    const line = editingRow()
    if (over(line)) return
    // The edit was kept all along (a menu of the toolbar): the caret only needs the focus.
    if (s.editing) {
      if (!(document.activeElement instanceof HTMLTextAreaElement && line?.contains(document.activeElement))) edit(s.editing.id, caretNow() ?? 'end')
      return
    }
    resumeEditing()
  }
  // `close` does not bubble: caught on its way down. After the handlers of the dialog itself,
  // which may go somewhere (Search to a line), and after React has drawn.
  const onClose = () => setTimeout(back, 0)
  // A dialog React takes off the page while it is open (the pickers, the new item's card)
  // says no `close`: its going is seen here.
  const gone = new MutationObserver((changes) => {
    for (const c of changes) {
      for (const n of c.removedNodes) {
        if (n instanceof Element && (n.tagName === 'DIALOG' || n.querySelector('dialog') !== null)) return onClose()
      }
    }
  })
  gone.observe(document.body, { childList: true, subtree: true })
  document.addEventListener('focusin', onFocusIn)
  document.addEventListener('close', onClose, true)
  return () => {
    gone.disconnect()
    document.removeEventListener('focusin', onFocusIn)
    document.removeEventListener('close', onClose, true)
  }
}
