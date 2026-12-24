// Where the caret is in the line being typed in, for the store's holdEditing: a dialog that
// opens over the lines takes the focus, and gives the caret back where it was when it closes.
// The place is noted as the caret moves, since by the time a toolbar's button asks, the
// button has the focus and the textarea's own selection may be gone (WebKit).
let last: { el: HTMLTextAreaElement; at: number } | null = null

const line = (el: Element | null): HTMLTextAreaElement | null => (el instanceof HTMLTextAreaElement && el.classList.contains('text') && el.closest('.row') ? el : null)

export function watchCaret(): () => void {
  const note = () => {
    const el = line(document.activeElement)
    if (el) last = { el, at: el.selectionStart }
  }
  // (An arrow key moves the caret of a textarea without a selectionchange in some browsers.)
  const on = ['selectionchange', 'keyup', 'pointerup'] as const
  for (const name of on) document.addEventListener(name, note)
  return () => { for (const name of on) document.removeEventListener(name, note) }
}

export function caretNow(): number | null {
  const el = line(document.activeElement)
  if (el) return el.selectionStart
  return last && last.el.isConnected ? last.at : null
}
