import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactElement } from 'react'
import { createPortal } from 'react-dom'
import { archiveShown, openArchive, cmdDeletePad, cmdMovePad, cmdNewPad, cmdPadToLine, cmdRenamePad, cmdSetPadCount, cmdSetPadHidden, hiddenPadCount, jumpList, setHiddenPadsShown, useHiddenPads, isPadItemOpen, openPad, openPadItem, openSubPad, padKey, tabList, padTopLines, placeList, subName, usePad, type FixedTab, type PadItem } from '@hissypad/state'
import { categoryPrefix } from '@hissypad/state/hours'
import { CatMark } from '../pad/CatMark'
import { LookFields } from './LookFields'
import { showToast } from '../app/toast'
import { MOD } from '../platform/os'
import { HoursIcon, LineIcon, SearchIcon, SortIcon } from '../app/icons'

// The fixed pads' icons: Today is the day (Hours' clock), Inbox is what is still to sort,
// Later the lines with a reminder.
const LaterIcon = () => <LineIcon icon="boomerang" />
const FIXED_ICON: Record<FixedTab, () => ReactElement> = { Today: HoursIcon, Inbox: SortIcon, Later: LaterIcon }


type Sheet = { mode: 'new' } | { mode: 'edit'; padId: string }

// The pads as a row of tabs under the title. Today and Inbox are always first, each
// with its icon, and cannot be renamed, moved or deleted; clicking the open tab of any
// other pad opens its name, place and delete.
//
// `side`: the Mac app's sidebar draws them as a list down the page instead, every pad with
// its sub-pads under it. `active` is whether the Pad mode is what is on screen (the open
// pad is only marked then), and `go` runs an opening from any mode and ends in the pad.
export type SidePads = { active: boolean; go: (open: () => void) => void }

// `onSort` opens Sort on the open pad: its button is at the right, before the Archive's.
// `onSearch` opens Search: its button is the first at the right (Kevin, 2026-12-09: the top
// bar had it).
export function PadTabs({ side, onSort, onSearch }: { side?: SidePads; onSort?: () => void; onSearch?: () => void } = {}) {
  const all = usePad((s) => s.all)
  const padId = usePad((s) => s.padId)
  const dayId = usePad((s) => s.dayId)
  // Today is a view, not a pad: which tab is open goes by the day on screen first.
  // The Archive stands where the pad does: no pad's tab is the open one then.
  const inArchive = usePad(archiveShown)
  const later = usePad((s) => s.later)
  const isOpen = (p: PadItem) => !inArchive && isPadItemOpen(p, { padId, dayId, later })
  // The day's key is in the list's count, so the list follows the day too.
  // The hidden pads are left out until the list's "Hidden pads" entry shows them.
  const hiddenShown = useHiddenPads((h) => h.shown)
  const hiddenCount = useMemo(() => hiddenPadCount(all), [all])
  const pads = useMemo(() => tabList(all, hiddenShown, padId), [all, dayId, hiddenShown, padId])
  const dialog = useRef<HTMLDialogElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const [sheet, setSheet] = useState<Sheet | null>(null)
  const [name, setName] = useState('')
  const [confirming, setConfirming] = useState(false)
  const [into, setInto] = useState('')
  // The sub-pad menu of one tab: which pad, and where its chevron is on screen.
  const [subs, setSubs] = useState<{ key: string; left: number; top: number } | null>(null)
  // The list of every pad and sub-pad at the right end, for when the tabs run past the edge.
  const [jump, setJump] = useState<{ right: number; top: number } | null>(null)
  const tablist = useRef<HTMLDivElement>(null)
  const places = useMemo(() => placeList(all), [all])
  const jumps = useMemo(() => jumpList(all, hiddenShown, padId), [all, hiddenShown, padId])
  const hiddenLabel = hiddenShown ? 'Hide the hidden pads' : `Hidden pads (${hiddenCount})`

  useEffect(() => {
    if (!sheet) return
    setName(sheet.mode === 'edit' ? (all[sheet.padId]?.text ?? '') : '')
    setConfirming(false)
    setInto('')
    dialog.current?.showModal()
    input.current?.focus()
    input.current?.select()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sheet])

  function pick(p: PadItem) {
    if (isOpen(p)) {
      if (p.id !== null && !p.fixed) setSheet({ mode: 'edit', padId: p.id })
      return
    }
    openPadItem(p)
  }

  function submit(e: FormEvent) {
    e.preventDefault()
    if (!sheet) return
    if (sheet.mode === 'new') {
      if (side) side.go(() => cmdNewPad(name))
      else cmdNewPad(name)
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

  useEffect(() => {
    if (!subs && !jump) return
    const shut = () => { setSubs(null); setJump(null) }
    const close = (e: Event) => {
      if (!(e.target as HTMLElement).closest?.('.pads .subs, .pads .jump, .sub-menu')) shut()
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') shut()
    }
    const gone = (e: Event) => {
      // Scrolling inside the open list itself keeps it open.
      if (!(e.target instanceof Element && e.target.closest('.sub-menu'))) shut()
    }
    document.addEventListener('pointerdown', close)
    window.addEventListener('keydown', onKey)
    window.addEventListener('resize', gone)
    window.addEventListener('scroll', gone, true)
    return () => {
      document.removeEventListener('pointerdown', close)
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('resize', gone)
      window.removeEventListener('scroll', gone, true)
    }
  }, [subs, jump])

  // The open tab stays in view when the row is wider than the page.
  useEffect(() => {
    const list = tablist.current
    const tab = list?.querySelector<HTMLElement>("[role='tab'][aria-selected='true']")
    if (!list || !tab) return
    const l = tab.offsetLeft - list.offsetLeft
    if (l < list.scrollLeft) list.scrollLeft = l - 8
    else if (l + tab.offsetWidth > list.scrollLeft + list.clientWidth) list.scrollLeft = l + tab.offsetWidth - list.clientWidth + 8
  }, [padId, pads.length, inArchive])

  // A mouse wheel has no sideways: over the tabs, its up and down scroll them left and right.
  useEffect(() => {
    const list = tablist.current
    if (!list) return
    const wheel = (e: WheelEvent) => {
      if (Math.abs(e.deltaY) <= Math.abs(e.deltaX) || list.scrollWidth <= list.clientWidth) return
      e.preventDefault()
      list.scrollLeft += e.deltaY
    }
    list.addEventListener('wheel', wheel, { passive: false })
    return () => list.removeEventListener('wheel', wheel)
  }, [])

  function toggleJump(el: HTMLElement) {
    if (jump) return setJump(null)
    setSubs(null)
    const r = el.getBoundingClientRect()
    setJump({ right: Math.max(8, window.innerWidth - r.right), top: r.bottom + 4 })
  }

  function toggleSubs(key: string, el: HTMLElement) {
    setJump(null)
    if (subs?.key === key) return setSubs(null)
    const r = el.getBoundingClientRect()
    const half = 96
    setSubs({ key, left: Math.min(Math.max(r.left + r.width / 2, half + 8), window.innerWidth - half - 8), top: r.bottom + 4 })
  }

  const lines = sheet?.mode === 'edit' ? padTopLines(all, sheet.padId) : 0

  const sheetDialog = (
      <dialog ref={dialog} className="import pad-sheet" aria-labelledby="pad-title" onClose={() => setSheet(null)}>
        <form onSubmit={submit}>
          <h2 id="pad-title">{sheet?.mode === 'new' ? 'New pad' : 'This pad'}</h2>
          <label className="field">
            <span>Name</span>
            <input ref={input} value={name} onChange={(e) => setName(e.target.value)} placeholder={sheet?.mode === 'new' ? 'Work, Ideas, a trip…' : ''} aria-label="Pad name" />
          </label>
          {sheet?.mode === 'edit' && (() => {
            const i = pads.findIndex((p) => p.id === sheet.padId)
            const first = pads.findIndex((p) => !p.fixed && p.id !== null)
            return (
              <div className="field order">
                <span>Place among the pads</span>
                <div>
                  <button type="button" onClick={() => cmdMovePad(sheet.padId, -1)} disabled={i <= first} aria-label={side ? 'Move pad up' : 'Move pad left'}>{side ? '↑ Move up' : '← Move left'}</button>
                  <button type="button" onClick={() => cmdMovePad(sheet.padId, 1)} disabled={i < 0 || i >= pads.length - 1} aria-label={side ? 'Move pad down' : 'Move pad right'}>{side ? 'Move down ↓' : 'Move right →'}</button>
                </div>
              </div>
            )
          })()}
          {sheet?.mode === 'edit' && <LookFields id={sheet.padId} label="Icon and color, for this pad's lines in an hour or a day" />}
          {sheet?.mode === 'edit' && pads.find((p) => p.id === sheet.padId)?.subs.map((sp) => <LookFields key={sp.id} id={sp.id} label={`Sub-pad: ${sp.name}`} />)}
          {sheet?.mode === 'edit' && (
            <label className="field check-field">
              <input type="checkbox" checked={all[sheet.padId]?.countHidden !== true} onChange={(e) => cmdSetPadCount(sheet.padId, e.target.checked)} />
              <span>Show the count of open lines {side ? 'beside this pad' : 'on this tab'}</span>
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
    return (
      <nav className="side-pads" aria-label="Pads">
        {pads.map((p) => {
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
                    <button key={sp.id} type="button" className="side-item is-sub" title={`${p.name}: ${sp.name}`} onClick={() => side.go(() => { openPad(p.id); openSubPad(sp.id) })}>
                      <span className="glyph" aria-hidden="true"><CatMark id={sp.category} /></span>
                      <span className="name">{sp.name}</span>
                      {p.countShown && sp.count > 0 && <span className="n" aria-hidden="true">{sp.count}</span>}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )
        })}
        {hiddenCount > 0 && (
          <button type="button" className="side-item" aria-pressed={hiddenShown} title="Pads hidden from this list" onClick={() => setHiddenPadsShown(!hiddenShown)}>
            <span className="glyph" aria-hidden="true" />
            <span className="name">{hiddenLabel}</span>
          </button>
        )}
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

  return (
    <nav className="pads" aria-label="Pads">
      <div role="tablist" aria-label="Pads" ref={tablist}>
        {pads.map((p) => {
          const key = padKey(p)
          const Glyph = p.fixed ? FIXED_ICON[p.fixed] : null
          const showCounts = p.countShown
          return (
            <span key={key} className={p.fixed ? 'pad-tab fixed' : 'pad-tab'}>
              <button
                type="button"
                role="tab"
                aria-selected={isOpen(p)}
                title={(isOpen(p) && p.id !== null && !p.fixed ? 'Rename, fold in or delete this pad' : `Open ${p.name}`) + (p.count > 0 ? `: ${p.count} open ${p.count === 1 ? 'line' : 'lines'}` : '')}
                onClick={() => pick(p)}
              >
                {Glyph && <span className="glyph"><Glyph /></span>}
                <CatMark id={p.category} /><span className="name">{p.name}</span>
                {showCounts && p.count > 0 && <span className="n" aria-hidden="true"> {p.count}</span>}
              </button>
              {p.subs.length > 0 && (
                <button
                  type="button"
                  className="subs"
                  aria-label={`Sub-pads of ${p.name}`}
                  aria-haspopup="menu"
                  aria-expanded={subs?.key === key}
                  title={`Jump to a sub-pad of ${p.name}`}
                  onClick={(e) => toggleSubs(key, e.currentTarget)}
                />
              )}
              {subs?.key === key && createPortal(
                <div className="bar moveto-menu sub-menu" role="menu" aria-label={`Sub-pads of ${p.name}`} style={{ left: subs.left, top: subs.top }}>
                  {p.subs.map((sp) => (
                    <button key={sp.id} type="button" role="menuitem" title={sp.name} onClick={() => { setSubs(null); openSubPad(sp.id) }}>
                      <CatMark id={sp.category} />{sp.name}{showCounts && sp.count > 0 && <span className="n" aria-hidden="true"> {sp.count}</span>}
                    </button>
                  ))}
                </div>,
                document.body,
              )}
            </span>
          )
        })}
        {/* After the last tab, scrolling with them (Kevin, 2026-12-01: not pinned). */}
        <button type="button" className="add" aria-label="New pad" title="New pad" onClick={() => setSheet({ mode: 'new' })}>+</button>
      </div>
      {/* Sort, the open pad one line at a time (Kevin, 2026-12-04: a mode with a pad of its
          own until then). The Archive has nothing to deal. */}
      {onSearch && (
        <button type="button" className="archive-tab" aria-label="Search" title={`Find a line in any pad or in the Archive (${MOD}+K)`} onClick={onSearch}>
          <SearchIcon />
        </button>
      )}
      {onSort && (
        <button type="button" className="archive-tab" aria-label="Sort" disabled={inArchive} title="Sort this pad: one line at a time. Left for later, right for today, up for done, down to come round again" onClick={onSort}>
          <SortIcon />
        </button>
      )}
      {/* The Archive, beside the list of pads at the right: every archived line, in place of
          the pad (Kevin, 2026-12-01). */}
      <button type="button" className="archive-tab" aria-label="Open the Archive" aria-pressed={inArchive} title="The Archive: every archived line, the newest first" onClick={() => openArchive()}>
        <LineIcon icon="archive" />
      </button>
      <button
        type="button"
        className="jump"
        aria-label="Jump to a pad"
        aria-haspopup="menu"
        aria-expanded={jump !== null}
        title="Jump to any pad or sub-pad"
        onClick={(e) => toggleJump(e.currentTarget)}
      />
      {jump && createPortal(
        <div className="bar moveto-menu sub-menu jump-menu" role="menu" aria-label="Every pad" style={{ right: jump.right, top: jump.top }}>
          {jumps.map((p) => {
            const here = p.subId === null && p.padId === padId
            return (
              <button
                key={p.key}
                type="button"
                role="menuitem"
                className={p.subId ? 'is-sub' : undefined}
                aria-current={here ? 'page' : undefined}
                title={p.label}
                onClick={() => { setJump(null); if (p.subId) openSubPad(p.subId); else openPad(p.padId) }}
              >
                <CatMark id={p.category} />{p.subId ? subName(all[p.subId]?.text ?? '') : p.label}{p.count > 0 && <span className="n" aria-hidden="true"> {p.count}</span>}
              </button>
            )
          })}
          {hiddenCount > 0 && (
            <button type="button" role="menuitem" aria-pressed={hiddenShown} title="Pads hidden from this list" onClick={() => setHiddenPadsShown(!hiddenShown)}>{hiddenLabel}</button>
          )}
          <button type="button" role="menuitem" className="new" onClick={() => { setJump(null); setSheet({ mode: 'new' }) }}>
            <span className="plus" aria-hidden="true">+</span>New pad…
          </button>
        </div>,
        document.body,
      )}
      {sheetDialog}
    </nav>
  )
}
