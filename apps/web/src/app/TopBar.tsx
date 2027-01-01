import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { archivedInView, archiveOnScreen, archiveShown, setArchiveOlder, setArchivedShown, usePad } from '@hissypad/state'
import { cmdDeleteDone, doingCount, laterNowCount, laterShown, navCounts, todayScreenShown } from '@hissypad/state'
import { setSlotFinder } from '@hissypad/state/hours'
import { copyText } from '../platform/clipboard'
import { DonePanel } from '../panels/Lists'
import { SearchPanel } from '../panels/Search'
import { HoursSettingsDialog } from '../panels/Hours'
import { clearLog, dumpLog, setPullFinder, holdEditing, resumeEditing, useChatPlan, useThemeChoice } from '@hissypad/state'
import { PadTabs } from '../pads/PadTabs'
import { Account, SignInDialog, signOut } from './Account'
import { ShortcutsDialog } from './Shortcuts'
import { CaptureDialog } from './Capture'
import { TelegramDialog } from './Telegram'
import { FeedbackDialog } from './Feedback'
import { SuggestDialog } from './Suggest'
import { ChatDialog } from './Chat'
import { DevicesDialog, LeftDialog } from './Devices'
import { ConnectDialog } from './Connect'
import { BillingDialog } from './Billing'
import { ImportDialog } from './Import'
import { DeleteAccountDialog, ExportDialog } from './Data'
import { showToast, useToast } from './toast'
import { applyTheme } from './theme'
import { MOD, isMacApp, macAsk } from '../platform/os'
import { bindDragRegions } from '../platform/dragRegions'
import { BlocksIcon, CalendarIcon, DiaryIcon, DoingIcon, GearIcon, HoursIcon, PadIcon, PlusIcon, RemindIcon, SearchIcon, SidebarIcon, SortIcon, TodayIcon } from './icons'
import { NowCard, useNow } from './NowCard'
import { SIDE, setSideWidth, toggleSide, toggleSideList, useDeskSide, type SideList } from './deskSide'

// 'future' and 'remind' (Later's two halves; one view, 'later', for a few hours before) are
// views only with the sidebar (Kevin, 2026-12-11): without one they are tabs of the Today
// screen, and App turns the view into Today's.
// 'doing' is the Focus view (Kevin, 2026-12-23): the lines being done (panels/Doing.tsx).
// 'blocks' is Timeblock (Kevin, 2026-12-28): the day as blocks of hours, each given to a pad.
// 'diary' is the Diary (Kevin, 2026-12-29): free writing, a paragraph at a time (panels/Diary.tsx).
export type View = 'pad' | 'fresh' | 'sort' | 'hours' | 'blocks' | 'diary' | 'today' | 'future' | 'remind' | 'doing' | 'deleted' | 'tree' | 'settings'

// Sort was no mode from 2026-12-04, a screen of the open pad behind the button beside the
// pads' (PadTabs; the column's title in the Mac app, DeskHead). Since 2026-12-31 it is both:
// those buttons stay, and the nav has Sort as a view of its own again (SORT below).
// `name`: what the button is called when that is not its label (a pad's own button is Sort).
type Mode = { view: 'sort' | 'pad' | 'hours' | 'blocks' | 'diary' | 'today' | 'future' | 'remind' | 'doing'; label: string; name?: string; title: string; icon: () => ReactNode }
const MODES: { view: 'pad' | 'hours' | 'today'; label: string; title: string; icon: () => ReactNode }[] = [
  { view: 'hours', label: 'Hours', title: 'Hours: the day, one row per hour, with what each was for, what happened, and the lines you put in it', icon: HoursIcon },
  { view: 'today', label: 'Today', title: 'Today: the lines given to the day, the late ones, the hourly schedule, future dates and recurring items', icon: TodayIcon },
  { view: 'pad', label: 'Pads', title: 'Pads: the Inbox and each pad, one at a time', icon: PadIcon },
]
// Future and Remind, in the sidebar and its rail only, under Today (Kevin, 2026-12-11:
// "three tabs now after Hours"; one item, Later, for a few hours before: "a separate
// sidebar item"; a tab of the Today screen where there is no sidebar).
const FUTURE: Mode = { view: 'future', label: 'Future', title: 'Future: the lines given to a later day and the recurring items', icon: CalendarIcon }
const REMIND: Mode = { view: 'remind', label: 'Later', title: 'Later: the lines with a reminder, the ones that came and each day ahead', icon: RemindIcon }
// Focus, after them in the sidebar and after Today in the top bar (Kevin, 2026-12-23: "its own
// top-level view"; web and Mac only for now).
const DOING: Mode = { view: 'doing', label: 'Focus', title: 'Focus: every line that is being done, in any pad', icon: DoingIcon }
// Timeblock, right after Hours, which it sits beside (Kevin, 2026-12-28; web and Mac only for now).
const BLOCKS: Mode = { view: 'blocks', label: 'Timeblock', title: 'Timeblock: the day as blocks of hours, each given to one pad', icon: BlocksIcon }
// The Diary, after Focus (Kevin, 2026-12-29; web and Mac only for now).
const DIARY: Mode = { view: 'diary', label: 'Diary', title: 'Diary: free writing to think things through, a paragraph at a time. Enter locks a paragraph', icon: DiaryIcon }
// Sort, after the Diary (Kevin, 2026-12-31: "bring back the dedicated Sort view"): lines of
// every pad or of the pads picked, one card at a time, in order or at random.
const SORT: Mode = { view: 'sort', label: 'Sort', name: 'Sort view', title: 'Sort: lines of every pad or of the pads you pick, one card at a time, in order or at random', icon: SortIcon }
const TODAY_ALONE = 'Today: the lines given to the day, the hourly schedule, tonight and the late ones'

// The Mac app's sidebar: `go` opens a pad from whatever mode is on screen and
// ends in the mode that shows it.
// `pads` (the rail only): the list of pads as the page, since the rail has none, and
// `listing` whether that list is what is up.
export type Side = { go: (view: 'pad', open: () => void) => void; pads?: () => void; listing?: boolean }

// `onCreate` opens the new item's card (the + of the nav). `onArchived` opens the Archive
// at one line: an archived line found in Search. With `side` (the Mac app, and a browser on a wide window: `useDesk`) the same
// bar is a column at the left of the window: the modes as a list, with every pad and every
// category in it, and the account line at its foot.
//
// With no sidebar the Pads mode is two screens (Kevin, 2026-12-10): the list of pads, then
// a pad. `list` says the list is the one on screen (`on`), `back` goes to it from a pad, and
// `pads` is the Pads button of the nav, which App answers with whichever of the two was up
// last, or with the list when a pad is already on screen.
export type PadsList = { on: boolean; back: () => void; pads: () => void }
// `onSort` is the nav's Sort, the view of its own, and `sorting` whether that is the Sort on
// screen (`onView('sort')` is still Sort over the open pad, the pad's own button).
export function TopBar({ view, onView, onSort, sorting = false, onCreate, onArchived, side, list }: { view: View; onView: (view: View) => void; onSort: () => void; sorting?: boolean; onCreate: () => void; onArchived: (id: string) => void; side?: Side; list?: PadsList }) {
  const rows = usePad((s) => s.rows)
  const theme = useThemeChoice()
  const toast = useToast((s) => s.text)
  const toastAt = useToast((s) => s.at)
  const setToast = showToast
  const logDialog = useRef<HTMLDialogElement>(null)
  const doneDialog = useRef<HTMLDialogElement>(null)
  // (Its list is made only while it is open: it reads every crossed-out line of the table.)
  const [doneOpen, setDoneOpen] = useState(false)
  const signInDialog = useRef<HTMLDialogElement>(null)
  const shortcutsDialog = useRef<HTMLDialogElement>(null)
  const searchDialog = useRef<HTMLDialogElement>(null)
  const captureDialog = useRef<HTMLDialogElement>(null)
  const importDialog = useRef<HTMLDialogElement>(null)
  const exportDialog = useRef<HTMLDialogElement>(null)
  const deleteAccountDialog = useRef<HTMLDialogElement>(null)
  // The hour Search was opened for, from that hour's search button in Hours: the line
  // picked is put in it. Null for a search that goes to the line.
  const [assign, setAssign] = useState<string | null>(null)
  // The line Search was opened for, from the toolbar's Pull in: the line picked goes under it.
  const [under, setUnder] = useState<string | null>(null)
  // The line being typed in is noted first: the dialog takes the focus, and Esc gives the
  // caret back where it was (SearchPanel's onDone).
  const openSearch = () => {
    holdEditing()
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
      holdEditing()
      searchDialog.current?.showModal()
    })
    // The toolbar's Pull in: Search, opened to move the line found under that line.
    setPullFinder((id) => {
      setUnder(id)
      holdEditing()
      searchDialog.current?.showModal()
    })
    return () => { setSlotFinder(null); setPullFinder(null) }
  }, [])
  const [logText, setLogText] = useState('')
  const [hoursSettings, setHoursSettings] = useState(false)
  const [telegram, setTelegram] = useState(false)
  const [feedback, setFeedback] = useState(false)
  // Suggestions: of what Sort is on, or of the Inbox (Settings' row).
  const [suggest, setSuggest] = useState<'sort' | 'inbox' | null>(null)
  // An account whose plan has the chat gets it, with suggestions inside it (app/Chat.tsx).
  const chatPlan = useChatPlan()
  const [devices, setDevices] = useState(false)
  const [connectAi, setConnectAi] = useState(false)
  const [billing, setBilling] = useState(false)
  const account = usePad((s) => s.session?.user ?? null)

  useEffect(() => {
    applyTheme(theme)
    // The Mac app's window (its title bar, its menus) takes the same scheme.
    void macAsk({ type: 'theme', theme: theme.scheme })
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
      else if (what === 'done') { setDoneOpen(true); doneDialog.current?.showModal() }
      else if (what === 'hours') setHoursSettings(true)
      else if (what === 'capture') captureDialog.current?.showModal()
      else if (what === 'import') importDialog.current?.showModal()
      else if (what === 'export') exportDialog.current?.showModal()
      else if (what === 'delete-account') deleteAccountDialog.current?.showModal()
      else if (what === 'telegram') setTelegram(true)
      else if (what === 'feedback') setFeedback(true)
      else if (what === 'suggest') setSuggest('inbox')
      else if (what === 'suggest-sort') setSuggest('sort')
      else if (what === 'devices') setDevices(true)
      else if (what === 'connect') setConnectAi(true)
      else if (what === 'sync') setBilling(true)
      else if (what === 'signin') signInDialog.current?.showModal()
      else if (what === 'signout') void signOut()
      else if (what === 'shortcuts') shortcutsDialog.current?.showModal()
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
  const mode = view === 'sort' && sorting ? 'sort' : view === 'fresh' || view === 'sort' ? 'pad' : (view === 'future' || view === 'remind') && !side ? 'today' : view
  // A pad is on screen as itself: the Pads mode, and not its list of pads.
  const onPad = view === 'pad' && list?.on !== true && side?.listing !== true
  // Beside Today and Hours in the sidebar (Kevin, 2026-12-10): today's lines that wait for
  // an hour, and how many of the hours left today have a line to do. The day's key is read
  // so the numbers follow the day.
  const all = usePad((s) => s.all)
  const now = useNow()
  const counts = useMemo(() => navCounts(all, now), [all, now])
  // Beside Remind: its Now, the reminders that came and are still to do (its tab's number).
  const came = useMemo(() => {
    if (!side) return 0
    return laterNowCount(all)
  }, [all, now, side !== undefined])
  const doing = useMemo(() => doingCount(all), [all])
  const said = (m: Mode['view']): { n: string; title: string } | null =>
    m === 'doing' ? (doing > 0 ? { n: String(doing), title: `${doing} doing` } : null) :
    m === 'remind' ? (came > 0 ? { n: String(came), title: `${came} now` } : null)
    : m === 'today' ? (counts.waiting > 0 ? { n: String(counts.waiting), title: `${counts.waiting} to schedule` } : null)
    : m === 'hours' ? { n: `${counts.planned}/${counts.left}`, title: `${counts.planned} of ${counts.left} ${counts.left === 1 ? 'hour' : 'hours'} planned` }
    : null

  function deleteDone() {
    const n = cmdDeleteDone()
    setToast(n === 0 ? 'Nothing crossed out' : `Archived ${n} ${n === 1 ? 'line' : 'lines'}. ${MOD}+Z brings them back.`)
  }

  // The nav is Hours, Today, +, Pads, Settings, in that order, in the top bar, the sidebar
  // and its rail (Kevin, 2026-12-09). Search is the app's name itself (Kevin, 2026-12-16:
  // at the top right of Pads and a row of Settings before): the name with a search icon
  // after it is one button, in the top bar and at the top of the sidebar, and the rail,
  // which has no name, has the icon alone. ⌘K opens it from anywhere.
  const SEARCH_TITLE = `Find a line in any pad or in the Archive (${MOD}+K)`
  const brand = (
    <h1 className="brand">
      <button type="button" aria-label="Search" title={SEARCH_TITLE} onClick={openSearch}>
        <span className="word">HissyPad</span>
        <SearchIcon />
      </button>
    </h1>
  )
  const NEW_TITLE = 'A new item: its words, its pad, its hour and its sub items'
  const SETTINGS_TITLE = 'Settings: Done, Deleted, Hours, Fresh start, the theme, Capture, Import and the account'
  const rest = (
    <>
      {/* The pad's notes at the top right, side by side: the day's archived lines shown or
          hidden (in Today), then Archive N completed. */}
      <span className="clear-row">
        {/* In Today: show or hide the day's archived lines. */}
        {onPad && inDay && archived > 0 && (
          <button type="button" className="clear-done" aria-pressed={archivedShown} onClick={() => setArchivedShown(!archivedShown, 'day')} title={archivedShown ? 'Leave the archived lines of the day out' : 'List the archived lines of the day too'}>
            {archivedShown ? 'Hide archived items' : `Show ${archived} archived ${archived === 1 ? 'item' : 'items'}`}
          </button>
        )}
        {/* In the Archive: its older archives. */}
        {onPad && inArchive && archiveOlder && (
          <button type="button" className="clear-done" onClick={() => setArchiveOlder(true)} title="The Archive opens on its last 30 days">Show older lines</button>
        )}
        {onPad && !inArchive && doneCount > 0 && (
          <button type="button" className="clear-done" onClick={deleteDone} title="Archive every crossed-out line in this pad (undo brings them back)">
            Archive {doneCount} completed
          </button>
        )}
      </span>
      {toast && <output className="toast" aria-live="polite">{toast}</output>}
      <DonePanel dialog={doneDialog} open={doneOpen} onClose={() => setDoneOpen(false)} />
      <CaptureDialog dialog={captureDialog} />
      <ImportDialog dialog={importDialog} onDone={(said) => { onView('pad'); setToast(said) }} />
      <ExportDialog dialog={exportDialog} />
      <DeleteAccountDialog dialog={deleteAccountDialog} onExport={() => { deleteAccountDialog.current?.close(); exportDialog.current?.showModal() }} />
      <SignInDialog dialog={signInDialog} />
      <ShortcutsDialog dialog={shortcutsDialog} />
      {hoursSettings && <HoursSettingsDialog onClose={() => setHoursSettings(false)} />}
      <SearchPanel dialog={searchDialog} onOpen={() => onView(side && laterShown() ? usePad.getState().laterPart : todayScreenShown() ? 'today' : 'pad')} onArchived={onArchived} assign={assign} under={under} onDone={() => { setAssign(null); setUnder(null); resumeEditing() }} />
      {telegram && <TelegramDialog onClose={() => setTelegram(false)} />}
      {feedback && <FeedbackDialog onClose={() => setFeedback(false)} />}
      {suggest && (chatPlan ? <ChatDialog where={suggest} onClose={() => setSuggest(null)} /> : <SuggestDialog where={suggest} onClose={() => setSuggest(null)} />)}
      {devices && <DevicesDialog onClose={() => setDevices(false)} />}
      <LeftDialog onSignIn={() => signInDialog.current?.showModal()} />
      {connectAi && <ConnectDialog onClose={() => setConnectAi(false)} />}
      {billing && account && <BillingDialog onClose={() => setBilling(false)} user={{ id: account.id, email: account.email ?? null }} />}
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
    if (!desk || !isMacApp()) return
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
    const railItem = (m: Mode) => (
      <button key={m.view} type="button" className="icon" aria-label={m.name ?? m.label} aria-current={mode === m.view ? 'page' : undefined} title={m.view === 'today' ? TODAY_ALONE : m.title} onClick={() => (m.view === 'sort' ? onSort() : onView(m.view))}>
        <m.icon />
      </button>
    )
    if (closed) {
      return (
        <header className="top side is-closed">
          <div className="side-rail">
            {fold}
            <button type="button" className="icon" aria-label="Search" title={SEARCH_TITLE} onClick={openSearch}><SearchIcon /></button>
            <nav className="side-modes" aria-label="Mode">
              {railItem(MODES[0]!)}
              {railItem(BLOCKS)}
              {railItem(MODES[1]!)}
              {railItem(FUTURE)}
              {railItem(REMIND)}
              {railItem(DOING)}
              {railItem(DIARY)}
              {railItem(SORT)}
              <button type="button" className="icon" aria-label="New item" title={NEW_TITLE} onClick={onCreate}><PlusIcon /></button>
              {/* Pads: the list of pads as the page, since the rail has no list (Kevin, 2026-12-27). */}
              <button type="button" className="icon" aria-label={MODES[2]!.label} aria-current={mode === 'pad' ? 'page' : undefined} title="Pads: the list of pads" onClick={side.pads ?? (() => onView('pad'))}><PadIcon /></button>
              <button type="button" className="icon" aria-label="Settings" aria-current={view === 'settings' ? 'page' : undefined} title={SETTINGS_TITLE} onClick={() => onView('settings')}><GearIcon /></button>
            </nav>
          </div>
          {rest}
        </header>
      )
    }
    // The number is in the title too, as a pad's is: the button's name stays the mode's.
    const item = (m: Mode) => {
      const count = said(m.view)
      return (
        <button key={m.view} type="button" className="side-item" aria-label={m.name} aria-current={mode === m.view ? 'page' : undefined} title={count ? `${m.label}: ${count.title}` : m.view === 'today' ? TODAY_ALONE : m.title} onClick={() => (m.view === 'sort' ? onSort() : onView(m.view))}>
          <span className="glyph"><m.icon /></span>
          <span className="name">{m.label}</span>
          {count && <span className="n" aria-hidden="true">{count.n}</span>}
        </button>
      )
    }
    return (
      <header className="top side">
        <div className="side-top">
          {brand}
          {/* The new item's +, beside the fold (Kevin, 2026-12-10; a row of the nav before). */}
          <button type="button" className="icon side-new" aria-label="New item" title={NEW_TITLE} onClick={onCreate}><PlusIcon /></button>
          {fold}
        </div>
        <div className="side-nav">
          <NowCard onOpen={() => onView('hours')} />
          {item(MODES[0]!)}
          {item(BLOCKS)}
          {item(MODES[1]!)}
          {item(FUTURE)}
          {item(REMIND)}
          {item(DOING)}
          {item(DIARY)}
          {item(SORT)}
          <SideHead list="pads" title="Pads" folded={folded.includes('pads')} />
          {!folded.includes('pads') && <PadTabs side={{ active: mode === 'pad', go: (open) => side.go('pad', open) }} />}
          <button type="button" className="side-item side-settings" aria-current={view === 'settings' ? 'page' : undefined} title={SETTINGS_TITLE} onClick={() => onView('settings')}>
            <span className="glyph"><GearIcon /></span>
            <span className="name">Settings</span>
          </button>
        </div>
        <footer className="foot side-foot"><Account /></footer>
        <SideGrip width={width} />
        {rest}
      </header>
    )
  }

  const modeButton = (m: (typeof MODES)[number] | Mode) => (
    <button key={m.view} type="button" aria-label={'name' in m && m.name ? m.name : m.label} aria-pressed={mode === m.view} title={m.title} onClick={() => (m.view === 'pad' && list ? list.pads() : m.view === 'sort' ? onSort() : onView(m.view))}>
      <m.icon />
    </button>
  )
  return (
    <header className="top">
      {brand}
      <div className="modes" role="group" aria-label="Mode">
        {modeButton(MODES[0]!)}
        {modeButton(BLOCKS)}
        {modeButton(MODES[1]!)}
        {modeButton(DOING)}
        {modeButton(DIARY)}
        {modeButton(SORT)}
        <button type="button" className="create" aria-label="New item" title={NEW_TITLE} onClick={onCreate}><PlusIcon /></button>
        {modeButton(MODES[2]!)}
        {/* Settings (Kevin, 2026-12-01: a screen, where the hamburger's menu was). A second press stays there. */}
        <button type="button" aria-label="Settings" aria-pressed={view === 'settings'} title={SETTINGS_TITLE} onClick={() => onView('settings')}><GearIcon /></button>
      </div>
      {/* A pad's first row: its name, then Sort and the way back to the list of pads. The
          list itself is the page (App.tsx), and Sort and Fresh start have their own titles. */}
      {onPad && list && <PadTabs head={{ onBack: list.back, onSort: () => onView('sort') }} />}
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
