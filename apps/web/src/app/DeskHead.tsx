import { useMemo } from 'react'
import { archiveShown, isPadItemOpen, padList, usePad } from '@hissypad/state'
import { CatMark } from '../pad/CatMark'
import { SearchIcon, SortIcon } from './icons'
import { MOD } from '../platform/os'

// The Mac app's column has no tabs over it (they are the sidebar), so it says what it is
// showing: the open pad's name. At the right of a pad's name is
// Sort, which deals that pad (`onSort`; the tabs' row has it in a browser).
// Before it is Search (`onSearch`; Kevin, 2026-12-09: the sidebar's top had it).
export function DeskHead({ onSort, onSearch }: { onSort?: () => void; onSearch?: () => void }) {
  const all = usePad((s) => s.all)
  const padId = usePad((s) => s.padId)
  const dayId = usePad((s) => s.dayId)
  const inArchive = usePad(archiveShown)
  // Today's item has no id, like the Inbox's: which is open goes by the day on screen.
  const later = usePad((s) => s.later)
  const pad = useMemo(() => padList(all).find((p) => isPadItemOpen(p, { padId, dayId, later })), [all, padId, dayId, later])
  return (
    <div className="desk-head">
      <h2><CatMark id={pad?.category ?? null} />{pad?.name ?? 'Pad'}</h2>
      {onSearch && (
        <button type="button" className="icon desk-sort" aria-label="Search" title={`Find a line in any pad or in the Archive (${MOD}+K)`} onClick={onSearch}>
          <SearchIcon />
        </button>
      )}
      {onSort && !inArchive && (
        <button type="button" className="icon desk-sort" aria-label="Sort" title="Sort this pad: one line at a time. Left for later, right for today, up for done, down to come round again" onClick={onSort}>
          <SortIcon />
        </button>
      )}
    </div>
  )
}
