import { useMemo } from 'react'
import { ALL_ITEMS, archiveShown, cmdSortBegin, everythingShown, isPadItemOpen, padList, usePad } from '@hissypad/state'
import { CatMark } from '../pad/CatMark'
import { SortIcon } from './icons'

// The Mac app's column has no tabs over it (they are the sidebar), so it says what it is
// showing: the open pad's name. At the right of a pad's name is
// Sort, which deals that pad (`onSort`; the tabs' row has it in a browser).
// Search is the app's name at the top of the sidebar (Kevin, 2026-12-16; a button here before).
export function DeskHead({ onSort }: { onSort?: () => void }) {
  const all = usePad((s) => s.all)
  const padId = usePad((s) => s.padId)
  const dayId = usePad((s) => s.dayId)
  const inArchive = usePad(archiveShown)
  // Today's item has no id, like the Inbox's: which is open goes by the day on screen.
  const later = usePad((s) => s.later)
  const pad = useMemo(() => padList(all).find((p) => isPadItemOpen(p, { padId, dayId, later })), [all, padId, dayId, later])
  // All Items stands where the pad does: its name, and Sort deals every pad's lines.
  const everything = usePad(everythingShown)
  if (everything) {
    return (
      <div className="desk-head">
        <h2>{ALL_ITEMS}</h2>
        <button type="button" className="icon desk-sort" aria-label="Sort" title="Sort every pad's lines: one line at a time. Left for later, right for today, up for done, down to come round again" onClick={() => cmdSortBegin({ kind: 'everything' })}>
          <SortIcon />
        </button>
      </div>
    )
  }
  return (
    <div className="desk-head">
      <h2><CatMark id={pad?.category ?? null} />{pad?.name ?? 'Pad'}</h2>
      {onSort && !inArchive && (
        <button type="button" className="icon desk-sort" aria-label="Sort" title="Sort this pad: one line at a time. Left for later, right for today, up for done, down to come round again" onClick={onSort}>
          <SortIcon />
        </button>
      )}
    </div>
  )
}
