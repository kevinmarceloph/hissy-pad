// The Recently done panel: a <dialog> (the window key handler ignores keys inside one),
// entries grouped by day, an Undone button per line. The Archive is a screen: Archive.tsx.
import type { RefObject } from 'react'
import { cmdUndone, doneEntries, firstLine, groupByDay, usePad, underLabel } from '@hissypad/state'

function Children({ n }: { n: number }) {
  const label = underLabel(n)
  return label ? <span className="sub">{label}</span> : null
}

// `open`: the list is made only while the dialog is open. It reads every crossed-out line of
// the table, and made behind a closed dialog it took a few ms of every key typed (2026-12-14).
export function DonePanel({ dialog, open, onClose }: { dialog: RefObject<HTMLDialogElement | null>; open: boolean; onClose: () => void }) {
  return (
    <dialog ref={dialog} className="import list" aria-labelledby="done-title" onClose={onClose}>
      <form method="dialog">
        <div className="head">
          <h2 id="done-title">Recently done</h2>
          <button type="submit">Close</button>
        </div>
        {open && <DoneList />}
        <div className="actions">
          <p className="note">Crossed-out lines stay in the pad until you archive them.</p>
        </div>
      </form>
    </dialog>
  )
}

function DoneList() {
  const rows = usePad((s) => s.all)
  const entries = doneEntries(rows)
  const groups = groupByDay(entries, (e) => e.doneAt)
  return entries.length === 0 ? (
    <p className="empty">Nothing is crossed out.</p>
  ) : (
    <>
      {groups.map((g) => (
        <section key={g.label} className="day">
          <h3>{g.label}</h3>
          <ul>
            {g.items.map((e) => (
              <li key={e.id}>
                <span className="line">
                  <span className="txt is-done">{firstLine(e.text)}</span>
                  <Children n={e.childCount} />
                </span>
                <button type="button" onClick={() => cmdUndone(e.id)}>Undone</button>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </>
  )
}
