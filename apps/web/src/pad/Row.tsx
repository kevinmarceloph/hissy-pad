import { heldByDialog } from './giveBack'
import { memo, useEffect, useLayoutEffect, useRef, type KeyboardEvent, type MouseEvent, type PointerEvent } from 'react'
import type { CardPlace, NodeRow } from '@hissypad/core'
import { archiveOnScreen, heldTo, homeSaid, laterShown, padOf, padName, clickSelect, edit, select, selectWithSibling, cursorTo, cursorMode, usePad, type Editing } from '@hissypad/state'
import {
  cmdBackspaceAtStart, cmdDedent, cmdDeleteSelection, cmdEditNeighbor, cmdEnter, cmdIndent, cmdMove, cmdPasteInto, cmdSetText,
  cmdTick, cmdToggleCollapsed, cmdToggleDone, cmdToggleNumbered,
} from '@hissypad/state'
import { cmdClearFresh, dayNow, redo, repeatMark, shownSlot, undo, UNREAD_TITLE } from '@hissypad/state'
import { apply, cmdAddAfterParentOf, cmdAddChildOf } from '@hissypad/state'
import { LineIcon } from '../app/icons'
import { dueLabel, FOREVER, NOW, daySlot, slotArchived, slotChip, slotPast, inlineSpans, linkHost, toggleCollapsed, unread, URL_RE } from '@hissypad/core'
import { cmdSlotUnarchive, useLook } from '@hissypad/state/hours'
import { addCategoryCss } from './categoryColors'
import { markClass } from './CatMark'
import { grownHeight, linePitch } from './linePitch'

addCategoryCss()

interface Props {
  row: NodeRow
  depth: number
  childCount: number    // direct children
  foldCount: number     // the ones the chip counts while folded: blank lines left out
  editing: Editing | null
  selected: boolean
  cursor?: boolean // the keyboard's place (Normal mode): drawn as a bar at the line's left edge
  selectedChild: boolean // under a selected line, so it moves with it; shown in a fainter wash
  number: number | null // position in a numbered run, or null for a plain bullet
  dragging: boolean     // part of the set being dragged, shown where it was (no target yet)
  preview: boolean      // part of the set being dragged, shown where it would land
  card?: CardPlace | null // in an open hour: where the line sits in the first item's card
  clock?: string        // the hour and the day it is: the row is memoized, and its chips (Now, late, a reminder that came) are drawn again when these change
  onBulletPointerDown: (id: string, e: PointerEvent) => void
  onBulletClickCapture: (e: MouseEvent) => void
}

// Either modifier works everywhere: Cmd is the Mac habit, Ctrl is what external keyboards
// on Android and Windows send, and nothing here needs them to mean different things.
const mod = (e: KeyboardEvent | MouseEvent) => e.metaKey || e.ctrlKey

function Linkified({ text }: { text: string }) {
  const parts: (string | { url: string })[] = []
  let last = 0
  for (const m of text.matchAll(URL_RE)) {
    if (m.index! > last) parts.push(text.slice(last, m.index))
    parts.push({ url: m[0] })
    last = m.index! + m[0].length
  }
  if (last < text.length) parts.push(text.slice(last))
  return (
    <>
      {parts.map((p, i) =>
        typeof p === 'string' ? (
          <span key={i}>{p}</span>
        ) : (
          // A link is drawn as a pill: a chain and the host (core's linkHost). The text keeps
          // the whole URL, which is the pill's tooltip and what caretFromPoint counts.
          <a key={i} className="link-pill" href={p.url} title={p.url} data-src={p.url} target="_blank" rel="noreferrer noopener" onMouseDown={(e) => e.stopPropagation()}>
            <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M8.6 11.4a3 3 0 0 0 4.2 0l2.6-2.6a3 3 0 0 0-4.2-4.2l-1 1M11.4 8.6a3 3 0 0 0-4.2 0l-2.6 2.6a3 3 0 0 0 4.2 4.2l1-1" />
            </svg>
            {linkHost(p.url)}
          </a>
        ),
      )}
    </>
  )
}

// The line as it reads when not being edited: **bold**, *italic*, __underline__,
// ~~strikethrough~~, ==highlight== and `code` drawn as such with their symbols left in,
// links clickable (but not inside code).
export function Styled({ text }: { text: string }) {
  return (
    <>
      {inlineSpans(text).map((sp, i) => {
        const cls = [sp.bold && 'b', sp.italic && 'i', sp.underline && 'u', sp.strike && 's', sp.highlight && 'h', sp.code && 'c']
          .filter(Boolean)
          .join(' ')
        const inner = sp.code ? sp.text : <Linkified text={sp.text} />
        return cls ? <span key={i} className={`mark ${cls}`}>{inner}</span> : <Linkified key={i} text={sp.text} />
      })}
    </>
  )
}

// Caret offset for a click inside the static text, so clicking a word starts editing there.
export function caretFromPoint(el: HTMLElement, x: number, y: number): number | 'end' {
  const doc = document as Document & { caretPositionFromPoint?: (x: number, y: number) => { offsetNode: Node; offset: number } | null }
  let node: Node | null = null
  let offset = 0
  if (doc.caretPositionFromPoint) {
    const pos = doc.caretPositionFromPoint(x, y)
    if (pos) ({ offsetNode: node, offset } = pos)
  } else if (document.caretRangeFromPoint) {
    const r = document.caretRangeFromPoint(x, y)
    if (r) ({ startContainer: node, startOffset: offset } = r)
  }
  if (!node || !el.contains(node)) return 'end'
  const range = document.createRange()
  range.setStart(el, 0)
  range.setEnd(node, offset)
  // A link pill draws the host but stands for the whole URL (data-src): count the URL, so a
  // click after a pill lands where it should in the text (one inside a pill lands after it).
  let more = 0
  range.cloneContents().querySelectorAll('[data-src]').forEach((pill) => {
    more += (pill.getAttribute('data-src') ?? '').length - (pill.textContent ?? '').length
  })
  return range.toString().length + more
}

// Memoized: a key typed in one line draws that line again, not every line of the pad
// (2026-12-14). Every prop is a value or stays the same object while nothing changed; what a
// row reads off the clock is behind `clock`.
export const Row = memo(RowLine)

function RowLine({ row, depth, childCount, foldCount, editing, selected, cursor = false, selectedChild, number, dragging, preview, card = null, onBulletPointerDown, onBulletClickCapture }: Props) {
  const isEditing = editing?.id === row.id
  const ref = useRef<HTMLTextAreaElement>(null)

  // Focus + caret whenever this row becomes the editing row (or asks to be refocused).
  useLayoutEffect(() => {
    const ta = ref.current
    if (!isEditing || !ta) return
    const pos = editing!.caret === 'end' ? ta.value.length : Math.min(editing!.caret, ta.value.length)
    if (document.activeElement !== ta) ta.focus({ preventScroll: true })
    ta.setSelectionRange(pos, pos)
    // Into view, and clear of the toolbar, which is drawn over the bottom of the page (and is
    // lifted by the keyboard, which comes a moment after the focus): a line typed at the end
    // of a long list was behind it (Kevin, 2027-01-01).
    const show = () => {
      const bar = document.querySelector('.selwrap')?.getBoundingClientRect()
      const room = bar && bar.height > 0 ? document.documentElement.clientHeight - bar.top + 8 : 0
      ta.style.scrollMarginBottom = room > 0 ? `${Math.ceil(room)}px` : ''
      ta.scrollIntoView?.({ block: 'nearest' })
    }
    show()
    const vv = window.visualViewport
    vv?.addEventListener('resize', show)
    return () => vv?.removeEventListener('resize', show)
  }, [isEditing, editing?.rev])

  // Auto-grow. scrollHeight is a whole number, but a line is 25.5px (17px * 1.5), so copying
  // it as-is made the editing row half a pixel taller than its neighbours and nudged every row
  // below it. Snap to whole lines instead, as far apart as this browser stacks them
  // (linePitch.ts: WebKit's wrapped lines are 25px apart, not 25.5).
  useEffect(() => {
    const ta = ref.current
    if (!ta) return
    const lh = parseFloat(getComputedStyle(ta).lineHeight) || 24
    ta.style.height = '0px'
    ta.style.height = `${grownHeight(ta.scrollHeight, lh, linePitch(ta, lh))}px`
  })

  function onKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    const ta = e.currentTarget
    const { selectionStart, selectionEnd, value } = ta
    if (e.key === 'Enter' && e.altKey && e.shiftKey && !mod(e)) {
      // Alt+Shift+Enter: a new line one level out, after the line this one is under.
      e.preventDefault()
      cmdAddAfterParentOf(row.id)
    } else if (e.key === 'Enter' && e.altKey && !e.shiftKey && !mod(e)) {
      // Alt+Enter (Option on a Mac): a new sub item under this line, after its last one. With
      // the caret in the middle of the words, the ones after it go to the sub item.
      e.preventDefault()
      if (selectionStart !== selectionEnd) cmdSetText(row.id, value.slice(0, selectionStart) + value.slice(selectionEnd))
      cmdAddChildOf(row.id, selectionStart)
    } else if (e.key === 'Enter' && !e.shiftKey && !mod(e)) {
      e.preventDefault()
      if (selectionStart !== selectionEnd) cmdSetText(row.id, value.slice(0, selectionStart) + value.slice(selectionEnd))
      cmdEnter(row.id, selectionStart)
    } else if (e.key === 'Enter' && mod(e)) {
      e.preventDefault()
      cmdToggleDone()
    } else if (e.key === 'Backspace' && mod(e) && e.shiftKey) {
      // Cmd+Shift+Backspace deletes the whole line, caret anywhere, like Workflowy.
      e.preventDefault()
      cmdDeleteSelection()
    } else if (e.key === 'Backspace' && selectionStart === 0 && selectionEnd === 0) {
      e.preventDefault()
      cmdBackspaceAtStart(row.id)
    } else if (e.key === 'Tab') {
      e.preventDefault()
      if (e.shiftKey) cmdDedent()
      else cmdIndent()
    } else if (e.key === 'Escape') {
      e.preventDefault()
      // Insert mode back to Normal (2026-12-24; it selected the line before): the cursor is
      // on this line and nothing is selected, so a line held here by a move is let go of.
      // (In Sort, which has no Normal mode, the line is selected as it was: selected before
      // the blur, so a line held here by a move is not let go of in between.)
      if (cursorMode()) {
        cursorTo(row.id)
        usePad.setState({ editing: null })
      } else select([row.id], row.id)
      ta.blur()
    } else if ((e.key === 'ArrowUp' || e.key === 'ArrowDown') && (e.altKey || (mod(e) && e.shiftKey))) {
      e.preventDefault()
      cmdMove(e.key === 'ArrowUp' ? 'up' : 'down')
    } else if (e.key === 'ArrowUp' && !e.shiftKey && !value.slice(0, selectionStart).includes('\n') && onFirstVisualLine(ta)) {
      e.preventDefault()
      cmdEditNeighbor(row.id, -1)
    } else if (e.key === 'ArrowDown' && !e.shiftKey && !value.slice(selectionEnd).includes('\n') && onLastVisualLine(ta)) {
      e.preventDefault()
      cmdEditNeighbor(row.id, 1)
    } else if ((e.key === 'ArrowUp' || e.key === 'ArrowDown') && e.shiftKey && !e.altKey && !mod(e) && (e.key === 'ArrowUp' ? selectionStart === 0 || (!value.slice(0, selectionStart).includes('\n') && onFirstVisualLine(ta) && selectionStart === selectionEnd) : selectionEnd === value.length || (!value.slice(selectionEnd).includes('\n') && onLastVisualLine(ta) && selectionStart === selectionEnd))) {
      // Shift+arrow off the line's edge: select it with the sibling that way (selection.ts).
      e.preventDefault()
      ta.blur()
      selectWithSibling(row.id, e.key === 'ArrowUp' ? -1 : 1)
    } else if (e.key === '.' && mod(e)) {
      e.preventDefault()
      cmdToggleCollapsed()
    } else if ((e.key === '7' || e.key === '&') && mod(e) && e.shiftKey) {
      e.preventDefault()
      cmdToggleNumbered()
    } else if (e.key.toLowerCase() === 'z' && mod(e)) {
      e.preventDefault()
      if (e.shiftKey) redo()
      else undo()
    }
  }

  function onBulletClick(e: MouseEvent) {
    e.preventDefault()
    clickSelect(row.id, { shift: e.shiftKey, meta: mod(e) })
  }

  function onTextMouseDown(e: MouseEvent<HTMLDivElement>) {
    if (e.button !== 0) return
    e.preventDefault()
    if (row.fresh) cmdClearFresh(row.id)
    edit(row.id, caretFromPoint(e.currentTarget, e.clientX, e.clientY))
  }

  const category = useLook(row.id)
  // In an open hour, an archived line of the hour is drawn among the others (core's slotShown).
  const archived = usePad((s) => { const slot = shownSlot(s); return slot !== null && slotArchived(s.all, slot).has(row.id) })
  // A recurring item: its template says its rule after its text, an instance carries the mark.
  const repeat = usePad((s) => (row.repeat || row.origin ? repeatMark(s.all, row.id) : ''))
  // A rule from a later build: the line is shown and not changed.
  const locked = row.repeat !== null && unread(row)
  // A line of a pad or a sub-pad with a look shows its icon on every screen, its own pad's
  // and sub-pad's too (Kevin, 2027-01-01; left out there from 2026-11-27 until then).
  const badge = !!category
  // In the Archive, a line on top says the pad it was in.
  const source = usePad((s) => { const src = archiveOnScreen(s)?.sources.get(row.id); return src ? padName(s.all, src.padId) : null })
  // A sub item given a pad that has no icon to say it (or the Inbox): the pad's name, as a chip.
  const home = usePad((s) => (row.home ? homeSaid(s, row.id) : null))
  const hasChildren = childCount > 0
  const folded = row.collapsed && hasChildren
  // A reminder (core/boomerang.ts): a flag on the line that says when, and once its day has
  // come the line's words underlined, for as long as the reminder is on. In Later itself the
  // headings say the day, so a top-level line there says its pad in the flag's place.
  const inLater = usePad((s) => laterShown(s))
  const going = usePad((s) => heldTo(s, row.id))
  const today = dayNow().day
  const due = row.due && row.due !== FOREVER ? row.due : null
  const back = due !== null && due <= today
  const laterPad = usePad((s) => (laterShown(s) && row.parentId === null ? padName(s.all, padOf(s.all, row.id)) : null))
  const cls = ['row', card && `in-card card-${card}`, row.done && 'is-done', row.cancelled && 'is-cancelled', row.doing && 'is-doing', row.pinned && 'is-pinned', row.text === '' && 'is-empty', number !== null && 'is-numbered', row.header && number === null && 'is-header', row.checkbox && number === null && 'is-checkbox', dragging && 'is-dragging', preview && 'is-preview', selected && 'is-selected', cursor && !isEditing && 'is-cursor', selectedChild && 'is-selected-child', isEditing && 'is-editing', folded && 'is-collapsed', category && 'has-category', category && `cat-${category.color}`, archived && 'is-archived']
    .filter(Boolean)
    .join(' ')

  return (
    <div className={cls} style={{ '--depth': depth } as React.CSSProperties} data-id={row.id} role="treeitem" aria-selected={selected} aria-expanded={hasChildren ? !row.collapsed : undefined} aria-level={depth + 1} aria-roledescription={row.divider ? 'section divider' : undefined}>
      <button
        type="button"
        className="bullet"
        data-num={number !== null ? `${number}.` : undefined}
        aria-label={selected ? 'Deselect line' : row.pinned ? 'Select line (pinned)' : 'Select line'}
        onClick={onBulletClick}
        onClickCapture={onBulletClickCapture}
        onPointerDown={(e) => onBulletPointerDown(row.id, e)}
      />
      {badge && (
        // The line's category (its pad's or sub-pad's look): its icon in a squircle of its color, or
        // its name where it has none. It works as the bullet does: a tap selects the line,
        // a press and move drags it.
        <button
          type="button"
          className={`category ${markClass(category)}`}
          title={category.label}
          aria-label={`Category: ${category.label}`}
          onClick={onBulletClick}
          onClickCapture={onBulletClickCapture}
          onPointerDown={(e) => onBulletPointerDown(row.id, e)}
        >
          {category.icon || category.label}
        </button>
      )}
      {row.checkbox && number === null && (
        // A checkbox line: the bullet as any line has it, then a box that one click ticks
        // (the line is done) or unticks. The press never takes the caret out of the line.
        <button
          type="button"
          className="tick"
          role="checkbox"
          aria-checked={row.done}
          aria-label={row.cancelled ? 'Cancelled. Press to untick.' : row.done ? 'Ticked. Press to untick.' : 'Not ticked. Press to tick.'}
          tabIndex={-1}
          onMouseDown={(e) => { e.preventDefault(); e.stopPropagation() }}
          onClick={() => cmdTick(row.id)}
        >
          <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <rect x="1.75" y="1.75" width="12.5" height="12.5" rx="2.5" />
            {row.cancelled ? <path d="M5 8h6" /> : row.done ? <path d="M4.6 8.3 7 10.7l4.4-5.2" /> : null}
          </svg>
        </button>
      )}
      {isEditing ? (
        <textarea
          ref={ref}
          className="text"
          rows={1}
          value={row.text}
          readOnly={locked}
          aria-label="Line text"
          onChange={(e) => {
            const typed = e.target.value
            const at = e.target.selectionStart
            cmdSetText(row.id, typed)
            // A marker typed in front and taken out of the words ("# ", "[ ] ", a pad's emoji):
            // the caret stays with the words it was in, not at the end the new value puts it.
            const kept = usePad.getState().all[row.id]?.text
            if (kept !== undefined && kept !== typed && typed.endsWith(kept)) edit(row.id, Math.max(0, at - (typed.length - kept.length)))
          }}
          onKeyDown={onKeyDown}
          onPaste={(e) => {
            const text = e.clipboardData.getData('text/plain')
            if (cmdPasteInto(row.id, text)) e.preventDefault()
          }}
          onBlur={(e) => {
            // Clicking a toolbar button blurs us; keep the editing row so the action targets it.
            if (e.relatedTarget && (e.relatedTarget as HTMLElement).closest('.bar')) return
            // A dialog took the focus: the caret is noted, and given back when it closes (giveBack.ts).
            heldByDialog(e.currentTarget, e.relatedTarget)
            if (usePad.getState().editing?.id === row.id) usePad.setState({ editing: null })
          }}
        />
      ) : (
        <div className="text" onMouseDown={onTextMouseDown}>
          {row.text === '' ? <span className="placeholder" aria-hidden="true">{'​'}</span> : back && !inLater ? (
            // A reminder whose day has come: underlined where it is, as long as the reminder is on.
            <span className="fresh" title="A reminder for now: it is in Later, under Now (toolbar: Later…)."><Styled text={row.text} /></span>
          ) : row.fresh ? (
            // Back from a boomerang and not touched since (as Things marks what turned up in
            // Today): its words underlined in the accent, so the bullets' column stays the
            // tree's alone (Kevin, 2026-12-08; a dot before the text until then). Clicking in
            // to edit, or any edit to the line, takes it off.
            <span className="fresh" title="Came back from Later. Click in to clear the mark."><Styled text={row.text} /></span>
          ) : <Styled text={row.text} />}
          {row.slot && (() => {
            // An hour that is over while the line is not done: red, and bold so it does not rest on color alone.
            // A day with no hour goes by the day as Hours draws it; an hour by the calendar.
            const { day, start } = dayNow()
            const late = !row.done && slotPast(row.slot, new Date(), start)
            const dayOnly = daySlot(row.slot) !== null
            return <span className={late ? 'slot is-late' : 'slot'} data-slot={row.slot} title={late ? (dayOnly ? 'Its day is over and it is not done (toolbar: Hour…)' : 'Its hour is over and it is not done (toolbar: Hour…)') : dayOnly ? 'The day this line is for, with no hour (toolbar: Hour…)' : 'The hour this line is in (toolbar: Hour…)'}>{slotChip(row.slot, day, new Date(), start)}</span>
          })()}
          {due !== null && !(inLater && row.parentId === null) && (
            <span className={back ? 'slot later is-back' : 'slot later'} data-due={due} title={back ? 'A reminder for now: it is in Later, under Now (toolbar: Later…)' : 'A reminder: it is in Later until this day (toolbar: Later…)'}>
              <LineIcon icon="boomerang" />{dueLabel(back ? NOW : due, today)}
            </span>
          )}
          {laterPad !== null && <span className="slot source" title={`It is in ${laterPad}`}>{laterPad}</span>}
          {repeat && <span className="slot repeat" title={locked ? UNREAD_TITLE : row.repeat ? 'A recurring item\'s template: the ones to come are copies of it (toolbar: Hour…, Repeat)' : 'One of a recurring item (toolbar: Hour…, Repeat)'}>{repeat}</span>}
          {source !== null && <span className="slot source" title={`It was in ${source}`}>{source}</span>}
          {home !== null && <span className="slot source" title={`It is of ${home}`}>{home}</span>}
          {folded && (
            <button
              type="button"
              className="chip"
              tabIndex={-1}
              aria-label={`Expand ${foldCount} ${foldCount === 1 ? 'line' : 'lines'}`}
              onMouseDown={(e) => e.stopPropagation()}
              onClick={() => apply((rows, ctx) => toggleCollapsed(rows, ctx, row.id), { label: 'toggleFold' })}
            >
              {foldCount > 0 ? `+${foldCount}` : '…'}
            </button>
          )}
          {hasChildren && !folded && (
            // Open, with lines under it: on a desktop, hovering the line shows a fold chip where
            // the +N would be when folded (styles.css hides it everywhere else).
            <button
              type="button"
              className="chip fold"
              tabIndex={-1}
              aria-label={`Fold ${foldCount} ${foldCount === 1 ? 'line' : 'lines'}`}
              title="Fold"
              onMouseDown={(e) => e.stopPropagation()}
              onClick={() => apply((rows, ctx) => toggleCollapsed(rows, ctx, row.id), { label: 'toggleFold' })}
            >
              <svg viewBox="0 0 12 12" width="10" height="10" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 7.5 6 4.5 9 7.5" /></svg>
            </button>
          )}
        </div>
      )}
      {going !== null && (
        // A move that waits for the focus to leave (the store's holds): where the line went.
        <span className="slot going" title={`Moved to ${going}. It leaves this list when you leave the line.`}><span aria-hidden="true">→ </span><span className="sr-only">Moved to </span>{going}</span>
      )}
      {(card === 'first' || card === 'only') && !archived && (
        // An hour's current item, as a card: the toolbar's "add a sub item", small, at its right.
        <button type="button" className="card-sub" tabIndex={-1} title="Add a sub item" aria-label="Add a sub item to this card" onMouseDown={(e) => e.preventDefault()} onClick={() => cmdAddChildOf(row.id)}>
          <LineIcon icon="addChild" />
        </button>
      )}
      {archived && (
        // Archived, and still in its hour: the mark at the right brings it back where it
        // was in its pad, as done or as open as it is (Kevin, 2026-11-27).
        <button
          type="button"
          className="unarchive"
          tabIndex={-1}
          aria-label="Archived. Press to unarchive."
          title="Archived. Press to unarchive."
          onMouseDown={(e) => e.stopPropagation()}
          onClick={() => cmdSlotUnarchive(row.id)}
        >
          <svg viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <rect x="2.5" y="3.5" width="15" height="4" rx="1" />
            <path d="M4 7.5v8a1 1 0 0 0 1 1h10a1 1 0 0 0 1-1v-8M8 11h4" />
          </svg>
        </button>
      )}
    </div>
  )
}

function onFirstVisualLine(ta: HTMLTextAreaElement): boolean {
  const lh = parseFloat(getComputedStyle(ta).lineHeight) || 24
  return ta.scrollHeight <= lh * 1.5 || caretLine(ta) === 0
}

function onLastVisualLine(ta: HTMLTextAreaElement): boolean {
  const lh = parseFloat(getComputedStyle(ta).lineHeight) || 24
  const lines = Math.round(ta.scrollHeight / lh)
  return lines <= 1 || caretLine(ta) >= lines - 1
}

// Visual line of the caret, measured with a mirror span. Good enough for wrapped rows.
function caretLine(ta: HTMLTextAreaElement): number {
  const mirror = document.createElement('div')
  const cs = getComputedStyle(ta)
  for (const p of ['font', 'lineHeight', 'padding', 'width', 'letterSpacing', 'whiteSpace', 'wordBreak', 'overflowWrap'] as const) {
    mirror.style[p] = cs[p]
  }
  mirror.style.position = 'absolute'
  mirror.style.visibility = 'hidden'
  mirror.style.whiteSpace = 'pre-wrap'
  mirror.textContent = ta.value.slice(0, ta.selectionStart)
  const marker = document.createElement('span')
  marker.textContent = '​'
  mirror.appendChild(marker)
  document.body.appendChild(mirror)
  const lh = parseFloat(cs.lineHeight) || 24
  const line = Math.round(marker.offsetTop / lh)
  mirror.remove()
  return line
}
