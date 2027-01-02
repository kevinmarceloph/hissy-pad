import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from 'react'
import { CatMark } from './CatMark'
import { createPortal } from 'react-dom'
import { kindOf, sharedState, type LineState } from '@hissypad/core'
import {
  actionFace, barGroup, barItems, clearSelection, cmdMoveTo, cmdSetState, countOf, cmdSetKind, lineAbilities, lineActions, lineCount, moveList, moveFace, moveSaid, targetsHomed, stopEditing, usePad, type MoveFace, type PlaceItem,
  LINE_ACTIONS, LINE_KINDS, type LineAction, type LineActionGroup,
} from '@hissypad/state'
import { showToast } from '../app/toast'
import { LineIcon } from '../app/icons'
import { MOD, shortcut } from '../platform/os'

const FLOATING = LINE_ACTIONS.filter((a) => a.floats && a.icon)
const SIDES: LineState[] = ['open', 'doing', 'done']
const STATE_NAME: Record<LineState, string> = { open: 'Open', doing: 'Doing', done: 'Done', cancelled: 'Cancelled' }
const GLYPH: Record<LineState, string> = { open: '•', doing: '', done: '×', cancelled: '' }

// A rule is drawn before the first button of these groups.
const RULE_BEFORE: ReadonlySet<LineActionGroup> = new Set(['add', 'move', 'tree', 'clip', 'pad', 'remove'])

interface MenuItem {
  key: string
  label: string
  title?: string | undefined
  className?: string | undefined
  disabled?: boolean
  category?: string | null | undefined // a pad's or sub-pad's category, drawn before the label
  checked?: boolean | undefined // a box to tick, not a choice: the menu stays open ("Also remind me")
  run: () => void
}

// A button of the bar that opens a small menu above itself. The menu is drawn outside the
// bar (a portal on <body>): the bar scrolls sideways on a desktop too narrow for it, and a
// scrolling box clips anything positioned inside it (or on the dialog the bar is in). It sits above the button, kept inside
// the window, and follows the button if the bar scrolls or the window resizes. `below`: the
// menu opens under the button instead (a card's Move to…, near the top of the page).
export function BarMenu({ name, title, menuLabel, className, buttonClass, items, children, below = false, disabled = false }: { name: string; title: string; menuLabel: string; className: string; buttonClass?: string; items: MenuItem[]; children: ReactNode; below?: boolean; disabled?: boolean }) {
  const [open, setOpen] = useState(false)
  const button = useRef<HTMLButtonElement>(null)
  return (
    <span className={className}>
      <button ref={button} type="button" className={buttonClass} onClick={() => setOpen((m) => !m)} disabled={disabled} aria-haspopup="menu" aria-expanded={open} aria-label={name} title={title}>{children}</button>
      <PopMenu open={open} onClose={() => setOpen(false)} anchor={button} label={menuLabel} items={items} below={below} />
    </span>
  )
}

// What Move to…'s button holds: the icon of the pad the lines are of (the Inbox's tray for
// the Inbox, a pad with no look, or lines of several pads), then its name.
export function MoveFaceMark({ face }: { face: MoveFace }) {
  return (
    <>
      {face.category ? <CatMark id={face.category} /> : <LineIcon icon="move" />}
      <span className="name">{face.label}</span>
    </>
  )
}

// The menu itself, for BarMenu and for anything else that opens one from a button (a long
// press on the switch's Done side). Placed above `anchor` (or under it with `below`),
// closed by a press outside it or by Escape.
export function PopMenu({ open, onClose, anchor, label, items, below = false }: { open: boolean; onClose: () => void; anchor: RefObject<HTMLElement | null>; label: string; items: MenuItem[]; below?: boolean }) {
  const menu = useRef<HTMLDivElement>(null)
  const [at, setAt] = useState<{ left: number; bottom?: number; top?: number } | null>(null)
  const closeRef = useRef(onClose)
  closeRef.current = onClose

  useLayoutEffect(() => {
    if (!open) {
      setAt(null)
      return
    }
    const place = () => {
      const r = anchor.current?.getBoundingClientRect()
      if (!r) return
      const half = 96 // half the menu's widest (16rem is the cap; most are narrower)
      const left = Math.min(Math.max(r.left + r.width / 2, half + 8), window.innerWidth - half - 8)
      setAt(below ? { left, top: r.bottom + 8 } : { left, bottom: window.innerHeight - r.top + 8 })
    }
    place()
    const bar = anchor.current?.closest('.selbar')
    bar?.addEventListener('scroll', place)
    window.addEventListener('resize', place)
    window.visualViewport?.addEventListener('resize', place)
    return () => {
      bar?.removeEventListener('scroll', place)
      window.removeEventListener('resize', place)
      window.visualViewport?.removeEventListener('resize', place)
    }
  }, [open, below, anchor])

  useEffect(() => {
    if (!open) return
    const close = (e: Event) => {
      const t = e.target as Node
      if (!anchor.current?.contains(t) && !menu.current?.contains(t)) closeRef.current()
    }
    // Escape closes the menu and stops there: the selection stays as it was.
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.stopPropagation()
      e.preventDefault() // a dialog the bar is in (the new item's card) stays open
      closeRef.current()
    }
    document.addEventListener('pointerdown', close)
    window.addEventListener('keydown', onKey, true)
    return () => {
      document.removeEventListener('pointerdown', close)
      window.removeEventListener('keydown', onKey, true)
    }
  }, [open, anchor])

  if (!open || !at) return null
  return createPortal(
    <div ref={menu} className="bar moveto-menu" role="menu" aria-label={label} style={at.top !== undefined ? { left: at.left, top: at.top, bottom: 'auto' } : { left: at.left, bottom: at.bottom }} onMouseDown={(e) => e.preventDefault()}>
      {items.map((it) => (
        it.checked !== undefined
          ? <button key={it.key} type="button" role="menuitemcheckbox" aria-checked={it.checked} className={it.className} title={it.title ?? it.label} onClick={() => it.run()}><span className="tick" aria-hidden="true">{it.checked ? '☑' : '☐'}</span>{it.label}</button>
          : <button key={it.key} type="button" role="menuitem" className={it.className} title={it.title ?? it.label} disabled={it.disabled} onClick={() => { closeRef.current(); it.run() }}><CatMark id={it.category} />{it.label}</button>
      ))}
    </div>,
    // Inside a modal dialog (the new item's card) the page behind is inert and under it.
    anchor.current?.closest('dialog') ?? document.body,
  )
}

// How long a press on the switch's Done side is held before it opens the menu of the two
// ways of being done instead of crossing out.
const HOLD_MS = 450

// The switch's Done side: a click crosses the lines out (or makes cancelled ones plainly
// done); a long press, or a right click, opens "Mark as Completed" / "Mark as Cancelled".
function DoneSide({ on, cancelled }: { on: boolean; cancelled: boolean }) {
  const ref = useRef<HTMLButtonElement>(null)
  const [open, setOpen] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const held = useRef(false)
  const stop = () => {
    if (timer.current) clearTimeout(timer.current)
    timer.current = null
  }
  useEffect(() => stop, [])
  const show = () => {
    stop()
    held.current = true
    setOpen(true)
  }
  return (
    <>
      <button
        ref={ref}
        type="button"
        role="radio"
        aria-checked={on}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={cancelled ? 'Cancelled' : STATE_NAME.done}
        title={`${cancelled ? 'Cancelled: click to mark completed instead' : `Done (${shortcut('⌘Enter')})`}. Hold for Completed or Cancelled`}
        className={['s-done', on && 'on', cancelled && 's-cancelled'].filter(Boolean).join(' ')}
        onPointerDown={(e) => {
          if (e.button !== 0) return
          held.current = false
          stop()
          timer.current = setTimeout(show, HOLD_MS)
        }}
        onPointerUp={stop}
        onPointerLeave={stop}
        onPointerCancel={stop}
        onContextMenu={(e) => {
          e.preventDefault()
          show()
        }}
        onClick={() => {
          // The click that ends a long press opened the menu; it does not cross out too.
          if (held.current) { held.current = false; return }
          cmdSetState('done')
        }}
      >
        {cancelled ? '' : GLYPH.done}
      </button>
      <PopMenu
        open={open}
        onClose={() => setOpen(false)}
        anchor={ref}
        label="Mark as"
        items={[
          { key: 'done', label: 'Mark as Completed', run: () => cmdSetState('done') },
          { key: 'cancelled', label: 'Mark as Cancelled', run: () => cmdSetState('cancelled') },
        ]}
      />
    </>
  )
}

// Shows while a line is being edited or lines are selected. Same actions as the keyboard,
// for the mouse and the phone. The buttons come from LINE_ACTIONS in the state package
// (shared with the phone's toolbar); the line type switcher and the dropdown of the less
// used actions are drawn here. Mousedown is swallowed so a tap never
// blurs the textarea.
//
// Above its right end float round buttons (.fab), as in the phone app: Hour… and Category…
// (the actions marked `floats`), the "Move to…" menu, the open / doing / done switch and "done editing". On a
// phone-width screen the bar is the phone app's toolbar: two rows that do not scroll.
export function SelectionBar() {
  const selection = usePad((s) => s.selection)
  const editing = usePad((s) => s.editing)
  const rows = usePad((s) => s.rows)
  const all = usePad((s) => s.all)
  const padId = usePad((s) => s.padId)
  const slotId = usePad((s) => s.slotId)
  const zoomId = usePad((s) => s.zoomId)
  const dayId = usePad((s) => s.dayId)
  const partId = usePad((s) => s.partId)
  const archive = usePad((s) => s.archive)
  // Everywhere the lines can go: the other pads, and every sub-pad (this pad's
  // included); in an open hour, a day or the Archive, every pad (`moveList`).
  const later = usePad((s) => s.later)
  const everything = usePad((s) => s.everything)
  // (A sub item with a pad of its own is offered the pad shown too: its way back to its line's.)
  const homed = usePad((s) => targetsHomed(s))
  const places = useMemo(() => moveList({ all, padId, slotId, zoomId, dayId, partId, archive, later }, homed), [all, padId, slotId, zoomId, dayId, partId, archive, later, everything, homed])
  const ids = selection.length > 0 ? selection : editing ? [editing.id] : []
  const can = useMemo(() => lineAbilities(rows, ids), [rows, ids])
  // Move to…'s button says where the lines are: their pad's icon and name.
  const face = moveFace(all, ids)
  const ref = useRef<HTMLDivElement>(null)
  const visible = ids.length > 0

  // A fixed element sits at the bottom of the layout viewport, which the on-screen keyboard
  // covers rather than shrinks (iOS Safari). Measure the visual viewport and lift the bar by
  // whatever the keyboard hides, so it stays in view while typing.
  useEffect(() => {
    const vv = window.visualViewport
    const el = ref.current
    if (!vv || !el || !visible) return
    const place = () => {
      const hidden = window.innerHeight - (vv.height + vv.offsetTop)
      el.style.setProperty('--kb', `${Math.max(0, Math.round(hidden))}px`)
    }
    place()
    vv.addEventListener('resize', place)
    vv.addEventListener('scroll', place)
    return () => {
      vv.removeEventListener('resize', place)
      vv.removeEventListener('scroll', place)
    }
  }, [visible])

  if (!visible) return null
  const n = selection.length
  function moveTo(place: PlaceItem) {
    const moved = cmdMoveTo(place)
    if (moved) showToast(moveSaid(moved, place.label))
  }
  // What an action says back: a plain line (Paste could not read the clipboard) is shown as
  // it is; anything that changed the pad also says how to undo it.
  function say(a: LineAction, said: string | void) {
    if (said) showToast(a.group === 'clip' ? said : `${said} ${MOD}+Z undoes it.`)
  }
  function run(a: LineAction) {
    const said = a.run()
    if (said instanceof Promise) void said.then((line) => say(a, line))
    else say(a, said)
  }
  // Mixed selections show the first line's type; a tap sets them all.
  const first = rows[ids[0]!]
  const current = first ? kindOf(first) : 'plain'
  const counted = countOf(selection, rows)
  // How many lines a selection holds is said on the chevron that clears it (Kevin,
  // 2027-01-02: "so I know how many items I'm unselecting"; at the toolbar's left before).
  // Nothing counted: blank lines.
  const held = n === 0 ? '' : counted > 0 ? lineCount(counted) : n === 1 ? 'Blank line' : 'Blank lines'
  // Cancelled is a way of being done: the Done side lights for it, drawn as its mark, and a
  // click on it makes the lines plainly done (More, Cancelled sets it).
  const shared = sharedState(rows, ids)
  const cancelled = shared === 'cancelled'
  const state = cancelled ? 'done' : shared
  const close = () => {
    if (n > 0) clearSelection()
    else {
      stopEditing()
      ;(document.activeElement as HTMLElement | null)?.blur?.()
    }
  }
  const kinds = (
    <span className="kind" role="group" aria-label="Line type">
      {LINE_KINDS.map((k) => (
        <button key={k.kind} type="button" onClick={() => cmdSetKind(k.kind)} aria-pressed={current === k.kind} aria-label={k.name} title={k.keys ? `${k.hint} (${shortcut(k.keys)})` : k.hint}>{k.glyph}</button>
      ))}
    </span>
  )
  const offered = lineActions(can)
  const shown = barItems(can)
  const tucked = offered.filter((a) => a.more)
  const menus = (
    <>
      <BarMenu
        className="moveto"
        name="More actions"
        title={`More: ${tucked.map((a) => a.label.replace('…', '')).join(', ')}`}
        menuLabel="More actions"
        items={tucked.map((a) => ({ key: a.id, label: actionFace(a, can).label, title: actionFace(a, can).hint, disabled: a.enabled ? !a.enabled(can) : false, run: () => run(a) }))}
      >
        <LineIcon icon="more" />
      </BarMenu>
    </>
  )
  return (
    // The floating buttons and the bar move together (lifted over the on-screen keyboard as
    // one). Mousedown is swallowed on both so a tap never blurs the textarea.
    <div ref={ref} className="selwrap" onMouseDown={(e) => e.preventDefault()}>
      <div className="fab">
        {/* A line that is scheduled, or has a reminder, gets the button in two halves: the
            icon, which opens the picker as ever, and a × that takes it off. */}
        {FLOATING.map((a) => a.clear?.when(can) ? (
          <div key={a.id} className="split" role="group" aria-label={a.label.replace('…', '')}>
            <button type="button" className="on" onClick={() => run(a)} aria-label={a.name} title={a.hint}>
              <LineIcon icon={a.icon!} />
            </button>
            <button type="button" className="clear" onClick={() => say(a, a.clear!.run())} aria-label={a.clear.name} title={a.clear.hint}>×</button>
          </div>
        ) : (
          <button key={a.id} type="button" className="round" onClick={() => run(a)} aria-label={a.name} title={a.hint}>
            <LineIcon icon={a.icon!} />
          </button>
        ))}
        {/* Move to…: beside Hour… and Category…, its list opening above the buttons. */}
        {places.length > 0 && (
          <BarMenu
            className="fab-menu"
            buttonClass="round named"
            name="Move to…"
            title={`${face.mixed ? 'In several pads' : `In ${face.label}`}. Move to another pad or a sub-pad`}
            menuLabel="Move to pad"
            items={places.map((p) => ({ key: p.key, label: p.label, category: p.category, className: p.subId ? 'sub' : undefined, run: () => moveTo(p) }))}
          >
            <MoveFaceMark face={face} />
          </BarMenu>
        )}
        {/* Three sides, each its own button: • (open), a dot in a ring (doing), × (crossed
            out; a slashed ring for cancelled lines). The side the lines are on is filled;
            none for a mixed set. */}
        <div className="switch" role="radiogroup" aria-label="Line state">
          {SIDES.map((side) => side === 'done' ? (
            <DoneSide key={side} on={state === 'done'} cancelled={cancelled} />
          ) : (
            <button
              key={side}
              type="button"
              role="radio"
              aria-checked={side === state}
              aria-label={STATE_NAME[side]}
              title={STATE_NAME[side]}
              className={side === state ? `s-${side} on` : `s-${side}`}
              onClick={() => cmdSetState(side)}
            >
              {GLYPH[side]}
            </button>
          ))}
        </div>
        <button type="button" className={n > 0 ? 'round counted' : 'round'} onClick={close} aria-label={n > 0 ? 'Clear selection' : 'Done editing'} aria-description={n > 0 ? `${held} selected` : undefined} title={n > 0 ? `Clear selection: ${held} (Esc)` : 'Done editing (Esc)'}>
          {n > 0 && <span className="n" aria-hidden="true">{counted > 0 ? counted : n}</span>}
          <span className="chevron" aria-hidden="true" />
        </button>
      </div>
      <div className="bar selbar" role="toolbar" aria-label={n > 0 ? 'Selected lines' : 'Current line'}>
        {n === 0 && <span className="count">Editing</span>}
        {shown.map((item, i) => {
          const group = barGroup(item)
          const prev = shown[i - 1] ? barGroup(shown[i - 1]!) : undefined
          const opens = prev !== group
          const lead = (
            <>
              {/* The line type switcher leads the bar (Done, before it, floats now). */}
              {i === 0 && kinds}
              {opens && RULE_BEFORE.has(group) && <span className="sep" aria-hidden="true" />}
              {/* The second row of the phone-width bar starts after the arrows. */}
              {opens && prev === 'move' && <span className="brk" aria-hidden="true" />}
              {opens && group === 'remove' && menus}
            </>
          )
          // A group that is one dropdown (Duplicate, Copy, Cut, Paste, Share): its actions are the menu's lines.
          if (item.menu) {
            return (
              <Fragment key={item.menu.group}>
                {lead}
                <BarMenu
                  className="moveto"
                  name={item.menu.name}
                  title={item.menu.hint}
                  menuLabel={item.menu.name}
                  items={item.actions.map((a) => {
                    const face = actionFace(a, can)
                    return { key: a.id, label: face.label, title: a.keys ? `${face.hint} (${shortcut(a.keys)})` : face.hint, disabled: a.enabled ? !a.enabled(can) : false, run: () => run(a) }
                  })}
                >
                  <LineIcon icon={item.menu.icon} />
                </BarMenu>
              </Fragment>
            )
          }
          const a = item.action
          const face = actionFace(a, can)
          return (
            <Fragment key={a.id}>
              {lead}
              <button
                type="button"
                className={`g-${a.group}${a.danger ? ' danger' : ''}`}
                onClick={() => run(a)}
                disabled={a.enabled ? !a.enabled(can) : false}
                title={a.keys ? `${face.hint} (${shortcut(a.keys)})` : face.hint}
                aria-label={face.icon || face.name !== face.label ? face.name : undefined}
              >
                {face.icon ? <LineIcon icon={face.icon} /> : face.label}
              </button>
            </Fragment>
          )
        })}
        {/* In the Archive there is no Archive button to lead the menu: it closes the bar. */}
        {!shown.some((item) => barGroup(item) === 'remove') && menus}
      </div>
    </div>
  )
}
