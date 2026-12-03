import { useMemo } from 'react'
import { NO_CATEGORY } from '@hissypad/core'
import { archiveShown, isPadItemOpen, padList, subName, usePad } from '@hissypad/state'
import { useLineCategory } from '@hissypad/state/hours'
import { CatMark } from '../pad/CatMark'
import { SortIcon } from './icons'

// The Mac app's column has no tabs over it (they are the sidebar), so it says what it is
// showing: the open pad's name, or the open category's. At the right of a pad's name is
// Sort, which deals that pad (`onSort`; the tabs' row has it in a browser).
export function DeskHead({ view, onSort }: { view: 'pad' | 'category'; onSort?: () => void }) {
  const all = usePad((s) => s.all)
  const padId = usePad((s) => s.padId)
  const dayId = usePad((s) => s.dayId)
  const catId = usePad((s) => s.catId)
  const category = useLineCategory(catId)
  const inArchive = usePad(archiveShown)
  // Today's item has no id, like the Inbox's: which is open goes by the day on screen.
  const pad = useMemo(() => padList(all).find((p) => isPadItemOpen(p, { padId, dayId })), [all, padId, dayId])
  if (view === 'category') {
    if (catId === null) return null
    return (
      <div className="desk-head">
        <h2>{catId === NO_CATEGORY ? <span className="cat-none" aria-hidden="true" /> : <CatMark id={catId} />}{catId === NO_CATEGORY ? 'No category' : category ? subName(category.label) : 'Category'}</h2>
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
