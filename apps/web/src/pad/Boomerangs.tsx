// In Later, the lines that are out on a boomerang are rows of the pad, under Later's own
// lines and in groups by the day they come back (core/boomerang.ts keeps the groups). This
// is the heading drawn before the first row of each group; the first one also carries the
// section's name.
import { dueLabel, FOREVER, SECTION_TITLE, type PadId, type SectionHead as Head } from '@hissypad/core'
import { cmdAddAt, cmdFoldSection, openPad, padName, usePad } from '@hissypad/state'
import { dayOf } from '@hissypad/core/hours'
import { hoursIfOpen } from '@hissypad/state/hours'
import { LineIcon } from '../app/icons'

// A section of the day's view (core/schedule.ts: Stale, Hourly Schedule, Future Dates,
// Recurring), drawn before the first of its lines. A press folds it away or opens it; folded,
// the heading stays, with how many lines it holds. The fold follows the account.
export function SectionHead({ head }: { head: Head }) {
  const title = SECTION_TITLE[head.section]
  return (
    <div className={head.folded ? 'due-head is-first section-head is-folded' : 'due-head is-first section-head'}>
      <h2>
        <button type="button" aria-expanded={!head.folded} aria-label={`${title}, ${head.count} ${head.count === 1 ? 'line' : 'lines'}`} title={head.folded ? `Show ${title}` : `Hide ${title}`} onClick={() => cmdFoldSection(head.section)}>
          <span className="section-fold" aria-hidden="true">{head.folded ? '▸' : '▾'}</span>
          {head.section === 'recurring' ? <span aria-hidden="true">↻</span> : <LineIcon icon="hour" />}
          <span className="section-name">{title}</span>
          <span className="section-count" aria-hidden="true">{head.count}</span>
        </button>
      </h2>
    </div>
  )
}

// In the Archive: the day a run of lines was archived on, before the first of them. The
// first one also carries the view's name.
export function ArchiveHead({ label, first }: { label: string; first: boolean }) {
  return (
    <div className={first ? 'due-head is-first' : 'due-head'}>
      {first && <h2><LineIcon icon="archive" /> Archive</h2>}
      <h3>{label}</h3>
    </div>
  )
}

// In a category's view: the pad a group of lines is from, before the first of them. A
// press opens that pad.
export function CategoryHead({ padId }: { padId: PadId }) {
  const name = usePad((s) => padName(s.all, padId))
  return (
    <div className="due-head cat-head">
      <h3><button type="button" title={`Open ${name}`} onClick={() => openPad(padId)}>{name}</button></h3>
    </div>
  )
}

// And under each pad's group there: a press adds a line to that pad, after the group's last
// top-level line, in the category (the store gives it one: unscopeCategory).
export function CategoryAdd({ afterId, padId }: { afterId: string; padId: PadId }) {
  const name = usePad((s) => padName(s.all, padId))
  return (
    <button type="button" className="cat-add" aria-label={`Add a line to ${name} in this category`} title={`Add a line to ${name} in this category`} onClick={() => cmdAddAt({ parentId: null, afterId })}>
      <span aria-hidden="true">+</span>
    </button>
  )
}

// The templates of the recurring items: a section of its own, under everything else in
// Today and in Hours' Schedule.
export function RecurringHead() {
  return (
    <div className="due-head is-first">
      <h2><span aria-hidden="true">↻</span> Recurring</h2>
    </div>
  )
}

export function DueHead({ due, first }: { due: string; first: boolean }) {
  // The day this moment belongs to, by the hour a day starts at in Hours.
  const today = dayOf(new Date(), hoursIfOpen()?.day.getState().start ?? 0)
  if (due === FOREVER) return <RecurringHead />
  return (
    <div className={first ? 'due-head is-first' : 'due-head'}>
      {first && <h2><LineIcon icon="boomerang" /> Later</h2>}
      <h3>{due <= today ? 'Due back' : dueLabel(due, today)}</h3>
    </div>
  )
}
