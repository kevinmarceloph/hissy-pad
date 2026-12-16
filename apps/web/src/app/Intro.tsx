// The intro card (state/welcome.ts, `INTRO`): what a first run sees before the welcome pad,
// the pitch in three lines and a Start button. Shown once, by the session that made the
// welcome, and not to a device that came through the lander, which says the same
// (boot.ts writes `hissypad.started` when its button is pressed; the Mac app has no lander). Escape and Start both close it; nothing is kept, since a first run
// happens once.
import { useEffect, useRef } from 'react'
import { INTRO, isFirstRun, usePad } from '@hissypad/state'

function throughLander(): boolean {
  try {
    return localStorage.getItem('hissypad.started') === '1'
  } catch {
    return false
  }
}

export function IntroDialog() {
  const load = usePad((s) => s.load)
  const dialog = useRef<HTMLDialogElement>(null)
  const shown = useRef(false)
  useEffect(() => {
    if (load !== 'ready' || shown.current) return
    shown.current = true
    if (!isFirstRun() || throughLander()) return
    if (document.querySelector('dialog[open]')) return
    dialog.current?.showModal()
  }, [load])
  return (
    <dialog ref={dialog} className="import intro" aria-labelledby="intro-title">
      <form method="dialog">
        <h2 id="intro-title">{INTRO.title}</h2>
        <p>{INTRO.says}</p>
        <ol>
          {INTRO.points.map(([name, says]) => (
            <li key={name}>
              <strong>{name}.</strong> {says}
            </li>
          ))}
        </ol>
        <p className="intro-foot">{INTRO.foot}</p>
        <div className="actions">
          <button type="submit" className="primary">{INTRO.start}</button>
        </div>
      </form>
    </dialog>
  )
}
