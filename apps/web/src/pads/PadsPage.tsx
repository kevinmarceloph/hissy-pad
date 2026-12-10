import { PadTabs } from './PadTabs'
import { SearchIcon } from '../app/icons'
import { MOD } from '../platform/os'

// The Pads mode's first screen where there is no sidebar (Kevin, 2026-12-10): the list of
// pads the sidebar has, as the whole page. A pad, a sub-pad, the Archive or a new pad picked
// here is opened and `onOpen` goes on to it; the pad's first row has the way back.
export function PadsPage({ onOpen }: { onOpen: () => void }) {
  return (
    <section className="pads-page" aria-labelledby="pads-page-title">
      <div className="pads-page-head">
        <h2 id="pads-page-title">Pads</h2>
        <button type="button" className="tool" aria-label="Search" title={`Find a line in any pad or in the Archive (${MOD}+K)`} onClick={() => window.dispatchEvent(new CustomEvent('hissypad:menu', { detail: 'search' }))}>
          <SearchIcon />
        </button>
      </div>
      <PadTabs side={{ active: false, go: (open) => { open(); onOpen() } }} />
    </section>
  )
}
