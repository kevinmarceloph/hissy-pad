// Sort: the pad's top-level lines one card at a time. Swipe (or arrow keys, or the buttons)
// left for Later, right for Today (or the pad picked behind the cog beside each button:
// picking one sends the card there too), up for that right-hand pad crossed out, down to cycle it: to the bottom of the pad, to
// come round again. Skip leaves a card; Archive deletes it. The card is live: its
// text edits the real row, and its sub items are the pad itself, zoomed into the card's
// line (the store's zoom): the same rows, keys and toolbar as in the pad. Every
// send is one undo step; Back takes the last card back. The pad icon on the card leaves Sort
// for the pad, scrolled so the line is at the top.
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent } from 'react'
import { scopePad } from '@hissypad/core'
import { setSortSetting, slotWords, sortSettingLabel, sortSettings, useBoomerangDistance, useSortHour } from '@hissypad/state'
import { categoryPrefix, cmdPickCategory, cmdPickSlot, useLineCategory } from '@hissypad/state/hours'
import { HoursIcon, LineIcon, PadIcon } from '../app/icons'
import { markClass } from '../pad/CatMark'
import { cmdPickBoomerang, cmdSortMoveTo, dueWords } from '@hissypad/state'
import { showToast } from '../app/toast'
import { MOD } from '../platform/os'
import { Pad } from '../pad/Pad'
import { caretFromPoint, Styled } from '../pad/Row'
import { BarMenu, SelectionBar } from '../pad/SelectionBar'
import {
  cmdAppendAtEnd, cmdOpenHit, cmdSortSetText, loadSortTargets, openPad, padList, padName, placeList, setSortTarget, sortSessionBack, sortSessionCard, sortSessionProgress,
  sortSessionSend, sortSessionSendTo, sortSessionSendToNew, sortSessionStart, sortSummary, sortTarget, swipeDir, SWIPE_DISTANCE, usePad, useSort, zoomTo, type PlaceItem, type SortChoice, type SortDir, type SortSide,
} from '@hissypad/state'

const SWIPE = SWIPE_DISTANCE // px of travel that commits a swipe
const SLOP = 8   // px before a press becomes a drag

interface Ghost { key: number; text: string; dir: SortDir; dx: number; dy: number }

// A card's fields are one line each: the textarea only wraps. Return closes the field and a
// pasted line break becomes a space.
export const oneLine = (t: string) => t.replace(/\r?\n/g, ' ')

// A textarea as tall as its text, snapped to whole lines (a line is 25.5px, see CLAUDE.md).
// The card's line: its category in front of the text, as on a line of the pad. A press on it
// opens the category picker.
export function CardLine({ category, onCategory, children }: { category: ReturnType<typeof useLineCategory>; onCategory: () => void; children: React.ReactNode }) {
  return (
    <div className="sort-line">
      {category && (
        <button type="button" className={`category ${markClass(category)}`} title={category.label} aria-label={`Category: ${category.label}, change`} onClick={onCategory}>
          {category.icon || category.label}
        </button>
      )}
      {children}
    </div>
  )
}

// The card's own round buttons, floating at the bottom right like the pad toolbar's: hour,
// category, boomerang, move. Away while a sub item is edited or selected: the toolbar's
// floating buttons sit there then. The pad icon stays at the top of the card.
export function CardFab({ slot, due, onHour, onCategory, onBoomerang, places, onMove }: {
  slot: string | null | undefined
  due: string | null | undefined
  onHour: () => void
  onCategory: () => void
  onBoomerang: () => void
  places: PlaceItem[]
  onMove: (place: PlaceItem) => void
}) {
  const busy = usePad((s) => s.editing !== null || s.selection.length > 0)
  if (busy) return null
  return (
    <div className="fab card-fab">
      <button type="button" className="round" onClick={onHour} title="Put in an hour" aria-label={slot ? `Hour: ${slotWords(slot)}, change` : 'Put in an hour'}><HoursIcon /></button>
      <button type="button" className="round" onClick={onCategory} title="Give a category" aria-label="Give a category"><LineIcon icon="category" /></button>
      <button type="button" className="round" onClick={onBoomerang} title="Later: out of the pads until a later day" aria-label={due ? `Out until ${dueWords(due)}, change` : 'Later: send out until a later day'}><LineIcon icon="boomerang" /></button>
      {places.length > 0 && (
        <BarMenu className="fab-menu" buttonClass="round" name="Move to…" title="Move to another pad or a sub-pad" menuLabel="Move to pad" items={places.map((p) => ({ key: p.key, label: p.label, category: p.category, className: p.subId ? 'sub' : undefined, run: () => onMove(p) }))}>
          <LineIcon icon="move" />
        </BarMenu>
      )}
    </div>
  )
}

export function AutoText({ caret, ...props }: React.TextareaHTMLAttributes<HTMLTextAreaElement> & { caret?: number | 'end' }) {
  const ref = useRef<HTMLTextAreaElement>(null)
  useLayoutEffect(() => {
    const ta = ref.current
    if (!ta) return
    const lh = parseFloat(getComputedStyle(ta).lineHeight) || 24
    ta.style.height = 'auto'
    ta.style.height = `${Math.max(1, Math.round(ta.scrollHeight / lh)) * lh}px`
  })
  // `caret`: focus the field on mount with the caret there.
  useLayoutEffect(() => {
    const ta = ref.current
    if (caret === undefined || !ta) return
    ta.focus({ preventScroll: true })
    const at = caret === 'end' ? ta.value.length : Math.min(caret, ta.value.length)
    ta.setSelectionRange(at, at)
  }, [])
  return <textarea ref={ref} rows={1} {...props} />
}

// The card's text: drawn with its marks (**bold**, ==highlight==, links and the rest, as a
// line of the pad draws them) until it is pressed, then the field, with the caret where the
// press was. `blocked` says the press ended a swipe, which is not a press on the text.
export function CardText({ value, onChange, blocked }: { value: string; onChange: (text: string) => void; blocked: () => boolean }) {
  const [caret, setCaret] = useState<number | 'end' | null>(null)
  if (caret === null) {
    const open = (at: number | 'end') => { if (!blocked()) setCaret(at) }
    return (
      <div
        className="sort-text is-styled"
        role="textbox"
        tabIndex={0}
        aria-label="Line text"
        onClick={(e) => { if (!(e.target as HTMLElement).closest('a')) open(caretFromPoint(e.currentTarget, e.clientX, e.clientY)) }}
        onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); open('end') } }}
      >
        {value === '' ? <span className="placeholder">Empty line</span> : <Styled text={value} />}
      </div>
    )
  }
  return (
    <AutoText
      caret={caret}
      className="sort-text"
      value={value}
      onChange={(e) => onChange(oneLine(e.target.value))}
      onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); e.currentTarget.blur() } }}
      onBlur={() => setCaret(null)}
      aria-label="Line text"
      placeholder="Empty line"
    />
  )
}

// `paused`: something else has the store's zoom (the new item's card is open over Sort), so
// the card draws no sub items and leaves the zoom alone until it is back.
export function Sort({ onClose, paused = false }: { onClose: () => void; paused?: boolean }) {
  const all = usePad((s) => s.all)
  const padId = usePad((s) => s.padId)
  const zoomId = usePad((s) => s.zoomId)
  // The pad being sorted. The store's own `rows` is what is under the card while it is zoomed into.
  const rows = useMemo(() => scopePad(all, padId), [all, padId])
  const choice = useSort()
  const pads = useMemo(() => padList(all).filter((p) => p.fixed !== 'Today'), [all])
  const [session, setSession] = useState(() => sortSessionStart())
  const [drag, setDrag] = useState<{ dx: number; dy: number } | null>(null)
  const [ghost, setGhost] = useState<Ghost | null>(null)
  const [naming, setNaming] = useState<{ side: SortSide; text: string } | null>(null)
  // The last press was a swipe: the click that follows it is not a press on the card's text.
  const swiped = useRef(false)
  const press = useRef<{ x: number; y: number; pointer: number; inFocusedField: boolean; dragging: boolean } | null>(null)

  useEffect(() => { void loadSortTargets() }, [])

  const { queue, sent } = session
  const { id } = sortSessionCard(session, rows)
  const row = id ? rows[id]! : null
  const category = useLineCategory(row?.category)

  // The card on screen is zoomed into, so the pad's rows and toolbar edit what is under it.
  // A send or Back leaves the zoom (state/sort.ts); the next card takes it here.
  useEffect(() => {
    if (!paused && id && zoomId !== id) zoomTo(id)
  }, [id, zoomId, paused])
  useEffect(() => () => {
    if (usePad.getState().zoomId !== null) zoomTo(null)
  }, [])
  // The sides' settings (the day on the left, the hour on the right): the targets follow them.
  useSortHour((s) => s.hour)
  useBoomerangDistance((s) => s.days)
  const left = sortTarget(all, 'left', choice.left)
  const right = sortTarget(all, 'right', choice.right)
  const progress = sortSessionProgress(session, rows)

  // Every way a card leaves goes through here; `next` is what the session becomes.
  function leave(dir: SortDir, next: typeof session, from = { dx: 0, dy: 0 }) {
    if (next === session) return
    if (row) setGhost({ key: Date.now(), text: row.text, dir, ...from })
    setSession(next)
    setDrag(null)
  }

  function send(dir: SortDir, from = { dx: 0, dy: 0 }) {
    if (!id || !row) return
    leave(dir, sortSessionSend(session, dir), from)
  }

  // Picking a side's pad sends the card there; with no card left it only sets the pad.
  function pick(side: SortSide, next: SortChoice) {
    if (id) leave(side, sortSessionSendTo(session, side, next))
    else setSortTarget(next, side)
  }

  function back() {
    const next = sortSessionBack(session)
    if (next === session) return
    setSession(next)
    setGhost(null)
  }

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      const t = e.target as HTMLElement | null
      if (t?.closest?.('dialog')) return // the hour picker has its own keys
      // The card's sub items are the pad's rows: a key they took (Escape out of a selection,
      // the arrows through one) is not a key for the cards.
      if (e.defaultPrevented) return
      const inField = !!t?.closest?.('textarea, input, select')
      if (e.key === 'Escape') {
        if (inField) t!.blur()
        else onClose()
        return
      }
      if (inField || e.altKey || usePad.getState().selection.length > 0) return
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); back(); return }
      if (e.metaKey || e.ctrlKey) return
      const dir: SortDir | null = e.key === 'ArrowLeft' ? 'left' : e.key === 'ArrowRight' ? 'right' : e.key === 'ArrowUp' ? 'up' : e.key === 'ArrowDown' || e.key.toLowerCase() === 'c' ? 'cycle' : e.key.toLowerCase() === 's' ? 'skip' : e.key.toLowerCase() === 'a' ? 'archive' : null
      if (dir) { e.preventDefault(); send(dir) }
      else if (e.key === 'Backspace') { e.preventDefault(); back() }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  // ---- the swipe -------------------------------------------------------------------

  function onPointerDown(e: PointerEvent<HTMLElement>) {
    if (e.button !== 0) return
    const t = e.target as HTMLElement
    if (t.closest('button, select')) return
    // A press inside the field being typed in is text selection, not a swipe.
    const inFocusedField = !!t.closest('textarea, input') && document.activeElement === t
    swiped.current = false
    press.current = { x: e.clientX, y: e.clientY, pointer: e.pointerId, inFocusedField, dragging: false }
  }

  function onPointerMove(e: PointerEvent<HTMLElement>) {
    const p = press.current
    if (!p || p.pointer !== e.pointerId || p.inFocusedField) return
    const dx = e.clientX - p.x
    const dy = e.clientY - p.y
    if (!p.dragging) {
      if (Math.hypot(dx, dy) < SLOP) return
      p.dragging = true
      try { e.currentTarget.setPointerCapture(e.pointerId) } catch { /* pointer already gone */ }
      ;(document.activeElement as HTMLElement | null)?.blur?.()
      window.getSelection()?.removeAllRanges()
    }
    setDrag({ dx, dy })
  }

  function onPointerUp(e: PointerEvent<HTMLElement>) {
    const p = press.current
    press.current = null
    if (!p || !p.dragging) return
    swiped.current = true
    const dx = e.clientX - p.x
    const dy = e.clientY - p.y
    const dir = swipeDir(dx, dy)
    if (dir) send(dir, { dx, dy })
    else setDrag(null)
  }

  function onPointerCancel() {
    press.current = null
    setDrag(null)
  }

  const leaning = drag ? swipeDir(drag.dx, drag.dy) : null
  const pull = (dir: SortDir) => {
    if (!drag) return 0
    const vy = dir === 'up' ? -drag.dy : drag.dy
    const v = dir === 'left' ? -drag.dx : dir === 'right' ? drag.dx : vy > Math.abs(drag.dx) ? vy : 0
    return Math.max(0, Math.min(1, v / SWIPE))
  }
  const cardStyle: CSSProperties | undefined = drag
    ? { transform: `translate(${drag.dx}px, ${drag.dy}px) rotate(${(drag.dx * 0.04).toFixed(2)}deg)`, transition: 'none' }
    : undefined
  const upLabel = `${right.name}, done`

  function createTarget() {
    if (naming === null || !naming.text.trim()) return
    if (id) leave(naming.side, sortSessionSendToNew(session, naming.side, naming.text))
    else sortSessionSendToNew(session, naming.side, naming.text)
    setNaming(null)
  }

  // A side's setting, on a button over the side's own (Kevin, 2026-11-30; a cog beside it
  // before): the day a card is out until on the left, the hour it is put in on the right,
  // or "Pad". Its menu sets it, or picks a pad for the side; picking a pad sends the card
  // on screen there.
  function gear(side: SortSide) {
    const target = side === 'left' ? left : right
    const def = sortTarget(all, side, null)
    // Every pad and sub-pad ("Pad → Sub-pad").
    const places = placeList(all).filter((p) => p.key !== 'main')
    const name = side === 'left' ? 'Pad for a left swipe' : 'Pad for a right or up swipe'
    const setting = sortSettingLabel(target)
    return (
      <label className="sort-gear" title={`${side === 'left' ? 'Left' : 'Right'} goes to ${target.name}${target.act === 'pad' ? '' : `: ${setting}`}. Press to change it`}>
        <span className="sort-setting">{setting}</span>
        <select
          value={choice[side] === 'main' ? 'main' : target.isDefault ? (sortSettings(side).find((o) => o.on)?.key ?? '') : (target.subId ?? target.padId ?? '')}
          onChange={(e) => {
            const v = e.target.value
            if (v === '__new') setNaming({ side, text: '' })
            else if (v.startsWith('d:') || v.startsWith('h:')) setSortSetting(side, v)
            else pick(side, v === '' ? null : v)
            e.target.blur()
          }}
          aria-label={name}
        >
          <optgroup label={def.name}>
            {!sortSettings(side).some((o) => o.on) && <option value="">{def.name}: {sortSettingLabel(def)}</option>}
            {sortSettings(side).map((o) => <option key={o.key} value={o.key}>{def.name}: {o.label}</option>)}
          </optgroup>
          <optgroup label="A pad">
            <option value="main">{padName(all, null)}</option>
            {places.map((p) => <option key={p.key} value={p.key}>{categoryPrefix(p.category)}{p.label}</option>)}
            <option value="__new">New pad…</option>
          </optgroup>
        </select>
      </label>
    )
  }

  function namingForm() {
    if (naming === null) return null
    return (
      <form className="sort-target" onSubmit={(e) => { e.preventDefault(); createTarget() }}>
        <span>{naming.side === 'left' ? (id ? '← Send left to' : '← Left goes to') : (id ? 'Send right to →' : 'Right goes to →')}</span>
        <input
          autoFocus
          value={naming.text}
          onChange={(e) => setNaming({ ...naming, text: e.target.value })}
          onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); setNaming(null) } }}
          placeholder="Name the new pad"
          aria-label="Name for the new pad"
        />
        <button type="submit" disabled={!naming.text.trim()}>Create</button>
        <button type="button" onClick={() => setNaming(null)}>Cancel</button>
      </form>
    )
  }

  return (
    <>
    <section className="sort" aria-labelledby="sort-title">
      <header className="sort-head">
        <div>
          {/* No pad tabs in Sort: the pad to sort is picked here, in the title. */}
          <h2 id="sort-title">
            Sort{' '}
            <select
              className="sort-pad"
              value={padId ?? ''}
              onChange={(e) => { openPad(e.target.value === '' ? null : e.target.value); e.target.blur() }}
              aria-label="Pad to sort"
            >
              {/* Each pad with its open top-level lines: the cards Sort would deal. */}
              {pads.map((p) => <option key={p.id ?? ''} value={p.id ?? ''}>{categoryPrefix(p.category)}{p.name} ({p.count})</option>)}
              {!pads.some((p) => p.id === padId) && <option value={padId ?? ''}>{padName(all, padId)}</option>}
            </select>
          </h2>
          <p>{id ? `${progress.left} to go. Swipe the card, or use the arrow keys.` : 'One line at a time: later, today, already done, or round again.'}</p>
        </div>
      </header>

      <div className="sort-stage">
        {ghost && (
          <div
            key={ghost.key}
            className={`sort-card is-ghost to-${ghost.dir}`}
            style={{ '--dx': `${ghost.dx}px`, '--dy': `${ghost.dy}px` } as CSSProperties}
            aria-hidden="true"
            onAnimationEnd={() => setGhost(null)}
          >
            <div className="sort-text"><Styled text={ghost.text} /></div>
          </div>
        )}
        {id && row ? (
          <article
            key={id}
            className={['sort-card', drag && 'is-dragging', leaning && `leans-${leaning}`].filter(Boolean).join(' ')}
            style={cardStyle}
            aria-label={`Card ${progress.at} of ${progress.total}`}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={onPointerCancel}
          >
            <span className="stamp stamp-left" style={{ opacity: pull('left') }} aria-hidden="true">{left.name}</span>
            <span className="stamp stamp-right" style={{ opacity: pull('right') }} aria-hidden="true">{right.name}</span>
            <span className="stamp stamp-up" style={{ opacity: pull('up') }} aria-hidden="true">Done</span>
            <span className="stamp stamp-down" style={{ opacity: pull('cycle') }} aria-hidden="true">Cycle</span>
            <div className="sort-top">
              <p className="sort-count">{progress.at} of {progress.total}</p>
              {row.slot && <span className="slot" title="The hour this line is in">{slotWords(row.slot)}</span>}
              <button type="button" className="sort-hour" onClick={() => { if (cmdOpenHit(id)) onClose() }} title="See it in the pad" aria-label="See it in the pad"><PadIcon /></button>
            </div>
            <CardLine category={category} onCategory={() => cmdPickCategory([id])}>
              <CardText key={id} value={row.text} onChange={(text) => cmdSortSetText(id, text)} blocked={() => swiped.current} />
            </CardLine>
            <div className="create-subs">
              {!paused && zoomId === id && <Pad embedded undo={false} />}
              <button type="button" className="create-add" onClick={() => { if (usePad.getState().zoomId !== id) zoomTo(id); cmdAppendAtEnd() }}>Add a sub item</button>
            </div>
          </article>
        ) : (
          <div className="sort-empty" role="status">
            {queue.length === 0 ? (
              <p>Nothing to sort in this pad.</p>
            ) : (
              <>
                <p>All sorted.</p>
                <p className="tally">{sortSummary(session)}</p>
              </>
            )}
          </div>
        )}
      </div>

      {/* Each side: its setting over its button, both one row high; up over down between them. */}
      <div className="sort-actions">
        <div className="sort-updown">
          {gear('left')}
          <button type="button" className="sort-side" onClick={() => send('left')} disabled={!id} aria-label={`Left: ${left.name}`}><kbd>←</kbd> {left.name}</button>
        </div>
        <div className="sort-updown">
          <button type="button" onClick={() => send('up')} disabled={!id} aria-label={`Up: ${upLabel}`}><kbd>↑</kbd> Done</button>
          <button type="button" onClick={() => send('cycle')} disabled={!id} aria-label="Down: cycle" title="Move it to the bottom of the pad and see it again at the end"><kbd>↓</kbd> Cycle</button>
        </div>
        <div className="sort-updown">
          {gear('right')}
          <button type="button" className="sort-side" onClick={() => send('right')} disabled={!id} aria-label={`Right: ${right.name}`}>{right.name} <kbd>→</kbd></button>
        </div>
      </div>
      <div className="sort-minor">
        <button type="button" onClick={back} disabled={sent.length === 0}>Back</button>
        <button type="button" onClick={() => send('skip')} disabled={!id}>Skip <kbd>S</kbd></button>
        <button type="button" onClick={() => send('archive')} disabled={!id} title="Delete it: the Archive keeps it">Archive <kbd>A</kbd></button>
      </div>
      {naming && <div className="sort-targets">{namingForm()}</div>}
    </section>
    {/* The pad's toolbar, for the sub item being typed or the ones selected. */}
    {!paused && id && row && (
      <CardFab
        slot={row.slot}
        due={row.due}
        onHour={() => cmdPickSlot([id])}
        onCategory={() => cmdPickCategory([id])}
        onBoomerang={() => cmdPickBoomerang([id])}
        places={placeList(all).filter((p) => p.subId !== null || p.padId !== padId)}
        onMove={(p) => { if (cmdSortMoveTo(id, p)) showToast(`Moved to “${p.label}”. ${MOD}+Z undoes it.`) }}
      />
    )}
    {!paused && <SelectionBar />}
    </>
  )
}
