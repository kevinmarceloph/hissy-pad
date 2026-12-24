// The arrows in a dialog of buttons (the keyboard plan, phase 9): the hour picker, Later's,
// Hours' settings and every other dialog that is not lines or a field. An arrow goes to the
// nearest control in its direction, as the eye would, so a grid of hours or of days is gone
// through as a grid; Tab still goes through everything in order. The first arrow in a dialog
// that just opened lands on what is chosen there, else on its first control. In the two
// pickers Cmd+Enter presses the button that says yes, wherever the focus is.
const CONTROL = 'button:not([disabled]), a[href], [role="button"]:not([aria-disabled="true"]), [role="tab"], [role="checkbox"], [role="radio"], [role="switch"], [role="option"], select, input, textarea, [tabindex="0"]'
// A field keeps the arrows for its own caret or its own choice.
const FIELD = 'input, select, textarea, [contenteditable="true"]'

const seen = (el: HTMLElement): boolean => el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden'
function controlsIn(d: HTMLElement): HTMLElement[] {
  return [...d.querySelectorAll<HTMLElement>(CONTROL)].filter((el) => el.tabIndex >= 0 && !el.closest('[aria-hidden="true"]') && seen(el))
}
const mid = (el: HTMLElement) => { const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, r } }

// The control an arrow goes to from `from`. One that is lined up with it (in its row for Left
// and Right, in its column for Up and Down) and nearest; Up and Down with none lined up go
// to the nearest row there is, and in it to the control least far off to the side, so the
// arrows get from a grid to the buttons under it. Left and Right never leave the row.
export function nearest(from: HTMLElement, all: readonly HTMLElement[], dx: -1 | 0 | 1, dy: -1 | 0 | 1): HTMLElement | null {
  const a = mid(from)
  const ahead: { el: HTMLElement; along: number; side: number; lined: boolean }[] = []
  for (const el of all) {
    if (el === from || el.contains(from) || from.contains(el)) continue
    const b = mid(el)
    const along = dx !== 0 ? (b.x - a.x) * dx : (b.y - a.y) * dy
    if (along < 4) continue
    const side = dx !== 0 ? Math.abs(b.y - a.y) : Math.abs(b.x - a.x)
    const lined = dx !== 0 ? b.r.top < a.r.bottom - 2 && b.r.bottom > a.r.top + 2 : b.r.left < a.r.right - 2 && b.r.right > a.r.left + 2
    ahead.push({ el, along, side, lined })
  }
  const lined = ahead.filter((c) => c.lined).sort((p, q) => p.along - q.along || p.side - q.side)
  if (lined.length > 0) return lined[0]!.el
  if (dx !== 0 || ahead.length === 0) return null
  const row = Math.min(...ahead.map((c) => c.along))
  return ahead.filter((c) => c.along <= row + 8).sort((p, q) => p.side - q.side)[0]!.el
}

export function watchDialogKeys() {
  window.addEventListener('keydown', (e) => {
    if (e.defaultPrevented || e.altKey) return
    const t = e.target as HTMLElement
    const d = t.closest?.<HTMLElement>('dialog[open], [aria-modal="true"]') ?? null
    if (!d) return
    // The lines of a card or of a focus are the pad's, and so are their keys.
    if (t.closest('.pad, .bar')) return
    if ((e.metaKey || e.ctrlKey) && e.key === 'Enter' && d.classList.contains('slot-dialog')) {
      const yes = controlsIn(d).filter((el) => el.matches('button, [role="button"]')).at(-1)
      if (yes) { e.preventDefault(); e.stopPropagation(); yes.click() }
      return
    }
    if (e.metaKey || e.ctrlKey || e.shiftKey) return
    const dx = e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0
    const dy = e.key === 'ArrowUp' ? -1 : e.key === 'ArrowDown' ? 1 : 0
    if (dx === 0 && dy === 0) return
    if (t.matches(FIELD)) return
    const all = controlsIn(d)
    if (all.length === 0) return
    const on = t !== d && all.includes(t) ? t : (t.closest<HTMLElement>(CONTROL) ?? null)
    const to = on && all.includes(on)
      ? nearest(on, all, dx as -1 | 0 | 1, dy as -1 | 0 | 1)
      : (all.find((el) => el.matches('[aria-checked="true"], [aria-selected="true"], [aria-pressed="true"], [aria-current]')) ?? all[0]!)
    if (!to) return
    e.preventDefault()
    e.stopPropagation()
    to.focus()
    to.scrollIntoView?.({ block: 'nearest' })
  }, true)
}
