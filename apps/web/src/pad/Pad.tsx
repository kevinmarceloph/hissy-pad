import { FindBar, findAgain } from './Find'
import { KeyMenu } from './KeyMenu'
import { moveChoices, runLineAction, runLineKey, typeChoices } from './lineKeys'
import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { focusCards, hourCard, slotArchived, buildIndex, childrenOf, countLines, descendantIds, homeNumbers, listNumbers, pinDivider, slotShown } from '@hissypad/core'
import { archiveOnScreen, archiveShown, dayLabel, clearSelection, cursorFold, cursorMode, cursorSide, cursorStops, cursorToEdge, edit, isHeadStop, moveCursor, redo, selectAll, stepSelection, targets, toggleCursor, undo, usePad, visibleIds } from '@hissypad/state'
import {
  dayHeads, shownSlot, cmdAddAtTop, cmdAppendAtEnd, cmdCopySelection, cmdCutSelection, cmdDedent, cmdDeleteSelection, cmdIndent, cmdMove,
  cmdPasteAfterSelection, cmdToggleCollapsed, cmdToggleDone, cmdToggleNumbered,
} from '@hissypad/state'
import { Row } from './Row'
import { byKeys } from '../app/areas'
import { CardFab } from './CardFab'
import { setAddHandle } from './addHandle'
import { cmdAddAfterParent, cmdAddChild, cmdFocus, cmdMoveLineTo, focusShown, cmdPickBoomerang, moveFace, moveList, moveSaid } from '@hissypad/state'
import { cmdPickSlot } from '@hissypad/state/hours'
import { showToast } from '../app/toast'
import { ArchiveHead, SectionHead } from './Boomerangs'
import { useDrag } from './useDrag'
import { dayNow, everythingShown, forceSync, headKey, laterShown } from '@hissypad/state'
import { MOD } from '../platform/os'

// The placeholder row of a + drag, in the displayed list.
const NEW_ROW = '\u0000new'

// `embedded`: drawn inside the new item's card, over the lines under that item (the store is
// zoomed into it). No hint, no tail and no floating +: the card has its own way to add one.
// `undo` off: the screen it is in has its own Undo (Sort's Back) for Cmd+Z outside a field.
export function Pad({ embedded = false, undo: ownUndo = true }: { embedded?: boolean; undo?: boolean }) {
  const rows = usePad((s) => s.rows)
  // In an hour the lines are lifted out of their lists: their numbers are the ones they have at home.
  // (The table as the hour reads it: its archived lines alive, so they keep their numbers too.)
  // The same in Later, whose lines are lifted out of their pads.
  const home = usePad((s) => { const slot = shownSlot(s); return slot !== null ? slotShown(s.all, slot).table : laterShown(s) || everythingShown(s) ? s.all : null })
  // The Archive in place of the pad: a heading where the day of archiving changes, no way
  // to add a line from nothing, and no drag (its order is the order things were archived in).
  const arch = usePad(archiveOnScreen)
  const editing = usePad((s) => s.editing)
  const selection = usePad((s) => s.selection)
  const cursorId = usePad((s) => s.cursorId)
  // "/": the field that finds a line on this screen (Find.tsx).
  const [finding, setFinding] = useState(false)
  // M and T: a list to pick from, for the lines the keys act on.
  const [menu, setMenu] = useState<'move' | 'type' | null>(null)
  // A day in place of the pad (Hours' Today): its sections are folded away one by one.
  const folded = usePad((s) => s.folded)
  const dayShown = usePad((s) => (s.zoomId === null && s.slotId === null ? s.dayId : null))
  // (The line under the hand stays on screen in a folded section until it is let go of.)
  // (The Inbox's bottom section folds the same way.)
  // (Later's groups fold too, each by itself: a day ahead starts folded.)
  const turned = usePad((s) => (s.later ? s.laterTurned : null))
  // (All Items' pads fold too, each by itself.)
  const everyFolded = usePad((s) => (s.everything ? s.everythingFolded : null))
  const held = (folded.length > 0 || turned !== null || everyFolded !== null) ? `${editing?.id ?? ''}|${selection.join(' ')}` : ''

  const { index, visible, numbers } = useMemo(() => {
    const index = buildIndex(rows)
    const ids = visibleIds({ ...usePad.getState(), rows })
    const depth = new Map<string, number>()
    const walk = (parentId: string | null, d: number) => {
      for (const r of childrenOf(index, parentId)) {
        depth.set(r.id, d)
        walk(r.id, d + 1)
      }
    }
    walk(null, 0)
    return { index, visible: ids.map((id) => ({ id, depth: depth.get(id) ?? 0 })), numbers: home ? homeNumbers(home) : listNumbers(index) }
    // (A day's view leaves out the rows of its folded sections: visibleIds.)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, home, folded, turned, everyFolded, dayShown, held])

  const selectedSet = useMemo(() => new Set(selection), [selection])
  // Descendants of a selected line come along with it (move, cut, delete), so they get a
  // fainter wash than the line itself. A descendant that is selected on its own stays full.
  const selectedChildSet = useMemo(() => {
    const set = new Set<string>()
    for (const id of selection) for (const d of descendantIds(index, id)) if (!selectedSet.has(d)) set.add(d)
    return set
  }, [selection, selectedSet, index])
  const rowsRef = useRef<HTMLDivElement>(null)
  const { drag, onBulletPointerDown, onBulletClickCapture, onAddPointerDown, wasDrag } = useDrag(rowsRef)
  // Under the shared Today screen the + is that screen's: this pad's drag is how it is carried.
  useEffect(() => (embedded ? setAddHandle({ down: onAddPointerDown, dragged: wasDrag }) : undefined), [embedded, onAddPointerDown, wasDrag])
  const draggingSet = useMemo(() => {
    if (!drag) return new Set<string>()
    const set = new Set(drag.ids)
    for (const id of drag.ids) for (const d of descendantIds(index, id)) set.add(d)
    return set
  }, [drag, index])

  // Live reorder: while a drop target exists, the dragged rows are shown where they would
  // land, at the target depth, and everything else reflows around them. What you see is
  // what a release gives you.
  const displayed = useMemo(() => {
    const t = drag?.target
    // The floating + being carried: a placeholder shows where the new line would open.
    if (t && drag?.add) {
      const plain = visible.map((v) => ({ ...v, preview: false }))
      return [...plain.slice(0, t.gapIndex), { id: NEW_ROW, depth: t.depth, preview: true }, ...plain.slice(t.gapIndex)]
    }
    if (!t || draggingSet.size === 0) return visible.map((v) => ({ ...v, preview: false }))
    const anchors = visible.filter((v) => !draggingSet.has(v.id))
    const moving = visible.filter((v) => draggingSet.has(v.id))
    const base = moving[0]?.depth ?? 0
    const placed = moving.map((v) => ({ id: v.id, depth: v.depth - base + t.depth, preview: true }))
    return [...anchors.slice(0, t.gapIndex).map((v) => ({ ...v, preview: false })), ...placed, ...anchors.slice(t.gapIndex).map((v) => ({ ...v, preview: false }))]
  }, [visible, drag?.target, drag?.add, draggingSet])

  // A jump to a line (a sub-pad, a search hit, Sort's pad icon): bring it to the top of the window and flash it once.
  const reveal = usePad((s) => s.reveal)
  const padId = usePad((s) => s.padId)
  // Another pad drops the room a jump left (a jump that opens a pad sets it again after this).
  useEffect(() => { if (rowsRef.current) rowsRef.current.style.paddingBottom = '' }, [padId])
  useEffect(() => {
    if (!reveal) return
    const el = rowsRef.current?.querySelector<HTMLElement>(`.row[data-id="${reveal.id}"]`)
    if (!el) return
    // A line an edit moved (keepInView: a dedent): only when it ended off screen, under the
    // top bar or behind the toolbar, and then to the middle, with no flash.
    if (reveal.soft) {
      const at = el.getBoundingClientRect()
      const top = document.querySelector('.topbar')?.getBoundingClientRect().bottom ?? 0
      const bottom = document.querySelector('.selwrap')?.getBoundingClientRect().top ?? window.innerHeight
      if (at.top < Math.max(0, top) || at.bottom > Math.min(window.innerHeight, bottom)) el.scrollIntoView?.({ block: 'center', behavior: 'smooth' })
      return
    }
    // Room under the last line, so a line near the end can still reach the top.
    const box = rowsRef.current!
    box.style.paddingBottom = ''
    const room = window.innerHeight - (box.getBoundingClientRect().bottom - el.getBoundingClientRect().top)
    if (room > 0) box.style.paddingBottom = `${Math.ceil(room)}px`
    el.scrollIntoView?.({ block: 'start', behavior: 'smooth' })
    el.animate?.([{ background: 'var(--accent-soft)' }, { background: 'transparent' }], { duration: 1200, easing: 'ease-out' })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reveal?.n])

  // FLIP: rows that moved since the last layout slide from their old spot (drag only).
  const prevTops = useRef(new Map<string, number>())
  useLayoutEffect(() => {
    const root = rowsRef.current
    if (!root) return
    const els = root.querySelectorAll<HTMLElement>('.row[data-id]')
    const next = new Map<string, number>()
    for (const el of els) {
      const top = el.offsetTop
      next.set(el.dataset.id!, top)
      const prev = prevTops.current.get(el.dataset.id!)
      if (drag && prev !== undefined && prev !== top) {
        el.style.transition = 'none'
        el.style.transform = `translateY(${prev - top}px)`
        requestAnimationFrame(() => {
          el.style.transition = 'transform 140ms ease'
          el.style.transform = ''
        })
      }
    }
    prevTops.current = next
  })

  // The cursor is kept in view as the keys move it.
  useEffect(() => {
    if (cursorId === null || !document.documentElement.classList.contains('has-keys')) return
    const at = isHeadStop(cursorId) ? `[data-head="${CSS.escape(cursorId.slice(5))}"]` : `.row[data-id="${CSS.escape(cursorId)}"]`
    rowsRef.current?.querySelector(at)?.scrollIntoView?.({ block: 'nearest' })
  }, [cursorId])

  // Selection-mode keys live on the window; they bail whenever a text field has focus.
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      const t = e.target as HTMLElement
      // An open dialog has its own keys. A closed one still has the focus for a moment after
      // Esc, until it is taken off the page: a key pressed then is the lines' (2026-12-25).
      const inField = t.closest?.('textarea, input, [contenteditable="true"], dialog[open]:not(.create):not(.focus)')
      const mod = e.metaKey || e.ctrlKey
      // Cmd+S: swallow the browser's save dialog and sync now instead.
      if (mod && e.key.toLowerCase() === 's') {
        e.preventDefault()
        forceSync()
        return
      }
      if (!inField && mod && e.key.toLowerCase() === 'z' && ownUndo) {
        e.preventDefault()
        if (e.shiftKey) redo()
        else undo()
        return
      }
      if (inField) return
      // A control of the nav or the toolbar that the keyboard went to (F6) has the keys.
      if (!mod && byKeys(t)) return
      const { selection, cursorId } = usePad.getState()
      // Where there is no Normal mode (Sort, whose arrows deal the card) the keys are the
      // selection's alone, as they were.
      const normal = cursorMode()
      if (mod && e.key.toLowerCase() === 'a' && !embedded) {
        e.preventDefault()
        selectAll()
        return
      }
      // A control that has the focus (a button of the sidebar, a tab) keeps its own Space
      // and Enter. A line's own bullet or box is no such control: it is the line.
      if (!normal && selection.length === 0) return
      // "/" finds a line on this screen, and Cmd+G goes on to the next one that holds the words.
      if (normal && e.key === '/' && !mod && !e.altKey) {
        e.preventDefault()
        setFinding(true)
        return
      }
      if (normal && mod && e.key.toLowerCase() === 'g') {
        if (findAgain(e.shiftKey ? -1 : 1)) e.preventDefault()
        return
      }
      const onControl = !!t.closest?.('button, a, select, summary, [role="button"], [role="tab"]') && !t.closest?.('.row')
      // Normal mode: nothing selected, the cursor on a line. A command acts on that line.
      const acts = targets().length > 0
      // A letter acts on the selected lines, or on the line under the cursor (phase 7):
      // the toolbar's actions by their letters, M for Move to… and T for the line's type.
      if (normal && acts && !mod && !e.altKey && !onControl && e.key.length === 1) {
        // (Caps Lock is no Shift: O is the letter with Shift held.)
        const k = e.shiftKey ? e.key.toUpperCase() : e.key.toLowerCase()
        if (k === 'm' || k === 't') {
          e.preventDefault()
          setMenu(k === 'm' ? 'move' : 'type')
          return
        }
        if (runLineKey(k)) {
          e.preventDefault()
          return
        }
      }
      switch (e.key) {
        case 'ArrowUp':
        case 'ArrowDown': {
          const dir = e.key === 'ArrowUp' ? -1 : 1
          e.preventDefault()
          if (e.altKey || (mod && e.shiftKey)) cmdMove(dir < 0 ? 'up' : 'down')
          else if (normal) moveCursor(dir, e.shiftKey)
          else stepSelection(dir, e.shiftKey)
          break
        }
        case 'Home':
        case 'End':
          if (mod || e.altKey || e.shiftKey || !normal) break
          e.preventDefault()
          cursorToEdge(e.key === 'Home' ? -1 : 1)
          break
        case 'ArrowLeft':
        case 'ArrowRight':
          // As a tree has them: Left folds (or goes to the line this one is under), Right
          // opens (or goes to the first sub item). On a heading they fold and open its section.
          if (onControl || mod || e.altKey || e.shiftKey || !normal) break
          e.preventDefault()
          cursorSide(e.key === 'ArrowLeft' ? -1 : 1)
          break
        case ' ':
          // Space: the line under the cursor joins the selection, or leaves it. A heading
          // has nothing to select: Space folds or opens it, as Enter does.
          if (onControl || mod || e.altKey || !normal) break
          e.preventDefault()
          if (isHeadStop(cursorId)) cursorFold()
          else toggleCursor()
          break
        case 'Enter':
          if (onControl && !mod && !e.altKey) break
          if (normal && !mod && !e.altKey && isHeadStop(cursorId)) {
            e.preventDefault()
            cursorFold()
            break
          }
          // A screen with no line on it (a new pad, an hour's empty card): Enter starts one.
          if (normal && !mod && !e.altKey && !acts && !archiveShown() && cursorStops().length === 0 && !document.querySelector('[aria-modal="true"]')) {
            e.preventDefault()
            cmdAppendAtEnd()
            break
          }
          if (!acts) break
          e.preventDefault()
          if (mod) cmdToggleDone()
          else if (e.altKey && e.shiftKey) cmdAddAfterParent()
          else if (e.altKey) cmdAddChild()
          else edit(cursorId ?? selection[0]!, 'end')
          break
        case 'Escape':
          // Select mode back to Normal: the lines are let go of and the cursor stays. In
          // Normal mode Esc is not taken, so a dialog the pad is drawn in (the new item's
          // card) closes at it; with lines selected it stays open, as before.
          if (selection.length === 0) break
          e.preventDefault()
          clearSelection()
          break
        case 'Tab':
          if (!acts) break
          e.preventDefault()
          if (e.shiftKey) cmdDedent()
          else cmdIndent()
          break
        case 'Backspace':
        case 'Delete':
          if (!acts) break
          e.preventDefault()
          // With Shift: Delete, not Archive.
          if (e.shiftKey && normal) runLineAction('trash')
          else cmdDeleteSelection()
          break
        case '.':
          if (mod) {
            e.preventDefault()
            cmdToggleCollapsed()
          }
          break
        case '7':
        case '&':
          if (mod && e.shiftKey) {
            e.preventDefault()
            cmdToggleNumbered()
          }
          break
        case 'c':
        case 'C':
          if (mod && e.shiftKey && normal && acts) {
            e.preventDefault()
            runLineAction('copyLink')
            break
          }
          // In Normal mode the line under the cursor, unless words of the page are marked.
          if (mod && acts && (selection.length > 0 || (window.getSelection()?.isCollapsed ?? true))) {
            e.preventDefault()
            cmdCopySelection()
          }
          break
        case 'x':
        case 'X':
          // In Normal mode the line under the cursor, unless words of the page are marked.
          if (mod && acts && (selection.length > 0 || (window.getSelection()?.isCollapsed ?? true))) {
            e.preventDefault()
            cmdCutSelection()
          }
          break
      }
    }
    function onPaste(e: ClipboardEvent) {
      const t = e.target as HTMLElement
      if (t.closest?.('textarea, input, dialog[open]:not(.create):not(.focus)')) return
      if (targets().length === 0) return
      const text = e.clipboardData?.getData('text/plain') ?? ''
      if (!text) return
      e.preventDefault()
      cmdPasteAfterSelection(text)
    }
    // The Mac app's Line and Go menus (apps/mac) arrive as the event its File menu sends:
    // `line:` and an action's id, `line:move`, `line:type`, and `find`.
    function onMenu(e: Event) {
      if (document.querySelector('dialog[open]')) return
      const what = (e as CustomEvent<string>).detail
      if (what === 'find') return setFinding(true)
      if (typeof what !== 'string' || !what.startsWith('line:') || targets().length === 0) return
      const id = what.slice(5)
      if (id === 'move' || id === 'type') setMenu(id)
      else runLineAction(id)
    }
    window.addEventListener('hissypad:menu', onMenu)
    window.addEventListener('keydown', onKey)
    window.addEventListener('paste', onPaste)
    return () => {
      window.removeEventListener('hissypad:menu', onMenu)
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('paste', onPaste)
    }
  }, [])

  // The rule under the pinned lines, in a pad as itself (not in a card or an open hour).
  // In a day's view (Today, in Hours): its headings, each before the row it goes over, or
  // after the last row (a folded section with nothing shown under it). A press folds or opens.
  // In the Inbox as itself: the heading of its bottom section, the lines with a time.
  const sections = useMemo(() => dayHeads({ ...usePad.getState(), rows }), [dayShown, rows, folded, turned, everyFolded, held])
  // (In Later the same list has its groups' headings, Now and each day ahead, and Recurring.)
  const laterOn = usePad((s) => laterShown(s))
  // The + carried under a heading (the top of a section of Today or Later): the headings of
  // its gap up to that one are drawn over the placeholder, the rest under it.
  const carried = useMemo(() => {
    const at = drag?.add && drag.target && drag.into ? displayed.findIndex((d) => d.id === NEW_ROW) : -1
    if (at < 0 || !sections) return null
    const nextId = displayed[at + 1]?.id ?? null
    const heads = sections.get(nextId) ?? []
    const cut = heads.findIndex((h) => headKey(h) === drag!.into) + 1
    return cut > 0 ? { nextId, over: heads.slice(0, cut), under: heads.slice(cut) } : null
  }, [drag?.add, drag?.target, drag?.into, displayed, sections])
  const onHead = (h: { section: string; group?: string }) => cursorId === `head:${headKey(h as Parameters<typeof headKey>[0])}` && cursorMode()
  const headsOver = (id: string | null) => (carried && id === NEW_ROW ? carried.over : carried && id === carried.nextId ? carried.under : sections?.get(id))
  const everyOn = usePad((s) => everythingShown(s))
  const pinEnd = useMemo(() => ((embedded && !sections) || arch || laterOn || everyOn ? null : pinDivider(displayed, rows)), [embedded, sections, arch, laterOn, everyOn, displayed, rows])
  // In an open hour (Hours' one-hour screen): the current item (the first line not done) and what is under it, as a card.
  const hourOpen = usePad((s) => (s.zoomId === null ? s.slotId : null))
  const table = usePad((s) => s.all)
  // In a focus: every focused line and what is under it, a card each (no round buttons over them: the toolbar is there).
  const focusing = usePad(focusShown)
  const card = useMemo(
    () => {
      const drawn = displayed.filter((d) => d.id !== NEW_ROW)
      return embedded && focusing ? focusCards(drawn) : embedded && hourOpen !== null ? hourCard(drawn, rows, slotArchived(table, hourOpen)) : null
    },
    [embedded, focusing, hourOpen, displayed, rows, table],
  )
  // The rows are memoized: the hour and the day it is are handed to them, so their chips are
  // drawn again whenever the pad is and the clock has moved on.
  const clockKey = `${Math.floor(Date.now() / 3_600_000)} ${dayNow().day} ${dayNow().start}`
  const lone = visible.length === 1 && rows[visible[0]!.id]!.text === ''

  return (
    <section className="pad" aria-label={embedded ? 'Sub items' : 'Pad'}>
      <div className="rows" role="tree" aria-multiselectable="true" ref={rowsRef}>
        {displayed.map(({ id, depth, preview }) => (
          <Fragment key={id}>
          {headsOver(id)?.map((h) => <SectionHead key={headKey(h)} head={h} cursor={onHead(h)} />)}
          {arch?.heads.has(id) && <ArchiveHead label={dayLabel(arch.heads.get(id)!)} first={arch.tops[0] === id} />}
          {/* Over the hour's card, at its right: the round buttons Sort's and the new item's have. */}
          {hourOpen !== null && (card?.get(id) === 'first' || card?.get(id) === 'only') && (
            <div className="card-tools">
              <CardFab
                slot={rows[id]!.slot}
                due={rows[id]!.due}
                onHour={() => cmdPickSlot([id])}
                onBoomerang={() => cmdPickBoomerang([id])}
                places={moveList()}
                face={moveFace(table, [id])}
                onMove={(p) => { const n = cmdMoveLineTo(id, p); if (n) showToast(p.none ? `${moveSaid(n, p.label)} ${MOD}+Z undoes it.` : `Moved to “${p.label}”. ${MOD}+Z undoes it.`) }}
                onFocus={() => showToast(cmdFocus([id]) ?? null)}
              />
            </div>
          )}
          {id === NEW_ROW ? (
            <div className="new-row" style={{ '--depth': depth } as React.CSSProperties} aria-hidden="true">+</div>
          ) : (
          <Row
            row={rows[id]!}
            depth={depth}
            childCount={childrenOf(index, id).length}
            foldCount={countLines(childrenOf(index, id))}
            editing={editing}
            selected={selectedSet.has(id)}
            cursor={id === cursorId && cursorMode()}
            selectedChild={selectedChildSet.has(id)}
            number={numbers.get(id) ?? null}
            dragging={preview ? false : draggingSet.has(id)}
            preview={preview}
            card={card?.get(id) ?? null}
            clock={clockKey}
            onBulletPointerDown={onBulletPointerDown}
            onBulletClickCapture={onBulletClickCapture}
          />
          )}
          {id === pinEnd && <div className="pin-divider" role="separator" aria-label="Pinned lines end here" />}
          </Fragment>
        ))}
        {headsOver(null)?.map((h) => <SectionHead key={headKey(h)} head={h} cursor={onHead(h)} />)}
      </div>
      {finding && <FindBar onClose={() => setFinding(false)} />}
      {menu && <KeyMenu title={menu === 'move' ? 'Move to…' : 'Line type'} choices={menu === 'move' ? moveChoices() : typeChoices()} onClose={() => setMenu(null)} />}
      {drag && (
        <div className="drag-ghost" style={{ left: drag.x + 12, top: drag.y - 10 }} aria-hidden="true">
          {drag.count > 1 ? `${drag.count} lines` : drag.label}
        </div>
      )}
      {arch && visible.length === 0 && <p className="hint">{arch.older ? 'Nothing was archived in the last 30 days. The older lines are behind “Show older lines”.' : 'Nothing is archived. A line you archive is kept here: still found by Search, still yours to edit, and moved back to a pad whenever you like.'}</p>}
      {arch && visible.length > 0 && <p className="hint">Archived lines, the newest first. Edit one where it is; Move to… or Hour… takes it out of the Archive.</p>}
      {lone && !embedded && !arch && (
        <p className="hint">
          Type anything. <kbd>Enter</kbd> for a new line, <kbd>Tab</kbd> to nest, <kbd>Esc</kbd> to select a line,
          {' '}<kbd>{MOD}</kbd>+<kbd>Enter</kbd> to cross it out, <kbd>{MOD}</kbd>+<kbd>Shift</kbd>+<kbd>7</kbd> to number it. Paste an outline and it keeps its shape.
        </p>
      )}
      {!embedded && !arch && <button type="button" className="tail" aria-label="Add a line at the end" onClick={cmdAppendAtEnd} />}
      {/* Phone width only (CSS), like the phone app's +: a tap adds a line at the top, a drag
          carries it onto the pad and adds the line where it is let go. Away while a line is
          being edited or lines are selected: the toolbar's floating buttons sit there then. */}
      {!embedded && !arch && !editing && selection.length === 0 && (
        <button
          type="button"
          className="fab-add"
          aria-label="Add a line at the top"
          title="Add a line at the top. Drag it onto the pad to add the line there."
          style={drag?.add ? { opacity: 0.35 } : undefined}
          onPointerDown={onAddPointerDown}
          onClickCapture={onBulletClickCapture}
          onClick={() => {
            cmdAddAtTop()
            window.scrollTo?.({ top: 0 })
          }}
        >
          +
        </button>
      )}
    </section>
  )
}
