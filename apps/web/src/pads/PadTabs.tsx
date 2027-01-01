import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactElement } from 'react'
import { ALL_ITEMS, subScreen, archiveShown, cmdSortBegin, everythingShown, openArchive, openEverything, cmdDeletePad, cmdMovePad, cmdNewPad, cmdPadToLine, cmdRenamePad, cmdSetPadCount, cmdSetPadHidden, cmdSetPadType, padMoves, padSections, hiddenPadCount, setHiddenPadsShown, useHiddenPads, isPadItemOpen, openPad, openPadItem, openSubPad, padKey, tabList, padTopLines, placeList, usePad, type FixedTab, type PadItem } from '@hissypad/state'
import { PAD_TYPES, PAD_TYPE_NAME, PAD_TYPE_TITLE, padTypeOf, type PadId, type PadType } from '@hissypad/core'
import { categoryPrefix } from '@hissypad/state/hours'
import { CatMark } from '../pad/CatMark'
import { LookFields } from './LookFields'
import { showToast } from '../app/toast'
import { MOD } from '../platform/os'
import { AllItemsIcon, AllPadsIcon, HoursIcon, LineIcon, SortIcon } from '../app/icons'

// The fixed pads' icons: Today is the day (Hours' clock), Inbox is what is still to sort,
// Later the lines with a reminder.
const LaterIcon = () => <LineIcon icon="boomerang" />
const FIXED_ICON: Record<FixedTab, () => ReactElement> = { Today: HoursIcon, Inbox: () => <LineIcon icon="move" />, Later: LaterIcon }


type Sheet = { mode: 'new' } | { mode: 'edit'; padId: string }

// The pads as a list down the page: Inbox first, then every pad with its sub-pads under it,
// then the hidden pads' entry, the Archive and a new pad. It is the sidebar's list (the Mac
// app, a wide window), and where there is no sidebar the same list is the Pads mode's first
// screen, the whole page (Kevin, 2026-12-10: a row of tabs under the title until then).
//
// `active` is whether a pad is what is on screen (the open pad is only marked then, and
// only the marked one has its menu), and `go` runs an opening and ends in the pad.
export type SidePads = { active: boolean; go: (open: () => void) => void }

// `head` (no sidebar): the pad's own first row instead of the list. The way back to the
// list, the pad's name, its menu (name, place, look, fold in, archive), then Sort.
// Over a sub-pad on screen as itself: the way up, to the listed row over it or its pad.
export function UpCrumb({ up }: { up: { id: PadId; name: string } }) {
  return (
    <>
      <button type="button" className="crumb" aria-label={`Up to ${up.name}`} title={`Up to ${up.name}`} onClick={() => openPad(up.id)}>{up.name}</button>
      <span className="crumb-sep" aria-hidden="true">›</span>
    </>
  )
}

export type PadHeadAsk = { onBack: () => void; onSort: () => void }

export function PadTabs({ side, head }: { side?: SidePads; head?: PadHeadAsk } = {}) {
  const all = usePad((s) => s.all)
  const padId = usePad((s) => s.padId)
  const dayId = usePad((s) => s.dayId)
  // Today is a view, not a pad: which tab is open goes by the day on screen first.
  // The Archive stands where the pad does: no pad's tab is the open one then.
  const inArchive = usePad(archiveShown)
  const later = usePad((s) => s.later)
  // All Items stands there too.
  const inEverything = usePad(everythingShown)
  const isOpen = (p: PadItem) => !inArchive && !inEverything && isPadItemOpen(p, { padId, dayId, later })
  // A sub-pad opens as a screen of its own (2026-12-31): it is then the open one, not its pad.
  const subOpen = (id: string) => !inArchive && !inEverything && dayId === null && !later && padId === id
  const sub = useMemo(() => (inArchive || inEverything || dayId !== null || later ? null : subScreen(all, padId)), [all, padId, dayId, later, inArchive, inEverything])
  // The day's key is in the list's count, so the list follows the day too.
  // The hidden pads are left out until the list's "Hidden pads" entry shows them.
  const hiddenShown = useHiddenPads((h) => h.shown)
  const hiddenCount = useMemo(() => hiddenPadCount(all), [all])
  const pads = useMemo(() => tabList(all, hiddenShown, padId), [all, dayId, hiddenShown, padId])
  const dialog = useRef<HTMLDialogElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const [sheet, setSheet] = useState<Sheet | null>(null)
  const [name, setName] = useState('')
  // A new pad's type; a pad that exists has its own, changed as it is picked.
  const [type, setType] = useState<PadType>('project')
  const [confirming, setConfirming] = useState(false)
  const [into, setInto] = useState('')
  const places = useMemo(() => placeList(all), [all])
  const hiddenLabel = hiddenShown ? 'Hide the hidden pads' : `Hidden pads (${hiddenCount})`

  useEffect(() => {
    if (!sheet) return
    setName(sheet.mode === 'edit' ? (all[sheet.padId]?.text ?? '') : '')
    setType('project')
    setConfirming(false)
    setInto('')
    dialog.current?.showModal()
    input.current?.focus()
    input.current?.select()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sheet])

  function submit(e: FormEvent) {
    e.preventDefault()
    if (!sheet) return
    if (sheet.mode === 'new') {
      if (side) side.go(() => cmdNewPad(name, type))
      else cmdNewPad(name, type)
    } else cmdRenamePad(sheet.padId, name)
    dialog.current?.close()
  }

  function remove() {
    if (!sheet || sheet.mode !== 'edit') return
    const label = all[sheet.padId]?.text || 'Untitled pad'
    const n = cmdDeletePad(sheet.padId)
    dialog.current?.close()
    showToast(`Archived “${label}”${n ? ` and its ${n} ${n === 1 ? 'line' : 'lines'}` : ''}. ${MOD}+Z brings it back.`)
  }

  // The opposite of Make pad: the pad becomes a line at the top of the pad picked.
  function fold() {
    if (!sheet || sheet.mode !== 'edit') return
    const target = foldTargets.find((p) => p.key === into) ?? foldTargets[0]
    if (!target) return
    const label = cmdPadToLine(sheet.padId, target)
    dialog.current?.close()
    if (label) showToast(`“${label}” is a line in ${target.label} now. ${MOD}+Z brings the pad back.`)
  }

  // A pad folds into any other pad or sub-pad, not into one of its own.
  const foldTargets = sheet?.mode === 'edit' ? places.filter((p) => p.padId !== sheet.padId) : []

  const lines = sheet?.mode === 'edit' ? padTopLines(all, sheet.padId) : 0
  const shownType = sheet?.mode === 'edit' ? padTypeOf(all[sheet.padId]) : type

  const sheetDialog = (
      <dialog ref={dialog} className="import pad-sheet" aria-labelledby="pad-title" onClose={() => setSheet(null)}>
        <form onSubmit={submit}>
          <h2 id="pad-title">{sheet?.mode === 'new' ? 'New pad' : 'This pad'}</h2>
          <label className="field">
            <span>Name</span>
            <input ref={input} value={name} onChange={(e) => setName(e.target.value)} placeholder={sheet?.mode === 'new' ? 'Work, Ideas, a trip…' : ''} aria-label="Pad name" />
          </label>
          {/* The pad's type (Kevin, 2026-12-27): the list of pads is grouped by it. */}
          {sheet && (
            <div className="field order" role="radiogroup" aria-label="Type">
              <span>Type</span>
              <div className="pad-types">
                {PAD_TYPES.map((t) => (
                  <label key={t}>
                    <input type="radio" name="pad-type" checked={shownType === t} onChange={() => (sheet.mode === 'new' ? setType(t) : cmdSetPadType(sheet.padId, t))} /> {PAD_TYPE_NAME[t]}
                  </label>
                ))}
              </div>
            </div>
          )}
          {sheet?.mode === 'edit' && (() => {
            const can = padMoves(pads, sheet.padId)
            return (
              <div className="field order">
                <span>Place among the {PAD_TYPE_TITLE[shownType].toLowerCase()}</span>
                <div>
                  <button type="button" onClick={() => cmdMovePad(sheet.padId, -1)} disabled={!can.up} aria-label="Move pad up">↑ Move up</button>
                  <button type="button" onClick={() => cmdMovePad(sheet.padId, 1)} disabled={!can.down} aria-label="Move pad down">Move down ↓</button>
                </div>
              </div>
            )
          })()}
          {sheet?.mode === 'edit' && <LookFields id={sheet.padId} label="Icon and color, for this pad's lines in an hour or a day" />}
          {sheet?.mode === 'edit' && pads.find((p) => p.id === sheet.padId)?.subs.map((sp) => <LookFields key={sp.id} id={sp.id} label={`Sub-pad: ${sp.name}`} />)}
          {sheet?.mode === 'edit' && (
            <label className="field check-field">
              <input type="checkbox" checked={all[sheet.padId]?.countHidden !== true} onChange={(e) => cmdSetPadCount(sheet.padId, e.target.checked)} />
              <span>Show the count of open lines beside this pad</span>
            </label>
          )}
          {sheet?.mode === 'edit' && (
            <label className="field check-field">
              <input type="checkbox" checked={all[sheet.padId]?.hidden === true} onChange={(e) => cmdSetPadHidden(sheet.padId, e.target.checked)} />
              <span>Hide this pad from the list of pads. Its lines still show in Today, Hours and Later</span>
            </label>
          )}
          {sheet?.mode === 'edit' && (
            <div className="field order">
              <span>Fold into another pad, as a line with this pad's lines under it</span>
              <div>
                <select value={into} onChange={(e) => setInto(e.target.value)} aria-label="Fold into">
                  {foldTargets.map((p) => <option key={p.key} value={p.key}>{categoryPrefix(p.category)}{p.label}</option>)}
                </select>
                <button type="button" onClick={fold} aria-label="Fold in">Fold in</button>
              </div>
            </div>
          )}
          {confirming && (
            <p role="status">Archive this pad{lines ? ` and the ${lines} ${lines === 1 ? 'line' : 'lines'} at its top level, with everything under them` : ''}? Undo brings it back, and its lines are in the Archive.</p>
          )}
          <div className="actions">
            {sheet?.mode === 'edit' && !confirming && (
              <button type="button" className="danger" onClick={() => setConfirming(true)}>Archive pad…</button>
            )}
            {sheet?.mode === 'edit' && confirming && (
              <button type="button" className="danger" onClick={remove}>Archive</button>
            )}
            <span className="grow" />
            <button type="button" onClick={() => dialog.current?.close()}>Cancel</button>
            <button type="submit" className="primary" disabled={!name.trim()}>{sheet?.mode === 'new' ? 'Create' : 'Save'}</button>
          </div>
        </form>
      </dialog>
  )

  if (side) {
    const padRow = (p: PadItem) => {
      const Glyph = p.fixed ? FIXED_ICON[p.fixed] : null
      const here = side.active && isOpen(p)
      return (
        <div key={padKey(p)} className="side-group">
          {/* The row carries the look of one item; in it, the pad's button, then its menu,
              then the count, which stays at the right edge whether the menu is there or not. */}
          <div className={here ? 'side-row is-here' : 'side-row'}>
            <button
              type="button"
              className="side-item"
              aria-current={here ? 'page' : undefined}
              title={`Open ${p.name}` + (p.count > 0 ? `: ${p.count} open ${p.count === 1 ? 'line' : 'lines'}` : '')}
              onClick={() => side.go(() => openPadItem(p))}
            >
              <span className="glyph" aria-hidden="true">{Glyph ? <Glyph /> : <CatMark id={p.category} />}</span>
              <span className="name">{p.name}</span>
            </button>
            {here && p.id !== null && !p.fixed && (
              <button type="button" className="edit" aria-label={`Rename, fold in or delete ${p.name}`} title="Rename, fold in or delete this pad" onClick={() => setSheet({ mode: 'edit', padId: p.id! })}>…</button>
            )}
            {p.countShown && p.count > 0 && <span className="n" aria-hidden="true" onClick={() => side.go(() => openPadItem(p))}>{p.count}</span>}
          </div>
          {/* The sub-pads hang from a rule under the pad's icon. Each has the icon's place
              when any of them has an icon, so their names line up; none has it otherwise. */}
          {p.subs.length > 0 && (
            <div className={p.subs.some((sp) => sp.category) ? 'side-subs has-marks' : 'side-subs'}>
              {p.subs.map((sp) => (
                <button key={sp.id} type="button" className={side.active && subOpen(sp.id) ? 'side-item is-sub is-here' : 'side-item is-sub'} aria-current={side.active && subOpen(sp.id) ? 'page' : undefined} title={`Open ${p.name}: ${sp.name}`} onClick={() => side.go(() => openSubPad(sp.id))}>
                  <span className="glyph" aria-hidden="true"><CatMark id={sp.category} /></span>
                  <span className="name">{sp.name}</span>
                  {p.countShown && sp.count > 0 && <span className="n" aria-hidden="true">{sp.count}</span>}
                </button>
              ))}
            </div>
          )}
        </div>
      )
    }
    const grouped = padSections(pads)
    return (
      <nav className="side-pads" aria-label="Pads">
        {/* The Inbox, then the pads under their types' headings: Projects, Lists, Habits
            (Kevin, 2026-12-27). A type with no pad in the list has no heading. */}
        {grouped.fixed.map(padRow)}
        {grouped.sections.map((g) => (
          <div key={g.type} className="side-type" role="group" aria-label={g.title}>
            <h3 aria-hidden="true">{g.title}</h3>
            {g.pads.map(padRow)}
          </div>
        ))}
        {hiddenCount > 0 && (
          <button type="button" className="side-item" aria-pressed={hiddenShown} title="Pads hidden from this list" onClick={() => setHiddenPadsShown(!hiddenShown)}>
            <span className="glyph" aria-hidden="true" />
            <span className="name">{hiddenLabel}</span>
          </button>
        )}
        <button type="button" className="side-item" aria-current={side.active && inEverything ? 'page' : undefined} title="All Items: every pad's lines on one screen, pad after pad" onClick={() => side.go(openEverything)}>
          <span className="glyph"><AllItemsIcon /></span>
          <span className="name">{ALL_ITEMS}</span>
        </button>
        <button type="button" className="side-item" aria-current={side.active && inArchive ? 'page' : undefined} title="The Archive: every archived line, the newest first" onClick={() => side.go(openArchive)}>
          <span className="glyph"><LineIcon icon="archive" /></span>
          <span className="name">Archive</span>
        </button>
        <button type="button" className="side-item add" title="New pad" onClick={() => setSheet({ mode: 'new' })}>
          <span className="glyph plus" aria-hidden="true">+</span>
          <span className="name">New pad</span>
        </button>
        {sheetDialog}
      </nav>
    )
  }

  // The pad's first row, where there is no sidebar.
  const open = inArchive || inEverything ? null : pads.find(isOpen)
  return (
    <div className="pad-head">
      {sub && <UpCrumb up={sub.up} />}
      <h2>{!inArchive && !inEverything && <CatMark id={sub ? sub.category : (open?.category ?? null)} />}<span className="name">{inArchive ? 'Archive' : inEverything ? ALL_ITEMS : sub ? sub.name : (open?.name ?? 'Pad')}</span></h2>
      {open && open.id !== null && !open.fixed && (
        <button type="button" className="tool edit" aria-label={`Rename, fold in or delete ${open.name}`} title="Rename, fold in or delete this pad" onClick={() => setSheet({ mode: 'edit', padId: open.id! })}>…</button>
      )}
      <span className="grow" />
      {/* The Archive has nothing to deal. */}
      {!inArchive && (
        <button type="button" className="tool" aria-label="Sort" title={inEverything ? "Sort every pad's lines: one line at a time. Left for later, right for today, up for done, down to come round again" : 'Sort this pad: one line at a time. Left for later, right for today, up for done, down to come round again'} onClick={inEverything ? () => cmdSortBegin({ kind: 'everything' }) : head?.onSort}>
          <SortIcon />
        </button>
      )}
      {/* The way back to the list of pads, last (Kevin, 2026-12-16: "Pads" with an arrow at the
          row's left before): an icon for all the pads. Search is the app's name, over this row. */}
      <button type="button" className="tool" aria-label="All pads" title="All pads: back to the list of pads" onClick={head?.onBack}>
        <AllPadsIcon />
      </button>
      {sheetDialog}
    </div>
  )
}
