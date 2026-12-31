import { useMemo } from 'react'
import { ALL_ITEMS, archiveShown, cmdSortBegin, everythingShown, isPadItemOpen, padList, subScreen, usePad } from '@hissypad/state'
import { UpCrumb } from '../pads/PadTabs'
import { CatMark } from '../pad/CatMark'
import { AllPadsIcon, SortIcon } from './icons'

// The Mac app's column has no tabs over it (they are the sidebar), so it says what it is
// showing: the open pad's name. At the right of a pad's name is
// Sort, which deals that pad (`onSort`; the tabs' row has it in a browser).
// Search is the app's name at the top of the sidebar (Kevin, 2026-12-16; a button here before).
// With the sidebar folded down to its rail the list of pads is not on screen: `onPads` is the
// way back to it, after Sort (the top right is Archive N completed's), with the icon a pad's
// first row has where there is no sidebar.
export function DeskHead({ onSort, onPads }: { onSort?: () => void; onPads?: () => void }) {
  const all = usePad((s) => s.all)
  const padId = usePad((s) => s.padId)
  const dayId = usePad((s) => s.dayId)
  const inArchive = usePad(archiveShown)
  // Today's item has no id, like the Inbox's: which is open goes by the day on screen.
  const later = usePad((s) => s.later)
  const pad = useMemo(() => padList(all).find((p) => isPadItemOpen(p, { padId, dayId, later })), [all, padId, dayId, later])
  // A sub-pad on screen as itself (2026-12-31) is in no item of the list: its own name, after the way up.
  const sub = useMemo(() => (inArchive || dayId !== null || later ? null : subScreen(all, padId)), [all, padId, dayId, later, inArchive])
  // All Items stands where the pad does: its name, and Sort deals every pad's lines.
  const everything = usePad(everythingShown)
  const pads = onPads && (
    <button type="button" className="icon desk-sort" aria-label="All pads" title="All pads: back to the list of pads" onClick={onPads}>
      <AllPadsIcon />
    </button>
  )
  if (everything) {
    return (
      <div className="desk-head">
        <h2>{ALL_ITEMS}</h2>
        <button type="button" className="icon desk-sort" aria-label="Sort" title="Sort every pad's lines: one line at a time. Left for later, right for today, up for done, down to come round again" onClick={() => cmdSortBegin({ kind: 'everything' })}>
          <SortIcon />
        </button>
        {pads}
      </div>
    )
  }
  return (
    <div className="desk-head">
      {sub && <UpCrumb up={sub.up} />}
      <h2><CatMark id={sub ? sub.category : (pad?.category ?? null)} />{sub ? sub.name : (pad?.name ?? 'Pad')}</h2>
      {onSort && !inArchive && (
        <button type="button" className="icon desk-sort" aria-label="Sort" title="Sort this pad: one line at a time. Left for later, right for today, up for done, down to come round again" onClick={onSort}>
          <SortIcon />
        </button>
      )}
      {pads}
    </div>
  )
}
