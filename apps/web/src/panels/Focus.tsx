// Focus (Kevin, 2026-12-16): a few lines and what is under them, alone on the screen, to
// buckle down on. A dialog that covers the page, sidebar and all: over the lines, what they
// are under (each line of it a press that widens the focus to it) and the way out; then the
// lines, which are the pad's own rows (the store shows them: state/focus.ts), with the pad's
// toolbar at the bottom. Escape, the button at the top right and the toolbar's own button leave.
import { Fragment } from 'react'
import { closeFocus, cmdAddChildOf, cmdFocus, useFocusCrumbs, usePad } from '@hissypad/state'
import { Pad } from '../pad/Pad'
import { SelectionBar } from '../pad/SelectionBar'
import { LineIcon } from '../app/icons'
import { useToast } from '../app/toast'

export function FocusDialog() {
  const crumbs = useFocusCrumbs() ?? []
  // With one line focused, the space under its lines takes a press for a new sub item.
  const only = usePad((s) => (s.focused?.length === 1 ? s.focused[0]! : null))
  const toast = useToast((s) => s.text)
  return (
    <dialog
      className="focus"
      aria-label="Focus"
      ref={(d) => {
        if (!d || d.open) return
        d.showModal()
        // showModal puts focus on the first button; the line being typed in keeps the caret.
        const line = d.querySelector<HTMLTextAreaElement>('textarea.text')
        if (line) line.focus()
        else (document.activeElement as HTMLElement | null)?.blur?.()
      }}
      onClose={closeFocus}
    >
      <header className="focus-head">
        <nav className="focus-trail" aria-label="Where these lines are">
          {crumbs.map((c, i) => (
            <Fragment key={c.key}>
              {i > 0 && <span className="focus-sep" aria-hidden="true">›</span>}
              {c.id !== null
                ? <button type="button" className="link" onClick={() => void cmdFocus([c.id!])} title="Widen the focus to this line">{c.label}</button>
                : <span>{c.label}</span>}
            </Fragment>
          ))}
        </nav>
        <button type="button" className="round focus-leave" onClick={closeFocus} aria-label="Leave focus" title="Leave focus (Esc)"><LineIcon icon="unfocus" /></button>
      </header>
      <div className="focus-body">
        <Pad embedded />
        {only !== null && <button type="button" className="tail" aria-label="Add a sub item at the end" onClick={() => cmdAddChildOf(only)} />}
      </div>
      {toast && <output className="toast" aria-live="polite">{toast}</output>}
      <SelectionBar />
    </dialog>
  )
}
