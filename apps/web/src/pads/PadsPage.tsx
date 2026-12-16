import { PadTabs } from './PadTabs'

// The Pads mode's first screen where there is no sidebar (Kevin, 2026-12-10): the list of
// pads the sidebar has, as the whole page. A pad, a sub-pad, the Archive or a new pad picked
// here is opened and `onOpen` goes on to it; the pad's first row has the way back. Search is
// the app's name in the top bar (Kevin, 2026-12-16; a button beside the title here before).
export function PadsPage({ onOpen }: { onOpen: () => void }) {
  return (
    <section className="pads-page" aria-labelledby="pads-page-title">
      <div className="pads-page-head">
        <h2 id="pads-page-title">Pads</h2>
      </div>
      <PadTabs side={{ active: false, go: (open) => { open(); onOpen() } }} />
    </section>
  )
}
