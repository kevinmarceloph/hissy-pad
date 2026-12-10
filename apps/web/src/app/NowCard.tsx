import { useEffect, useMemo, useState } from 'react'
import { lookKey, shortLinks, slotCurrent, slotKey, stateOf } from '@hissypad/core'
import { dayKey, firstLine, hourLabel } from '@hissypad/core/hours'
import { cmdDoneLine, usePad } from '@hissypad/state'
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
// whatever mode is on screen. Its ring crosses it out, and the next one takes its place;
// the rest of the card opens Hours.
export function NowCard({ onOpen }: { onOpen: () => void }) {
  const all = usePad((s) => s.all)
  const now = useNow()
  const hour = now.getHours()
  const slot = slotKey(dayKey(now), hour)
  const { line, left } = useMemo(() => slotCurrent(all, slot), [all, slot])
  const words = line ? shortLinks(firstLine(line.text)) : ''
  const doing = line ? stateOf(line) === 'doing' : false

  function done() {
    if (!line) return
    cmdDoneLine(line.id)
    showToast(`Crossed out. ${MOD}+Z brings it back.`)
  }

  return (
    <section className={line ? 'side-now' : 'side-now is-empty'} aria-label="Current task">
      {line && (
        <button type="button" className={doing ? 'side-now-ring is-doing' : 'side-now-ring'} aria-label={`Mark as done: ${words || 'the current task'}`} title="Cross it out" onClick={done} />
      )}
      <button type="button" className="side-now-open" title="Open this hour in Hours" onClick={onOpen}>
        <span className="when">Now · {hourLabel(hour)}{doing ? ' · doing' : ''}</span>
        <span className="what">{line && <CatMark id={lookKey(usePad.getState().all, line.id)} />}{line ? words || 'A line with no words' : 'Nothing for this hour'}</span>
        {left > 1 && <span className="rest">+{left - 1} more this hour</span>}
      </button>
    </section>
  )
}
