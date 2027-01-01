// Sort: the open pad's top-level lines one card at a time (opened from the button beside the
// pads'; Close, Escape or the Pad mode's button goes back to the pad). Swipe (or arrow keys, or the buttons)
// left for Later, right for Today (or the pad picked behind the cog beside each button:
// picking one sends the card there too), up for that right-hand pad crossed out, down to cycle it: to the bottom of the pad, to
// come round again. Skip leaves a card; Archive deletes it. The card is live: its
// text edits the real row, and its sub items are the pad itself, zoomed into the card's
// line (the store's zoom): the same rows, keys and toolbar as in the pad. Every
// send is one undo step; Back takes the last card back. The pad icon on the card leaves Sort
// for the pad, scrolled so the line is at the top.
import { syncEnabled } from '../app/Account'
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent } from 'react'
import { cmdSortSource, sortMixing, sortSourceChoices, sortSourceName, toggleSourcePad, useSortSource, EVERYWHERE, type SortSource } from '@hissypad/state'
import { cmdPickSortSetting, cmdTake, sortCanTake, sortCardUnder, sortTaking, TAKE, sortRows, sortScope, sortScopeName, slotWords, sortSettingLabel, useBoomerangDistance, useSortSlot } from '@hissypad/state'
import { cmdPickSlot, useLineCategory, useLook } from '@hissypad/state/hours'
import { CrossIcon, HoursIcon, LineIcon, PadIcon } from '../app/icons'
import { markClass } from '../pad/CatMark'
import { cmdFocus, cmdPickBoomerang, cmdSortMoveTo, focusShown } from '@hissypad/state'
import { showToast } from '../app/toast'
import { MOD } from '../platform/os'
import { Pad } from '../pad/Pad'
import { caretFromPoint, Styled } from '../pad/Row'
import { SelectionBar } from '../pad/SelectionBar'
import { CardFab } from '../pad/CardFab'
import {
  cmdAppendAtEnd, cmdOpenHit, cmdSortSetText, loadSortTargets, moveFace, placeList, sortSessionBack, sortSessionCard, sortSessionInto, sortSessionOut, sortSubCount, sortOuterName, sortSessionProgress,
  sortSessionSend, sortSessionStart, sortSummary, sortTarget, swipeDir, SWIPE_DISTANCE, usePad, useSort, zoomTo, type SortDir, type SortSide,
} from '@hissypad/state'

const SWIPE = SWIPE_DISTANCE // px of travel that commits a swipe
const SLOP = 8   // px before a press becomes a drag

interface Ghost { key: number; text: string; dir: SortDir; dx: number; dy: number }

// A card's fields are one line each: the textarea only wraps. Return closes the field and a
// pasted line break becomes a space.
export const oneLine = (t: string) => t.replace(/\r?\n/g, ' ')

// A textarea as tall as its text, snapped to whole lines (a line is 25.5px, see CLAUDE.md).
// The card's line: its pad's icon in front of the text, as on a line of the pad.
// `onSub`: the small button at the right of the line that adds a sub item (the toolbar's own
// icon; Kevin, 2026-12-01: in place of the "Add a sub item" row, so a card with none is short).
export function CardLine({ category, onSub, children }: { category: ReturnType<typeof useLineCategory>; onSub?: () => void; children: React.ReactNode }) {
  return (
    <div className="sort-line">
      {category && (
        <span className={`category ${markClass(category)}`} title={category.label} role="img" aria-label={category.label}>
          {category.icon || category.label}
        </span>
      )}
      {children}
      {onSub && <button type="button" className="card-sub" title="Add a sub item" aria-label="Add a sub item" onClick={onSub}><LineIcon icon="addChild" /></button>}
    </div>
  )
}

export function AutoText({ caret, ...props }: React.TextareaHTMLAttributes<HTMLTextAreaElement> & { caret?: number | 'end' }) {
  const ref = useRef<HTMLTextAreaElement>(null)
  const fit = () => {
    const ta = ref.current
    if (!ta) return
    const lh = parseFloat(getComputedStyle(ta).lineHeight) || 24
    ta.style.height = 'auto'
    ta.style.height = `${Math.max(1, Math.round(ta.scrollHeight / lh)) * lh}px`
  }
  useLayoutEffect(fit)
  // Words that are there before the field has its width (a card opened on a line that
  // exists, inside a dialog not yet shown) wrap at every letter: fit again when it has one.
  useEffect(() => {
    const ta = ref.current
    if (!ta || typeof ResizeObserver === 'undefined') return
    let width = ta.clientWidth
    const seen = new ResizeObserver(() => {
      if (ta.clientWidth === width) return
      width = ta.clientWidth
      fit()
    })
    seen.observe(ta)
    return () => seen.disconnect()
  }, [])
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

// `paused`: something else has the store's zoom (the new item's card is open over Sort, or
// the card's line is focused: its full-screen button), so
// the card draws no sub items and leaves the zoom alone until it is back.
export function Sort({ onClose, paused = false }: { onClose: () => void; paused?: boolean }) {
  const all = usePad((s) => s.all)
  const padId = usePad((s) => s.padId)
  const zoomId = usePad((s) => s.zoomId)
  const hasSubs = usePad((s) => s.zoomId !== null && Object.keys(s.rows).length > 0)
  // The pad being sorted. The store's own `rows` is what is under the card while it is zoomed into.
  // (Or today's lines, or one of Later's groups: what Sort was opened on, sortScope.)
  const rows = useMemo(() => sortRows({ all, padId }), [all, padId])
  const choice = useSort()
  const [session, setSession] = useState(() => sortSessionStart())
  const [drag, setDrag] = useState<{ dx: number; dy: number } | null>(null)
  const [ghost, setGhost] = useState<Ghost | null>(null)
  // The last press was a swipe: the click that follows it is not a press on the card's text.
  const swiped = useRef(false)
  const press = useRef<{ x: number; y: number; pointer: number; inFocusedField: boolean; dragging: boolean } | null>(null)

  // The Sort view of the nav (Kevin, 2026-12-31): it deals its own source, lines of every pad
  // or of the pads ticked, in order or at random, and has no pad to go back to.
  const mixing = sortMixing()
  const source = useSortSource()
  const sourceDialog = useRef<HTMLDialogElement>(null)
  // The source dealt from the start: as it was changed, or again as it is (another shuffle).
  function deal(next?: SortSource) {
    cmdSortSource(next)
    setSession(sortSessionStart())
    setGhost(null)
    setDrag(null)
  }
  // The targets and the source are the device's, read as Sort opens. A source that was not
  // in hand yet (a reload on the view) is dealt once it is.
  useEffect(() => {
    let here = true
    void loadSortTargets().then((changed) => { if (here && changed && sortMixing()) deal() })
    return () => { here = false }
  }, [])

  const { queue, sent } = session
  const { id } = sortSessionCard(session, rows)
  const row = id ? rows[id]! : null
  const category = useLook(row?.id)

  // The card on screen is zoomed into, so the pad's rows and toolbar edit what is under it.
  // A send or Back leaves the zoom (state/sort.ts); the next card takes it here.
  useEffect(() => {
    if (!paused && id && zoomId !== id) zoomTo(id)
  }, [id, zoomId, paused])
  useEffect(() => () => {
    if (usePad.getState().zoomId !== null && !focusShown()) zoomTo(null)
  }, [])
  // The sides' settings (the day on the left, the hour on the right): the targets follow them.
  useSortSlot((s) => s.slot)
  useBoomerangDistance((s) => s.days)
  const left = sortTarget(all, 'left', choice.left)
  const right = sortTarget(all, 'right', choice.right)
  // Each way's icon: a boomerang for Later, a clock for today, the pad icon for a pad.
  const sideIcon = (act: typeof left.act) => <span className="sort-icon">{act === 'boomerang' ? <LineIcon icon="boomerang" /> : act === 'today' ? <HoursIcon /> : <PadIcon />}</span>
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

  // Take 5 (Kevin, 2026-12-23): five of the pad's lines at random, dealt in place of what
  // was being dealt. Again at the end for five more.
  function take() {
    cmdTake()
    setSession(sortSessionStart())
    setGhost(null)
    setDrag(null)
  }

  // The card's sub items (Kevin, 2026-12-24): Sort deals the lines under the card, then
  // comes back to it. `outer` names what it comes back to, null when it is in no card.
  const subs = sortSubCount(id, all)
  const outer = sortOuterName(all, padId)
  // Suggestions (app/Suggest.tsx) are an account's: Claude is asked through the server.
  const canSuggest = usePad((s) => s.session !== null) && syncEnabled
  function into() {
    const next = sortSessionInto(session)
    if (next === session) return
    setSession(next)
    setGhost(null)
    setDrag(null)
  }
  function out() {
    const next = sortSessionOut(session)
    if (next === session) return
    setSession(next)
    setGhost(null)
    setDrag(null)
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
      if (t?.closest?.('dialog[open]')) return // the hour picker has its own keys
      // The card's sub items are the pad's rows: a key they took (Escape out of a selection,
      // the arrows through one) is not a key for the cards.
      if (e.defaultPrevented) return
      const inField = !!t?.closest?.('textarea, input, select')
      if (e.key === 'Escape') {
        // Out of a card's sub items first, then out of Sort.
        if (inField) t!.blur()
        else if (session.outer) out()
        // (The view of the nav is no screen of a pad: there is nothing to close back to.)
        else if (!sortMixing()) onClose()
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
    // The sub items are a list to read, type in and scroll: a press there is never a swipe
    // (Kevin, 2027-01-01: a long list could not be scrolled, every drag dealt the card).
    if (t.closest('.create-subs')) return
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

  // A side's setting, as a text link over the side's button (Kevin, 2026-11-30): the day a
  // card is out until on the left, the hours it is put in on the right. It opens the picker
  // a line would use: Later's on the left, the hour picker on the right.
  function gear(side: SortSide) {
    const target = side === 'left' ? left : right
    const setting = sortSettingLabel(target)
    return (
      <div className="sort-gear">
        <button type="button" className="sort-setting" onClick={() => cmdPickSortSetting(side)} title={`Change where a ${side} swipe sends a card`} aria-label={`${side === 'left' ? 'Left' : 'Right'} swipe: ${target.name}, ${setting}. Change it`}>{setting}</button>
      </div>
    )
  }

  return (
    <>
    <section className="sort" aria-labelledby="sort-title">
      <header className="sort-head">
        <div>
          {/* Sort deals the pad it was opened from (Kevin, 2026-12-04): no pad is picked here.
              Close is after the title: the right end is the card's round buttons'. */}
          <div className="sort-title">
            {mixing ? (
              <>
                <h2 id="sort-title">Sort</h2>
                {/* What it deals from, and in which order: said here and changed here. */}
                <button type="button" className="link sort-back sort-from" onClick={() => sourceDialog.current?.showModal()} title="Pick the pads Sort deals from" aria-label={`Sorting ${sortSourceName(all, source)}. Pick the pads`}>{sortSourceName(all, source)}</button>
                <label className="sort-random" title="Deal the lines in a random order, the ones inside folders too"><input type="checkbox" checked={source.random} onChange={(e) => { e.currentTarget.blur(); deal({ ...source, random: e.target.checked }) }} /> Random</label>
              </>
            ) : (
              <h2 id="sort-title">Sort <span className="sort-pad">{sortScopeName(all, padId)}</span></h2>
            )}
            {sortCanTake() && !sortTaking() && <button type="button" className="link sort-back" onClick={take} title={`Sort ${TAKE} lines of this pad, picked at random`}>Take {TAKE}</button>}
            {canSuggest && <button type="button" className="link sort-back" onClick={() => window.dispatchEvent(new CustomEvent('hissypad:menu', { detail: 'suggest-sort' }))} title="Claude reads these lines and suggests what to do with them">Suggest</button>}
            {outer !== null && <button type="button" className="link sort-back" onClick={out} title="Leave this card's sub items and go on where Sort was (Esc)">Up to {outer}</button>}
            {!mixing && <button type="button" className="link sort-back" onClick={onClose} title={outer !== null ? 'Close Sort and go back to the pad' : 'Close Sort and go back to the pad (Esc)'}>Close</button>}
          </div>
          <p>{id ? `${progress.left} to go. Swipe the card, or use the arrow keys.` : 'One line at a time: later, today, already done, or round again.'}</p>
        </div>
        {!paused && id && row && (
          <CardFab
            slot={row.slot}
            due={row.due}
            onHour={() => cmdPickSlot([id])}
            onBoomerang={() => cmdPickBoomerang([id])}
            places={placeList(all).filter((p) => sortScope().kind !== 'pad' || sortTaking() || p.subId !== null || p.padId !== padId)}
            face={moveFace(all, [id])}
            onMove={(p) => { if (cmdSortMoveTo(id, p)) showToast(`Moved to “${p.label}”. ${MOD}+Z undoes it.`) }}
            onFocus={() => showToast(cmdFocus([id]) ?? null)}
          />
        )}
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
              <p className="sort-count">{progress.at} of {progress.total}{sortCardUnder(id, all) && ` · ${sortCardUnder(id, all)}`}</p>
              {row.slot && <span className="slot" title="The hour this line is in">{slotWords(row.slot)}</span>}
              <button type="button" className="sort-hour" onClick={() => { if (cmdOpenHit(id)) onClose() }} title="See it in the pad" aria-label="See it in the pad"><PadIcon /></button>
            </div>
            <CardLine category={category} onSub={() => { if (usePad.getState().zoomId !== id) zoomTo(id); cmdAppendAtEnd() }}>
              <CardText key={id} value={row.text} onChange={(text) => cmdSortSetText(id, text)} blocked={() => swiped.current} />
            </CardLine>
            {/* The sub items, under a rule; a line with none has neither. */}
            {!paused && zoomId === id && hasSubs && (
              <div className="create-subs">
                <Pad embedded undo={false} />
              </div>
            )}
            {/* Step into the card: its sub items one card at a time, then back to it. */}
            {!paused && subs > 0 && (
              <p className="sort-into"><button type="button" className="link" onClick={into} title="Sort the lines under this card one at a time, then come back to it">Sort {subs === 1 ? 'its sub item' : `its ${subs} sub items`}</button></p>
            )}
          </article>
        ) : (
          <div className="sort-empty" role="status">
            {queue.length === 0 ? (
              <p>{outer !== null ? 'Nothing to sort under this line.' : mixing ? (source.pads === null ? 'Nothing to sort in any pad.' : 'Nothing to sort in the pads picked.') : 'Nothing to sort in this pad.'}</p>
            ) : (
              <>
                <p>All sorted.</p>
                <p className="tally">{sortSummary(session)}</p>
              </>
            )}
            {sortTaking() && queue.length > 0 && <p className="tally"><button type="button" className="link" onClick={take}>Take {TAKE} more</button></p>}
            {mixing && outer === null && queue.length > 0 && <p className="tally"><button type="button" className="link" onClick={() => deal()}>{source.random ? 'Shuffle and deal again' : 'Deal again'}</button></p>}
            {outer !== null && <p className="tally"><button type="button" className="link" onClick={out}>Up to {outer}</button></p>}
          </div>
        )}
      </div>

      {/* Each side: its setting over its button, both one row high; up over down between them. */}
      <div className="sort-actions">
        <div className="sort-updown">
          {gear('left')}
          <button type="button" className="sort-side" onClick={() => send('left')} disabled={!id} aria-label={`Left: ${left.name}`}><kbd>←</kbd> {sideIcon(left.act)}{left.name}</button>
        </div>
        <div className="sort-updown">
          <button type="button" onClick={() => send('up')} disabled={!id} aria-label={`Up: ${upLabel}`}><kbd>↑</kbd> <span className="sort-icon"><CrossIcon /></span>Done</button>
          <button type="button" onClick={() => send('cycle')} disabled={!id} aria-label="Down: cycle" title="Move it to the bottom of the pad and see it again at the end"><kbd>↓</kbd> <span className="sort-icon"><LineIcon icon="bottom" /></span>Cycle</button>
        </div>
        <div className="sort-updown">
          {gear('right')}
          <button type="button" className="sort-side" onClick={() => send('right')} disabled={!id} aria-label={`Right: ${right.name}`}>{sideIcon(right.act)}{right.name} <kbd>→</kbd></button>
        </div>
      </div>
      <div className="sort-minor">
        <button type="button" onClick={back} disabled={sent.length === 0}>Back</button>
        <button type="button" onClick={() => send('skip')} disabled={!id}>Skip <kbd>S</kbd></button>
        <button type="button" onClick={() => send('archive')} disabled={!id} title="Archive it: out of the pad, kept in the Archive">Archive <kbd>A</kbd></button>
      </div>
    </section>
    {/* The pads the view deals from: Everywhere, or the ones ticked. A change deals at once. */}
    {mixing && (
      <dialog ref={sourceDialog} className="import connect sort-source" aria-labelledby="sort-source-title" onClose={() => {
        // The focus goes back to the link that opened it, where the arrows would go through
        // the title's controls (app/areas.ts): let go of it, so they deal the cards.
        (document.activeElement as HTMLElement | null)?.blur?.()
      }}>
        <form method="dialog">
          <h2 id="sort-source-title">What Sort deals</h2>
          <p>Lines of every pad, or only of the pads you tick. In order it is what each pad's own Sort would deal, pad after pad; at random, the lines inside folders are dealt too.</p>
          <label className="field check-field"><input type="checkbox" checked={source.pads === null} disabled={source.pads === null} onChange={() => deal(toggleSourcePad(source, null))} /> {EVERYWHERE}</label>
          <ul className="connect-pads" aria-label="Pads">
            {sortSourceChoices(all, source).map((p) => (
              <li key={p.key}><label className="field check-field"><input type="checkbox" checked={p.on} onChange={() => deal(toggleSourcePad(source, p.key))} /> {p.name}</label></li>
            ))}
          </ul>
          <div className="actions"><button type="submit" className="primary">Done</button></div>
        </form>
      </dialog>
    )}
    {/* The pad's toolbar, for the sub item being typed or the ones selected. */}
    {!paused && <SelectionBar />}
    </>
  )
}
