// The Focus view (Kevin, 2026-12-23): a mode of its own, beside Today and the pads. Every
// line that is being done, from any pad, each a card with what is under it: the store's
// focus, following the Doing state (openDoing in state's store.ts). A line marked done or
// opened again leaves the screen; one marked doing anywhere is here. The lines are the pad's
// own rows, with the pad's toolbar. The toolbar's Focus narrows the view to the lines it is
// pressed on (the dialog of panels/Focus.tsx), and leaving that comes back here.
import { useEffect } from 'react'
import { closeDoing, doingShown, focusShown, openDoing, usePad } from '@hissypad/state'
import { Pad } from '../pad/Pad'

// `paused`: a card is open over the view, and it draws the pad's rows itself.
export function Doing({ paused }: { paused: boolean }) {
  const doing = usePad((s) => s.doing)
  const focusing = usePad(focusShown)
  const on = usePad(doingShown)
  const count = usePad((s) => (s.doing ? s.focused?.length ?? 0 : 0))
  // The store is asked for the lines on the way in, and again when a narrower focus ends.
  useEffect(() => {
    if (!doing && !focusing) openDoing()
  }, [doing, focusing])
  useEffect(() => closeDoing, [])
  return (
    <section className="doing" aria-label="Focus">
      <div className="doing-head">
        <h2>Focus</h2>
        {on && count > 0 && <span className="doing-n">{count} doing</span>}
      </div>
      {paused || !on ? null : count === 0 ? (
        <p className="hint doing-none">Nothing is being done. A line you mark as doing, in any pad, is listed here until it is done or open again.</p>
      ) : (
        <div className="doing-body"><Pad embedded /></div>
      )}
    </section>
  )
}
