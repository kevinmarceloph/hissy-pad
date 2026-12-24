// In Later (a view of every line with a reminder, core/later.ts) the lines are in groups:
// Now, then each day ahead. This is the heading drawn before the first row of each group;
// the first one also carries the view's name.
import { dueLabel, FOREVER, groupPad, SECTION_TITLE, type PadId, type SectionHead as Head } from '@hissypad/core'
import { cmdFoldEverything, cmdFoldLater, cmdFoldSection, cmdSortBegin, headKey, padName, sectionSortScope, usePad } from '@hissypad/state'
import { CatMark } from './CatMark'
import { dayOf } from '@hissypad/core/hours'
import { hoursIfOpen } from '@hissypad/state/hours'
import { LineIcon, SortIcon } from '../app/icons'

// A section of the day's view (core/schedule.ts: Hourly Items, Tonight, Leftovers, Future Dates,
// Recurring), or one of the Inbox's two at its bottom (Scheduled and Later), drawn before the first of its lines. A press folds it away or opens it; folded,
// the heading stays, with how many lines it holds. The fold follows the account. Sort at
// its right deals the section's lines one card at a time (Kevin, 2026-12-16; Recurring has
// none: a template is no card).
export function SectionHead({ head, cursor = false }: { head: Head; cursor?: boolean }) {
  const pad = head.group === undefined ? undefined : groupPad(head.group)
  if (pad !== undefined) return <PadGroupHead head={head} group={head.group!} padId={pad} cursor={cursor} />
  if (head.group !== undefined) return <GroupHead head={head} group={head.group} cursor={cursor} />
  const title = SECTION_TITLE[head.section]
  const scope = sectionSortScope(head)
  return (
    <div className={`due-head is-first section-head${scope ? ' is-group' : ''}${head.folded ? ' is-folded' : ''}${cursor ? ' is-cursor' : ''}`} data-head={headKey(head)}>
      <h2>
        <button type="button" aria-expanded={!head.folded} aria-label={`${title}, ${head.count} ${head.count === 1 ? 'line' : 'lines'}`} title={head.folded ? `Show ${title}` : `Hide ${title}`} onClick={() => cmdFoldSection(head.section)}>
          <span className="section-fold" aria-hidden="true">{head.folded ? '▸' : '▾'}</span>
          {head.section === 'recurring' ? <span aria-hidden="true">↻</span> : head.section === 'tonight' ? <span aria-hidden="true">☾</span> : <LineIcon icon={head.section === 'away' ? 'boomerang' : 'hour'} />}
          <span className="section-name">{title}</span>
          <span className="section-count" aria-hidden="true">{head.count}</span>
        </button>
        {scope && (
          <button type="button" className="section-sort" aria-label={`Sort ${title}`} title={`Sort ${title}: one line at a time`} onClick={() => cmdSortBegin(scope)}>
            <SortIcon />
          </button>
        )}
      </h2>
    </div>
  )
}

// One of Later's own groups on Later's tab (Kevin, 2026-12-10): Now, or a day ahead, with how
// many lines it has. A press folds it or opens it (a day ahead starts folded), and Sort at
// its right deals its lines one card at a time.
function GroupHead({ head, group, cursor }: { head: Head; group: string; cursor: boolean }) {
  // The day this moment belongs to, by the hour a day starts at in Hours.
  const today = dayOf(new Date(), hoursIfOpen()?.day.getState().start ?? 0)
  const title = dueLabel(group, today)
  return (
    <div className={`due-head is-first section-head is-group${head.folded ? ' is-folded' : ''}${cursor ? ' is-cursor' : ''}`} data-head={headKey(head)}>
      <h2>
        <button type="button" aria-expanded={!head.folded} aria-label={`${title}, ${head.count} ${head.count === 1 ? 'line' : 'lines'}`} title={head.folded ? `Show ${title}` : `Hide ${title}`} onClick={() => cmdFoldLater(group)}>
          <span className="section-fold" aria-hidden="true">{head.folded ? '▸' : '▾'}</span>
          <LineIcon icon="boomerang" />
          <span className="section-name">{title}</span>
          <span className="section-count" aria-hidden="true">{head.count}</span>
        </button>
        <button type="button" className="section-sort" aria-label={`Sort ${title}`} title={`Sort ${title}: one line at a time`} onClick={() => cmdSortBegin({ kind: 'later', group })}>
          <SortIcon />
        </button>
      </h2>
    </div>
  )
}

// One pad's lines in All Items (Kevin, 2026-12-24): the pad's name with its icon and how many
// lines it has there. A press folds it away or opens it.
function PadGroupHead({ head, group, padId, cursor }: { head: Head; group: string; padId: PadId; cursor: boolean }) {
  const title = usePad((s) => padName(s.all, padId))
  return (
    <div className={`due-head is-first section-head${head.folded ? ' is-folded' : ''}${cursor ? ' is-cursor' : ''}`} data-head={headKey(head)}>
      <h2>
        <button type="button" aria-expanded={!head.folded} aria-label={`${title}, ${head.count} ${head.count === 1 ? 'line' : 'lines'}`} title={head.folded ? `Show ${title}` : `Hide ${title}`} onClick={() => cmdFoldEverything(group)}>
          <span className="section-fold" aria-hidden="true">{head.folded ? '▸' : '▾'}</span>
          <CatMark id={padId} />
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
      <h3>{dueLabel(due, today)}</h3>
    </div>
  )
}
