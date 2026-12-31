import { useEffect, useMemo, useState } from 'react'
import { lookKey, shortLinks, slotCurrent, slotKey, stateOf } from '@hissypad/core'
import { dayKey, firstLine, hourLabel } from '@hissypad/core/hours'
import { cmdStepLine, usePad } from '@hissypad/state'
import { CatMark } from '../pad/CatMark'
import { showToast } from './toast'
import { MOD } from '../platform/os'

// The clock, read again every half minute, so the card moves on to the next hour by itself.
export function useNow(): Date {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 30_000)
    return () => clearInterval(timer)
  }, [])
  return now
}

// The current task, at the top of the Mac app's sidebar (Kevin, 2026-12-04): the current
// item of the hour it is now, the one Hours draws as a card (core's slotCurrent), from
// whatever mode is on screen. Its ring steps the line on: a first click marks it as being
// done, a second crosses it out and the next one takes its place (Kevin, 2026-12-27;
// crossed out at the first click before). The rest of the card opens Hours.
export function NowCard({ onOpen }: { onOpen: () => void }) {
  const all = usePad((s) => s.all)
  const now = useNow()
  const hour = now.getHours()
  const slot = slotKey(dayKey(now), hour)
  const { line, left } = useMemo(() => slotCurrent(all, slot), [all, slot])
  const words = line ? shortLinks(firstLine(line.text)) : ''
  const doing = line ? stateOf(line) === 'doing' : false

  function step() {
    if (!line) return
    if (cmdStepLine(line.id) === 'done') showToast(`Crossed out. ${MOD}+Z brings it back.`)
  }

  return (
    <section className={line ? 'side-now' : 'side-now is-empty'} aria-label="Current task">
      {line && (
        <button type="button" className={doing ? 'side-now-ring is-doing' : 'side-now-ring'} aria-label={`${doing ? 'Mark as done' : 'Mark as doing'}: ${words || 'the current task'}`} title={doing ? 'Cross it out' : 'Mark it as doing'} onClick={step} />
      )}
      <button type="button" className="side-now-open" title="Open this hour in Hours" onClick={onOpen}>
        <span className="when">Now · {hourLabel(hour)}{doing ? ' · doing' : ''}</span>
        <span className="what">{line && <CatMark id={lookKey(usePad.getState().all, line.id)} />}{line ? words || 'A line with no words' : 'Nothing for this hour'}</span>
        {left > 1 && <span className="rest">+{left - 1} more this hour</span>}
      </button>
    </section>
  )
}
