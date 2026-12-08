import { useEffect, useRef, useState, type ReactNode } from 'react'
import { archivedInView, archiveOnScreen, archiveShown, setArchiveOlder, setArchivedShown, usePad } from '@hissypad/state'
import { cmdDeleteDone, todayShown } from '@hissypad/state'
import { setSlotFinder } from '@hissypad/state/hours'
import { copyText } from '../platform/clipboard'
import { DonePanel } from '../panels/Lists'
import { SearchPanel } from '../panels/Search'
import { CategoriesDialog, HoursSettingsDialog } from '../panels/Hours'
import { clearLog, dumpLog } from '@hissypad/state'
import { PadTabs } from '../pads/PadTabs'
import { CategoryList, CategoryTabs } from '../pads/CategoryTabs'
import { Account, SignInDialog, signOut } from './Account'
import { CaptureDialog } from './Capture'
import { ImportDialog } from './Import'
import { showToast, useToast } from './toast'
import { applyTheme, useTheme } from './theme'
import { MOD, isMacApp, macAsk } from '../platform/os'
import { bindDragRegions } from '../platform/dragRegions'
import { CategoryIcon, GearIcon, HoursIcon, PadIcon, PlusIcon, SearchIcon, SidebarIcon, TodayIcon } from './icons'
import { NowCard } from './NowCard'
import { SIDE, setSideWidth, toggleSide, toggleSideList, useDeskSide, type SideList } from './deskSide'

export type View = 'pad' | 'fresh' | 'category' | 'sort' | 'hours' | 'today' | 'deleted' | 'settings'

// Sort is no mode since 2026-12-04: it is a screen of the open pad, behind the button beside
// the pads' (PadTabs; the column's title in the Mac app, DeskHead).
const MODES: { view: 'pad' | 'hours' | 'today' | 'category'; label: string; title: string; icon: () => ReactNode }[] = [
  { view: 'hours', label: 'Hours', title: 'Hours: the day, one row per hour, with what each was for, what happened, and the lines you put in it', icon: HoursIcon },
  { view: 'today', label: 'Today', title: 'Today: the lines given to the day, the late ones, the hourly schedule, future dates and recurring items', icon: TodayIcon },
  { view: 'pad', label: 'Pad', title: 'Pad: the outline', icon: PadIcon },
  { view: 'category', label: 'Categories', title: "Categories: one category's lines from every pad, by pad, with the lines over and under them", icon: CategoryIcon },
]

// The Mac app's sidebar: `go` opens a pad or a category from whatever mode is on screen and
// ends in the mode that shows it.
export type Side = { go: (view: 'pad' | 'category', open: () => void) => void }

// `onCreate` opens the new item's card (the + beside Search). `onArchived` opens the Archive
// at one line: an archived line found in Search. With `side` (the Mac app) the same
// bar is a column at the left of the window: the modes as a list, with every pad and every
// category in it, and the account line at its foot.
export function TopBar({ view, onView, onCreate, onArchived, side }: { view: View; onView: (view: View) => void; onCreate: () => void; onArchived: (id: string) => void; side?: Side }) {
  const rows = usePad((s) => s.rows)
  const theme = useTheme((t) => t.theme)
  const toast = useToast((s) => s.text)
  const toastAt = useToast((s) => s.at)
  const setToast = showToast
  const logDialog = useRef<HTMLDialogElement>(null)
  const doneDialog = useRef<HTMLDialogElement>(null)
  const signInDialog = useRef<HTMLDialogElement>(null)
  const searchDialog = useRef<HTMLDialogElement>(null)
  const captureDialog = useRef<HTMLDialogElement>(null)
  const importDialog = useRef<HTMLDialogElement>(null)
  // The hour Search was opened for, from that hour's search button in Hours: the line
  // picked is put in it. Null for a search that goes to the line.
  const [assign, setAssign] = useState<string | null>(null)
  // Search opened while the Archive is on screen starts with the archived lines in (Kevin,
  // 2026-12-04: the Archive had a search of its own, archived lines only, until then).
  const [withArchived, setWithArchived] = useState(false)
  const openSearch = () => {
    setWithArchived(view === 'pad' && archiveShown())
    searchDialog.current?.showModal()
  }
  const search = useRef(openSearch)
  search.current = openSearch
  // The Archive in place of the pad: its older archives.
  const inArchive = usePad(archiveShown)
  const archiveOlder = usePad((s) => archiveOnScreen(s)?.older === true)
  useEffect(() => {
    setSlotFinder((slot) => {
      setAssign(slot)
      searchDialog.current?.showModal()
    })
    return () => setSlotFinder(null)
  }, [])
  const [logText, setLogText] = useState('')
  const [categories, setCategories] = useState(false)
  const [hoursSettings, setHoursSettings] = useState(false)

  useEffect(() => {
    applyTheme(theme)
    try { localStorage.setItem('hissypad.theme', theme) } catch { /* per-device */ }
    // The Mac app's window (its title bar, its menus) takes the same scheme.
    void macAsk({ type: 'theme', theme })
  }, [theme])

  // The Mac app's File menu (New Item, Search) and Settings' rows arrive as an event.
  const create = useRef(onCreate)
  create.current = onCreate
  useEffect(() => {
    const onMenu = (e: Event) => {
      if (document.querySelector('dialog[open]')) return
      const what = (e as CustomEvent<string>).detail
      if (what === 'new') create.current()
      else if (what === 'search') search.current()
      // Settings' rows (panels/Settings.tsx): the dialogs are here.
      else if (what === 'done') doneDialog.current?.showModal()
      else if (what === 'categories') setCategories(true)
      else if (what === 'hours') setHoursSettings(true)
      else if (what === 'capture') captureDialog.current?.showModal()
      else if (what === 'import') importDialog.current?.showModal()
      else if (what === 'signin') signInDialog.current?.showModal()
      else if (what === 'signout') void signOut()
      else if (what === 'log') { setLogText(dumpLog()); logDialog.current?.showModal() }
    }
    window.addEventListener('hissypad:menu', onMenu)
    return () => window.removeEventListener('hissypad:menu', onMenu)
  }, [])

  useEffect(() => {
    if (!toast) return
    const t = setTimeout(() => setToast(null), 5000)
    return () => clearTimeout(t)
  }, [toast, toastAt])

  // Cmd+K opens Search from any mode, a line being typed in included. Not over another
  // dialog. Going to a line found comes back to the pad.
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (!(e.metaKey || e.ctrlKey) || e.altKey || e.shiftKey || e.key.toLowerCase() !== 'k') return
      if (document.querySelector('dialog[open]')) return
      e.preventDefault()
      search.current()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const doneCount = Object.values(rows).filter((r) => r.deletedAt === null && r.done).length
  // Today's archived lines, and whether they are listed.
  const inDay = usePad((s) => s.dayId !== null && s.slotId === null && s.zoomId === null)
  const archived = usePad(archivedInView)
  const archivedShown = usePad((s) => s.dayArchivedShown)
  // Fresh start is a way of looking at the pad, and Sort a screen of it, so the switcher
  // still says Pad. Deleted is no mode: nothing in the switcher is lit there.
  const mode = view === 'fresh' || view === 'sort' ? 'pad' : view

  function deleteDone() {
    const n = cmdDeleteDone()
    setToast(n === 0 ? 'Nothing crossed out' : `Archived ${n} ${n === 1 ? 'line' : 'lines'}. ${MOD}+Z brings them back.`)
  }

  const tools = (
      <nav className="tools" aria-label="New item, search and more">
        <button type="button" className="icon" aria-label="New item" title="A new item: its words, its pad, its hour and its sub items" onClick={onCreate}>
          <PlusIcon />
        </button>
        <button type="button" className="icon" aria-label="Search" title={inArchive && view === 'pad' ? `Find a line in any pad or in the Archive (${MOD}+K)` : `Find a line in any pad (${MOD}+K)`} onClick={openSearch}>
          <SearchIcon />
        </button>
        {/* Settings (Kevin, 2026-12-01: a screen, where the hamburger's menu was). A second press goes back. */}
        <button type="button" className="icon" aria-label="Settings" aria-pressed={view === 'settings'} title="Settings: Done, Deleted, Categories, Hours, Fresh start, the theme, Capture, Import and the account" onClick={() => onView('settings')}>
          <GearIcon />
        </button>
      </nav>
  )
  const rest = (
    <>
      {/* The pad's notes at the top right, side by side: the day's archived lines shown or
          hidden (in Today), then Archive N completed. */}
      <span className="clear-row">
        {/* In Today: show or hide the day's archived lines. */}
        {view === 'pad' && inDay && archived > 0 && (
          <button type="button" className="clear-done" aria-pressed={archivedShown} onClick={() => setArchivedShown(!archivedShown, 'day')} title={archivedShown ? 'Leave the archived lines of the day out' : 'List the archived lines of the day too'}>
            {archivedShown ? 'Hide archived items' : `Show ${archived} archived ${archived === 1 ? 'item' : 'items'}`}
          </button>
        )}
        {/* In the Archive: its older archives. */}
        {view === 'pad' && inArchive && archiveOlder && (
          <button type="button" className="clear-done" onClick={() => setArchiveOlder(true)} title="The Archive opens on its last 30 days">Show older lines</button>
        )}
        {view === 'pad' && !inArchive && doneCount > 0 && (
          <button type="button" className="clear-done" onClick={deleteDone} title="Archive every crossed-out line in this pad (undo brings them back)">
            Archive {doneCount} completed
          </button>
        )}
      </span>
      {toast && <output className="toast" aria-live="polite">{toast}</output>}
      <DonePanel dialog={doneDialog} />
      <CaptureDialog dialog={captureDialog} />
      <ImportDialog dialog={importDialog} onDone={(said) => { onView('pad'); setToast(said) }} />
      <SignInDialog dialog={signInDialog} />
      {categories && <CategoriesDialog onClose={() => setCategories(false)} />}
      {hoursSettings && <HoursSettingsDialog onClose={() => setHoursSettings(false)} />}
      <SearchPanel dialog={searchDialog} onOpen={() => onView(todayShown() ? 'today' : 'pad')} onArchived={onArchived} assign={assign} withArchived={withArchived} onDone={() => { setAssign(null); setWithArchived(false) }} />
      <dialog ref={logDialog} className="import" aria-labelledby="log-title">
        <form method="dialog">
          <h2 id="log-title">Debug log</h2>
          <p>Every op with the rows it touched, undo and redo, selection, drag and sync events. Newest at the bottom. Turn off with <code>?debug=0</code>.</p>
          <textarea readOnly value={logText} rows={16} aria-label="Debug log text" />
          <div className="actions">
            <button type="button" onClick={() => { clearLog(); setLogText('') }}>Clear</button>
            <button type="button" onClick={() => void copyText(logText)}>Copy</button>
            <button type="submit" className="primary">Close</button>
          </div>
        </form>
      </dialog>
    </>
  )

  // The Mac app has no title bar of its own to double-click: the top of the sidebar and the
  // column's title stand in for it, and the app fills or restores its window.
  const desk = side !== undefined
  useEffect(() => {
    if (!desk) return
    const onDouble = (e: MouseEvent) => {
      const at = e.target as HTMLElement
      if (!at.closest?.('.side-top, .desk-head') && !at.matches?.('.top.side')) return
      if (at.closest('button, a, input, select, textarea, label, .more-menu, dialog')) return
      e.preventDefault()
      void macAsk({ type: 'titleDoubleClick' })
    }
    document.addEventListener('dblclick', onDouble)
    return () => document.removeEventListener('dblclick', onDouble)
  }, [desk])

  // The empty places where a title bar would be move the window (platform/dragRegions.ts).
  useEffect(() => (desk && isMacApp() ? bindDragRegions() : undefined), [desk])

  // The sidebar folds down to a rail of icons (⌘\, or its button) and its right edge drags.
  const closed = useDeskSide((d) => d.closed)
  const width = useDeskSide((d) => d.width)
  const folded = useDeskSide((d) => d.folded)
  useEffect(() => {
    if (!desk) return
    const onKey = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.altKey || e.shiftKey || e.key !== '\\') return
      e.preventDefault()
      toggleSide()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [desk])

  if (side) {
    const fold = (
      <button type="button" className="icon side-fold" aria-label={closed ? 'Show the sidebar' : 'Hide the sidebar'} aria-expanded={!closed} title={`${closed ? 'Show' : 'Hide'} the sidebar (${MOD}+\\)`} onClick={toggleSide}>
        <SidebarIcon />
      </button>
    )
    if (closed) {
      return (
        <header className="top side is-closed">
          <div className="side-rail">
            {fold}
            {tools}
            <nav className="side-modes" aria-label="Mode">
              {MODES.map((m) => (
                <button key={m.view} type="button" className="icon" aria-label={m.label} aria-current={mode === m.view ? 'page' : undefined} title={m.title} onClick={() => onView(m.view)}>
                  <m.icon />
                </button>
              ))}
            </nav>
          </div>
          {rest}
        </header>
      )
    }
    const item = (m: (typeof MODES)[number]) => (
      <button key={m.view} type="button" className="side-item" aria-current={mode === m.view ? 'page' : undefined} title={m.title} onClick={() => onView(m.view)}>
        <span className="glyph"><m.icon /></span>
        <span className="name">{m.label}</span>
      </button>
    )
    return (
      <header className="top side">
        <div className="side-top">
          <h1>HissyPad</h1>
          {tools}
          {fold}
        </div>
        <div className="side-nav">
          <NowCard onOpen={() => onView('hours')} />
          {item(MODES[0]!)}
          {item(MODES[1]!)}
          <SideHead list="pads" title="Pads" folded={folded.includes('pads')} />
          {!folded.includes('pads') && <PadTabs side={{ active: mode === 'pad', go: (open) => side.go('pad', open) }} />}
          <SideHead list="categories" title="Categories" folded={folded.includes('categories')} />
          {!folded.includes('categories') && <CategoryList active={mode === 'category'} go={(open) => side.go('category', open)} />}
        </div>
        <footer className="foot side-foot"><Account /></footer>
        <SideGrip width={width} />
        {rest}
      </header>
    )
  }

  return (
    <header className="top">
      <h1>HissyPad</h1>
      <div className="modes" role="group" aria-label="Mode">
        {MODES.map((m) => (
          <button key={m.view} type="button" aria-label={m.label} aria-pressed={mode === m.view} title={m.title} onClick={() => onView(m.view)}>
            <m.icon />
          </button>
        ))}
      </div>
      {tools}
      {/* Sort has no tabs: it deals the pad it was opened from. */}
      {mode === 'pad' && view !== 'sort' && <PadTabs onSort={() => onView('sort')} />}
      {mode === 'category' && <CategoryTabs />}
      {rest}
    </header>
  )
}

// A heading of the sidebar's lists: a press folds the list away under it or opens it again.
// Kept per device, like the sidebar's width.
function SideHead({ list, title, folded }: { list: SideList; title: string; folded: boolean }) {
  return (
    <h2 className={folded ? 'side-head is-folded' : 'side-head'}>
      <button type="button" aria-expanded={!folded} title={folded ? `Show ${title}` : `Hide ${title}`} onClick={() => toggleSideList(list)}>
        <span className="side-head-fold" aria-hidden="true">{folded ? '▸' : '▾'}</span>
        {title}
      </button>
    </h2>
  )
}

// The sidebar's right edge: drag it to make the sidebar wider or narrower, the arrow keys do
// the same, and a double click puts it back to the width it started with.
function SideGrip({ width }: { width: number }) {
  // Held in a ref too: a move can arrive before the press has drawn.
  const held = useRef(false)
  const [dragging, setDragging] = useState(false)
  const hold = (on: boolean) => { held.current = on; setDragging(on) }
  return (
    <div
      className={dragging ? 'side-grip is-dragging' : 'side-grip'}
      role="separator"
      aria-orientation="vertical"
      aria-label="Sidebar width"
      aria-valuemin={SIDE.min}
      aria-valuemax={SIDE.max}
      aria-valuenow={width}
      tabIndex={0}
      title="Drag to resize. Double-click for the usual width."
      onPointerDown={(e) => {
        if (e.button !== 0) return
        e.preventDefault()
        e.currentTarget.setPointerCapture?.(e.pointerId)
        hold(true)
      }}
      onPointerMove={(e) => { if (held.current) setSideWidth(e.clientX) }}
      onPointerUp={() => hold(false)}
      onPointerCancel={() => hold(false)}
      onDoubleClick={() => setSideWidth(SIDE.base)}
      onKeyDown={(e) => {
        if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return
        e.preventDefault()
        setSideWidth(width + (e.key === 'ArrowLeft' ? -SIDE.step : SIDE.step))
      }}
    />
  )
}
