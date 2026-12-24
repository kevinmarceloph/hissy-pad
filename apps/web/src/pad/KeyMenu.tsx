// A list to pick from by keyboard (the keyboard plan, phase 7): M opens it with the places a
// line can be moved to, T with the types a line can be. Type to narrow it, Up and Down go
// through it, Enter picks, Esc closes. A dialog, so the pad's own keys wait while it is open
// and the keyboard is back in the lines when it closes.
import { useEffect, useMemo, useRef, useState } from 'react'

export interface KeyChoice {
  key: string
  label: string
  sub?: boolean | undefined // drawn indented: a sub-pad under its pad
  on?: boolean | undefined  // what the line is now
  run: () => void
}

export function KeyMenu({ title, choices, onClose }: { title: string; choices: readonly KeyChoice[]; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [query, setQuery] = useState('')
  const shown = useMemo(() => {
    const q = query.trim().toLowerCase()
    return q === '' ? choices : choices.filter((c) => c.label.toLowerCase().includes(q))
  }, [choices, query])
  const [at, setAt] = useState(() => Math.max(0, choices.findIndex((c) => c.on)))
  const here = Math.min(at, shown.length - 1)

  useEffect(() => {
    const d = dialog.current
    if (d && !d.open) d.showModal?.()
  }, [])
  useEffect(() => {
    dialog.current?.querySelector('[aria-selected="true"]')?.scrollIntoView?.({ block: 'nearest' })
  }, [here])

  const pick = (c: KeyChoice | undefined) => {
    if (!c) return
    onClose()
    c.run()
  }
  return (
    <dialog ref={dialog} className="import keymenu" aria-label={title} onClose={onClose} onCancel={onClose} onClick={(e) => { if (e.target === e.currentTarget) onClose() }}>
      <input
        type="text"
        autoFocus
        aria-label={title}
        placeholder={title}
        autoComplete="off"
        spellCheck={false}
        role="combobox"
        aria-expanded="true"
        aria-controls="keymenu-list"
        value={query}
        onChange={(e) => { setQuery(e.target.value); setAt(0) }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') { e.preventDefault(); setAt(Math.min(shown.length - 1, here + 1)) }
          else if (e.key === 'ArrowUp') { e.preventDefault(); setAt(Math.max(0, here - 1)) }
          else if (e.key === 'Enter') { e.preventDefault(); pick(shown[here]) }
        }}
      />
      <ul id="keymenu-list" role="listbox" aria-label={title}>
        {shown.map((c, i) => (
          <li key={c.key} role="option" aria-selected={i === here} className={(c.sub ? 'sub' : '') + (c.on ? ' on' : '')} onMouseDown={(e) => e.preventDefault()} onClick={() => pick(c)}>
            {c.label}{c.on && <span className="keymenu-on"> (now)</span>}
          </li>
        ))}
        {shown.length === 0 && <li className="keymenu-none">Nothing by that name</li>}
      </ul>
    </dialog>
  )
}
