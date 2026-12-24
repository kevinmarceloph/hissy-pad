// "/" in Normal mode: find a line on this screen (the keyboard plan, phase 4). A small field
// at the foot of the window. As words are typed the cursor goes to the first line on screen
// that holds them, from where it was; Enter stays there, Esc puts the cursor back, and
// Cmd+G / Cmd+Shift+G (or Down / Up in the field) go to the next match and the one before.
// It searches what the screen draws and never writes a row: Search (Cmd+K) is for every pad.
import { useEffect, useMemo, useRef, useState } from 'react'
import { cursorTo, findOnScreen, findStep, usePad } from '@hissypad/state'

// The words last looked for, so Cmd+G goes on after the field has closed.
let last = ''
export const lastFind = (): string => last

// Cmd+G with the field closed: on to the next line that holds the words last looked for.
export function findAgain(step: -1 | 1): boolean {
  if (last === '') return false
  const to = findStep(findOnScreen(last), null, step)
  if (to !== null) cursorTo(to)
  return to !== null
}

export function FindBar({ onClose }: { onClose: () => void }) {
  // Where the cursor was as the find began: where Esc puts it back, and where the search starts.
  const from = useRef(usePad.getState().cursorId)
  const [query, setQuery] = useState('')
  const rows = usePad((s) => s.rows)
  const cursorId = usePad((s) => s.cursorId)
  const matches = useMemo(() => findOnScreen(query), [query, rows])
  const field = useRef<HTMLInputElement>(null)

  useEffect(() => { field.current?.focus() }, [])
  useEffect(() => {
    if (query.trim() === '') return cursorTo(from.current)
    const to = findStep(findOnScreen(query), from.current, 0)
    if (to !== null) cursorTo(to)
  }, [query])

  const at = cursorId !== null ? matches.indexOf(cursorId) : -1
  const said = query.trim() === '' ? 'Find a line on this screen' : matches.length === 0 ? 'No line here has that' : `${at + 1} of ${matches.length}`
  const step = (dir: -1 | 1) => { const to = findStep(matches, null, dir); if (to !== null) cursorTo(to) }
  const keep = () => { if (query.trim() !== '') last = query; onClose() }

  return (
    <div className="find" role="search" aria-label="Find on this screen">
      <span className="find-mark" aria-hidden="true">/</span>
      <input
        ref={field}
        type="text"
        aria-label="Find a line on this screen"
        autoComplete="off"
        spellCheck={false}
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        onBlur={keep}
        onKeyDown={(e) => {
          const mod = e.metaKey || e.ctrlKey
          if (e.key === 'Enter') { e.preventDefault(); keep() }
          else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); cursorTo(from.current); onClose() }
          else if (e.key === 'ArrowDown' || (mod && !e.shiftKey && e.key.toLowerCase() === 'g')) { e.preventDefault(); step(1) }
          else if (e.key === 'ArrowUp' || (mod && e.shiftKey && e.key.toLowerCase() === 'g')) { e.preventDefault(); step(-1) }
        }}
      />
      <span className="find-said" role="status">{said}</span>
    </div>
  )
}
