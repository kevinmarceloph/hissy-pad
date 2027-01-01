import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react'
import { cursorHead, sectionSortScope, closeFocus, focusShown, doingShown, openFocus, todayScreenShown, todayShown, laterShown, openLater, openPad, openToday, openEverything, everythingShown, sortRootScope, cmdSortBegin, cmdSortMix, sortMixing, setSortScope, cmdOpenHit, padName as padNameOf, archiveShown, clearSelection, stopEditing, cmdSortClose, setSortOpener, cardIdFrom, cmdOpenArchiveHit, openArchive, cmdApplyBoomerang, SORT_PICKER_TITLE, cmdCreateBegin, cmdCapturedCardBegin, whenLineHere, takeCaptured, dismissStorageError, isFirstRun, loadPad, resumeEditing, setSortMode, setBoomerangPickerOpener, targetDue, targetsOut, usePad, useGate } from '@hissypad/state'
import { parseSpot, parseSpotPath, spotHash, spotPath, type PadId, type Spot } from '@hissypad/core'
import { Pad } from '../pad/Pad'
import { SelectionBar } from '../pad/SelectionBar'
import { TopBar, type View } from './TopBar'
import { DeskHead } from './DeskHead'
import { Tree } from '../panels/Tree'
import { Account } from './Account'
import { IntroDialog } from './Intro'
import { Joining } from './Joining'
import { UpdateNeeded } from './UpdateNeeded'
import { PullToRefresh } from './PullToRefresh'
import { FreshStart } from '../pads/FreshStart'
import { PadsPage } from '../pads/PadsPage'
import { Sort } from '../panels/Sort'
import { Deleted } from '../panels/Deleted'
import { Settings } from '../panels/Settings'
import { CreateDialog } from '../panels/Create'
import { FocusDialog } from '../panels/Focus'
import { Doing } from '../panels/Doing'
import { Diary } from '../panels/Diary'
import { BoomerangDialog, Hours, preloadHours, SlotDialog } from '../panels/Hours'
import {
  cmdApplySlot, openHours, setSlotPickerOpener, targetSlot,
} from '@hissypad/state/hours'
import { showToast } from './toast'
import { SIDE, useDesk, useDeskSide } from './deskSide'
import { MOD, isMacApp, macShell } from '../platform/os'
import { CAPTURE_DONE, CAPTURE_WINDOW, expectedCard } from '../capture/share'
import { CARD_EVENT } from '../platform/mac'

// The address says where the app is (core/spot.ts): the mode, the pad, the hour. A link, a
// bookmark and a reload open the same screen, and the browser's Back goes through them.
const VIEW_OF: { [K in Spot['to']]: View } = { hours: 'hours', today: 'today', future: 'future', remind: 'remind', pads: 'pad', pad: 'pad', line: 'pad', archive: 'pad', all: 'pad', search: 'pad', focus: 'pad', doing: 'doing', blocks: 'blocks', diary: 'diary', sort: 'sort', deleted: 'deleted', tree: 'tree', settings: 'settings' }
// In a browser a place is the address's path (/pad/inbox) since 2026-12-15 (Kevin: "No more
// fragments"); after the # it was for two days, and such a link still opens: the # is read
// first, then written away. The Mac app keeps the #: its page is a file the shell serves
// (app://hissypad/), an installed shell knows no path but /, and its menus say `location.hash`.
const inPath = (): boolean => !isMacApp()
const spotInAddress = (): Spot | null => parseSpot(location.hash) ?? (inPath() ? parseSpotPath(location.pathname) : null)
const addressOf = (spot: Spot): string => (inPath() ? spotPath(spot) + location.search : spotHash(spot))
// Whether the address says this place already, in the form this window writes.
const addressIs = (spot: Spot): boolean => (inPath() ? location.pathname === spotPath(spot) && parseSpot(location.hash) === null : location.hash === spotHash(spot))
const spotAtStart = spotInAddress
// With no sidebar the Pads mode is two screens (Kevin, 2026-12-10): the list of pads (#pads),
// then a pad (#pad/…). With the sidebar the list is the sidebar, and both addresses are the pad.
const listFor = (place: Spot | null): boolean => !(place && (place.to === 'pad' || place.to === 'archive' || place.to === 'all' || place.to === 'line' || place.to === 'focus'))
// What the address changes without a step of the browser's history, for this long after the
// app took a place from it (a link, Back): whatever settles then is still that same step.
const SETTLE_MS = 300
// How long after G its letter is still a place to go.
const GO_MS = 1500
type Hour = { day: string; hour: number }
const TITLES: Record<Exclude<Spot['to'], 'pad' | 'line' | 'sort' | 'search' | 'focus'>, string> = { hours: 'Hours', today: 'Today', future: 'Future', remind: 'Later', pads: 'Pads', archive: 'Archive', all: 'All Items', deleted: 'Deleted', tree: 'Full tree', settings: 'Settings', doing: 'Focus', blocks: 'Timeblock', diary: 'Diary' }

// A sign-in that has not read the account yet draws nothing else (Kevin, 2026-12-12): the
// shell is not mounted, so no key, address or timer of it runs on rows that are about to change.
export function App() {
  const joining = usePad((s) => s.joining)
  // A build the server has said is too old draws that and nothing else (state's floor.ts).
  const block = useGate((s) => s.block)
  if (block) return <UpdateNeeded block={block} />
  return joining ? <Joining /> : <Shell />
}

// What the page says while a captured line's card is on its way: the capture page's own
// words, drawn where that page has them (.card-wait), so the two read as one screen.
const CARD_WAIT = 'Adding to your Inbox…'

function Shell() {
  const load = usePad((s) => s.load)
  const storageError = usePad((s) => s.storageError)
  const padId = usePad((s) => s.padId)
  // The place the address named when the page opened: the mode at once, the rest (a pad, a
  // line, the Archive) once the rows are there.
  const asked = useRef<Spot | null | undefined>(undefined)
  if (asked.current === undefined) asked.current = spotAtStart()
  const [view, setViewState] = useState<View>((): View => (asked.current ? VIEW_OF[asked.current.to] : 'hours'))
  // The hour the Hours mode is on; null follows the clock.
  const [at, setAtState] = useState<Hour | null>(() => (asked.current?.to === 'hours' ? asked.current.at : null))
  const hour = useRef(at)
  hour.current = at
  const setAt = (slot: Hour | null) => { hour.current = slot; setAtState(slot) }
  // Where Settings was opened from: its Back goes there.
  const before = useRef<View>('pad')
  // Whether the Pads mode is on its list of pads, not on a pad. Only read where there is no
  // sidebar, or only its rail. It starts on the list: the pad is the second screen.
  const [listing, setListingState] = useState(() => listFor(asked.current ?? null))
  const listed = useRef(listing)
  const desk = useDesk()
  const wide = useRef(desk)
  wide.current = desk
  // The Pads mode is a list and then a pad wherever the sidebar's list of pads is not on
  // screen: with no sidebar, and with the sidebar folded down to its rail (Kevin,
  // 2026-12-27: no way to another pad from the rail before).
  const railed = useDeskSide((d) => d.closed)
  const twoScreens = !desk || railed
  const paged = useRef(twoScreens)
  paged.current = twoScreens
  // G was pressed, and when: the next letter within GO_MS is where to go.
  const goKey = useRef<number | null>(null)
  const shown = useRef(view)
  shown.current = view
  const setListing = (on: boolean) => {
    if (listed.current === on) return
    listed.current = on
    setListingState(on)
  }
  // With the sidebar open a pad is what the Pads mode shows, so folding it (or a window
  // made too narrow for it) leaves that pad up: the list is a press away.
  const wasPaged = useRef(twoScreens)
  useLayoutEffect(() => {
    if (twoScreens && !wasPaged.current) setListing(false)
    wasPaged.current = twoScreens
  }, [twoScreens])
  // Going to the Pads mode shows a pad (a line found, a card's pad, Sort's way out), unless
  // `keep` says to leave the mode on whichever of its two screens it was (the nav's button).
  const setView = (asked: View, keep = false) => {
    const now = shown.current
    // Settings pressed while it is up stays (Kevin, 2026-12-15; it went back before).
    const next = asked
    if (next === 'settings' && now !== 'settings') before.current = now === 'fresh' || now === 'deleted' || now === 'tree' ? 'pad' : now
    if (next === 'pad' && !keep) { listed.current = false; setListingState(false) }
    // The nav's Hours is the hour it is now, as the Mac app's menu has it.
    if (next === 'hours') setAt(null)
    shown.current = next
    setViewState(next)
  }
  // The nav's Sort (Kevin, 2026-12-31): the Sort view, dealing what the device has it set to.
  // A press while it is up leaves the cards as they are. Each deal is another Sort screen.
  const [deal, setDeal] = useState(0)
  const sortView = () => {
    if (shown.current === 'sort' && sortMixing()) return
    stopEditing()
    clearSelection()
    cmdSortMix()
    setDeal((n) => n + 1)
  }
  // The nav's Pads: back to whichever screen the mode was on, and from a pad to the list.
  const showPads = () => {
    if (shown.current !== 'pad') return setView('pad', true)
    stopEditing()
    clearSelection()
    setListing(true)
  }

  // Where the app is, as a place: the mode from here, the pad and the tab from the store.
  const here = (): Spot => {
    const s = usePad.getState()
    const v = shown.current
    // A few lines alone on the screen, over whichever mode they were focused from.
    // (Not the Focus view's own lines, the ones being done: that is a mode, said below.)
    if (focusShown(s) && !s.doing && s.focused!.length <= 50) return { to: 'focus', ids: [...s.focused!] }
    if (v === 'doing') return { to: 'doing' }
    if (v === 'blocks') return { to: 'blocks' }
    if (v === 'diary') return { to: 'diary' }
    if (v === 'hours') return { to: 'hours', at: hour.current }
    if (v === 'today') return !wide.current && laterShown(s) ? { to: s.laterPart } : { to: 'today' }
    if (v === 'future' || v === 'remind' || v === 'deleted' || v === 'tree' || v === 'settings') return { to: v }
    if (v === 'sort') {
      const scope = sortRootScope()
      return scope.kind === 'day' ? { to: 'sort', day: true } : scope.kind === 'everything' ? { to: 'sort', all: true } : scope.kind === 'mix' ? { to: 'sort', mix: true } : scope.kind === 'pad' ? { to: 'sort', pad: s.padId } : { to: 'sort' }
    }
    if (paged.current && listed.current) return { to: 'pads' }
    return archiveShown(s) ? { to: 'archive' } : everythingShown(s) ? { to: 'all' } : { to: 'pad', pad: s.padId }
  }
  // The address follows the app: written after every render that moved it. A step of the
  // browser's history for each place, so Back goes to the screen before; none for the hours
  // gone through in Hours (Back leaves the mode), nor while a place the address named is
  // still being opened. An address that is no place is left as it is until the app goes
  // somewhere: a sign-in's #access_token is Supabase's to read.
  const settling = useRef(0)
  const wrote = useRef<string | null>(null)
  usePad((s) => s.later)
  usePad((s) => s.laterPart)
  usePad(archiveShown)
  usePad(everythingShown)
  // A few lines alone on the screen, as a dialog: not the Focus view's own, which are the page.
  const focusing = usePad((s) => focusShown(s) && !s.doing)
  usePad(doingShown)
  usePad((s) => (focusShown(s) ? s.focused!.join(',') : ''))
  const padName = usePad((s) => (s.load === 'ready' ? padNameOf(s.all, s.padId) : null))
  useEffect(() => {
    if (load !== 'ready') return
    const place = here()
    const name = place.to === 'pad' ? padName : place.to === 'sort' ? 'Sort' : place.to === 'focus' ? 'Focus' : place.to === 'line' || place.to === 'search' ? null : TITLES[place.to]
    document.title = name ? `${name} · HissyPad` : 'HissyPad'
    const hash = spotHash(place)
    const moved = wrote.current !== null && wrote.current !== hash
    wrote.current = hash
    if (addressIs(place)) return
    const old = parseSpot(location.hash)
    const known = location.hash === '' || location.hash === '#' || old !== null
    if (!known && !moved) return
    const was = spotInAddress()
    // (A place still said after a # in a browser is rewritten as a path in the same step.)
    const quiet = !known || !moved || Date.now() < settling.current || (inPath() && old !== null) || (place.to === 'hours' && was?.to === 'hours') || (place.to === 'focus' && was?.to === 'focus')
    if (quiet) history.replaceState(history.state, '', addressOf(place))
    else history.pushState(null, '', addressOf(place))
  })

  // The other way: the app follows the address (a link opened, Back, a hand's edit, the Mac
  // app's menus). The store's part of a place needs the rows, so one that comes before they
  // are there is kept.
  const follow = (place: Spot) => {
    settling.current = Date.now() + SETTLE_MS
    // Anywhere else is out of the focus (Back from it goes to the screen it was over).
    if (place.to !== 'focus') closeFocus()
    const s = usePad.getState()
    const now = shown.current
    // Sort gives the store back to the tab it came from before anything else is opened.
    if (now === 'sort' && place.to !== 'sort') cmdSortClose()
    const mode = (next: View) => {
      if (next === 'settings' && now !== 'settings') before.current = now === 'fresh' || now === 'deleted' || now === 'tree' || now === 'sort' ? 'pad' : now
      shown.current = next
      setViewState(next)
    }
    const asItself = s.dayId === null && s.slotId === null && !s.later && !s.archive && !s.everything && s.zoomId === null
    const pad = (id: PadId): boolean => (s.padId === id && asItself) || openPad(id)
    switch (place.to) {
      case 'hours':
        setAt(place.at)
        return mode('hours')
      case 'today':
        // Without the sidebar Future and Remind are tabs of this screen, which follow the store.
        if (!wide.current && now === 'today' && laterShown(s)) openToday()
        return mode('today')
      case 'future':
      case 'remind':
        // (Without the sidebar the effect below turns the view into Today's, on that tab.)
        return mode(place.to)
      case 'pads':
        setListing(true)
        return mode('pad')
      case 'pad':
        if (place.pad !== undefined && !pad(place.pad)) {
          showToast('That pad is not on this device.')
          setListing(true)
        } else {
          if (place.pad === undefined && (s.archive || s.everything)) openPad(s.padId)
          setListing(false)
        }
        return mode('pad')
      case 'archive':
        openArchive()
        setListing(false)
        return mode('pad')
      case 'all':
        openEverything()
        setListing(false)
        return mode('pad')
      case 'line':
        setSortMode(false)
        if (!cmdOpenHit(place.id) && !cmdOpenArchiveHit(place.id)) showToast('That line is not on this device.')
        setListing(false)
        return mode(home())
      case 'sort':
        if (place.mix) return sortView()
        // From the Sort view to a pad's or a tab's Sort (Back): another screen of cards.
        if (now === 'sort' && sortMixing()) { setSortScope({ kind: 'pad' }); setDeal((n) => n + 1) }
        if (place.day) return cmdSortBegin({ kind: 'day' })
        if (place.all) return cmdSortBegin({ kind: 'everything' })
        if (place.pad !== undefined && !pad(place.pad)) {
          showToast('That pad is not on this device.')
          setListing(true)
          return mode('pad')
        }
        return mode('sort')
      case 'focus':
        // Over whatever is open; lines that are not here leave the app where it is.
        if (!openFocus(place.ids)) showToast(place.ids.length === 1 ? 'That line is not on this device.' : 'Those lines are not on this device.')
        return
      case 'search':
        // Search is a dialog over whatever is open: the address goes back to that.
        history.replaceState(history.state, '', addressOf(here()))
        window.dispatchEvent(new CustomEvent('hissypad:menu', { detail: 'search' }))
        return
      default:
        return mode(place.to)
    }
  }
  const following = useRef(follow)
  following.current = follow
  useEffect(() => {
    const onHash = () => {
      const place = spotInAddress()
      if (!place) return
      if (usePad.getState().load !== 'ready') {
        asked.current = place
        if (place.to === 'hours') setAt(place.at)
        shown.current = VIEW_OF[place.to]
        setViewState(shown.current)
        return
      }
      // (The app's own writes do not come here: pushState and replaceState announce nothing.)
      if (spotHash(here()) !== spotHash(place)) following.current(place)
      else if (!addressIs(place)) history.replaceState(history.state, '', addressOf(place))
    }
    // Back and Forward say popstate; a # typed by hand, or set by the Mac app's menus, hashchange.
    window.addEventListener('hashchange', onHash)
    window.addEventListener('popstate', onHash)
    return () => {
      window.removeEventListener('hashchange', onHash)
      window.removeEventListener('popstate', onHash)
    }
  }, [])
  // The place the page was opened at, once the rows are there.
  useEffect(() => {
    if (load !== 'ready') return
    settling.current = Date.now() + SETTLE_MS
    const place = asked.current
    asked.current = null
    if (place && place.to !== 'hours') follow(place)
  }, [load])
  // A first visit (the store has just made the welcome) opens on the Inbox, where the welcome
  // is, in place of Hours: once, and only when the address asked for nothing (a mode's hash
  // or path is the person's choice, and a sign-in's #access_token is left for Supabase to read).
  const bare = useRef(location.hash === '' && (location.pathname === '/' || location.pathname.endsWith('/index.html')))
  useEffect(() => {
    if (load !== 'ready' || !bare.current) return
    bare.current = false
    if (isFirstRun()) setView('pad')
  }, [load])
  // The hour picker the toolbar's "Hour…" opens: the slot the lines share and how many they are.
  const [picking, setPicking] = useState<{ value: string | null; back?: boolean; count: number; title?: string } | null>(null)
  // And for the floating Boomerang button: the day the lines are out until, if they are.
  const [sending, setSending] = useState<{ value: string | null; back?: boolean; count: number; title?: string } | null>(null)
  // The new item's card (the + in the top bar). The pad is taken off the page under it: the
  // card draws the pad's own rows and toolbar for the sub items, and two pads would both
  // answer the keys.
  // It holds the undo depth the card opened at.
  const [creating, setCreating] = useState<{ depth: number; edit?: string; n?: number } | null>(null)
  // A captured line's card. The capture page (src/capture/main.ts) starts the app in its
  // own page while it sends the line, and says what to wait for (expectedCard): the line's
  // id and its rows as the server stored them, which are put in the table here with no sync
  // (takeCaptured). ?card=<id> is the same asked by the address, by a capture page that
  // could not start the app: the server has the line, so it is waited for (a sync). In
  // the window the bookmarklet or the Chrome extension opened, closing the card closes the
  // window (the extension closes its own, on CAPTURE_DONE).
  // The Mac app's quick capture asks the same with an event (platform/mac.ts).
  const captured = useRef(false)
  const expected = useRef(false)
  // A card was asked for by the address: until it opens (or cannot), the page is a quiet
  // line and nothing of the app, so the mode the app starts on is not seen for a moment
  // first (Kevin, 2026-12-25: the Chrome extension flashed Hours before the card).
  const [awaited, setAwaited] = useState(() => cardIdFrom(location.search) !== null || expectedCard() !== null)
  useEffect(() => {
    if (load !== 'ready') return
    const openCard = (id: string, inWindow: boolean) => void whenLineHere(id).then((here) => {
      setAwaited(false)
      // Not over another card or a picker: the line is saved, and is in the Inbox.
      if (document.querySelector('dialog[open]')) return
      const depth = here ? cmdCapturedCardBegin(id) : null
      if (depth === null) return showToast('The captured line is not here yet. It will be in your Inbox.')
      captured.current = inWindow
      setCreating({ depth, edit: id })
    })
    if (!expected.current) {
      expected.current = true
      void expectedCard()?.then(async (line) => {
        await takeCaptured(line.rows)
        openCard(line.id, window.name === CAPTURE_WINDOW)
      })
    }
    const id = cardIdFrom(location.search)
    if (id) {
      history.replaceState(history.state, '', location.pathname + location.hash)
      openCard(id, window.name === CAPTURE_WINDOW)
    }
    const onCard = (e: Event) => {
      const asked = (e as CustomEvent<string>).detail
      if (typeof asked === 'string') openCard(asked, false)
    }
    window.addEventListener(CARD_EVENT, onCard)
    return () => window.removeEventListener(CARD_EVENT, onCard)
  }, [load])
  // A window of the Mac app that is the new item's card and nothing else (File > New Item
  // Window, `card` on the shell's word): it opens on a card, and when that one is added or
  // cancelled the next opens, so there is always one to type in. The card's Open, which goes
  // to the line in its pad, makes it a window like the others.
  const [standing, setStanding] = useState(() => macShell()?.card === true)
  const cards = useRef(0)
  useEffect(() => {
    if (standing && load === 'ready' && !awaited && creating === null) setCreating({ depth: cmdCreateBegin(), n: ++cards.current })
  }, [standing, load, awaited]) // eslint-disable-line react-hooks/exhaustive-deps -- only for the first card: endCreating opens the ones after
  const endCreating = () => {
    if (standing) return setCreating({ depth: cmdCreateBegin(), n: ++cards.current })
    setCreating(null)
    if (captured.current) {
      window.dispatchEvent(new Event(CAPTURE_DONE))
      window.close()
    }
  }

  // Sort deals the open pad: the store is told while it is on screen (the Inbox is whole then).
  useEffect(() => { if (load === 'ready') setSortMode(view === 'sort') }, [view, load])
  useEffect(() => usePad.subscribe((s, was) => {
    // Today is a mode of its own (Kevin, 2026-12-04): opened from anywhere else (a line found
    // in Search), the mode follows it there.
    // With the sidebar Future and Remind (Later's two halves) are views of their own beside
    // Today (Kevin, 2026-12-11), so each
    // of the two is followed by itself; without one both are the Today screen, on its tabs.
    if (wide.current) {
      if (laterShown(s) && (!laterShown(was) || s.laterPart !== was.laterPart) && shown.current !== s.laterPart) setView(s.laterPart)
      else if (todayShown(s) && !todayShown(was) && shown.current !== 'today') setView('today')
    } else if (todayScreenShown(s) && !todayScreenShown(was) && shown.current !== 'today') setView('today')
    // Whatever opens a pad, the Archive or a line of one (a new pad, an import, a jump to a
    // line) leaves the list of pads for it.
    // Not while the rows load: that is the pad the device was on, not a pad asked for.
    if (was.load === 'ready' && (s.padId !== was.padId || archiveShown(s) !== archiveShown(was) || everythingShown(s) !== everythingShown(was) || (s.reveal?.n !== was.reveal?.n && !s.reveal?.soft))) setListing(false)
  }), [])

  // Future and Remind are views only with the sidebar. A window made narrow on one, or a
  // link to #future or #remind in one, is the Today screen on that tab; one made wide on
  // that tab is the view.
  // The column is mounted again when the sidebar comes or goes, and the lines that go give
  // Later back to the store: so the wide way reads the store before they do (a layout
  // effect), and the narrow way asks for Later after (an effect).
  const wasDesk = useRef(desk)
  useLayoutEffect(() => {
    const turned = wasDesk.current !== desk
    wasDesk.current = desk
    if (desk && turned && view === 'today' && laterShown()) setView(usePad.getState().laterPart)
  }, [desk, view])
  useEffect(() => {
    if (load === 'ready' && !desk && (view === 'future' || view === 'remind')) { openLater(view); setView('today') }
  }, [desk, view, load])
  // The mode a line that was gone to is in: Today's or Later's when its view is up.
  const home = (): View => (wide.current && laterShown() ? usePad.getState().laterPart : todayScreenShown() ? 'today' : 'pad')

  useEffect(() => {
    void loadPad()
    // Hours' rows are opened with the pad: a line's category icon comes from its list.
    void openHours()
    // And Hours' screens are fetched once the page is idle, so switching to Hours does not
    // wait for them. Not under test: nothing there waits for the fetch to finish.
    const idle = import.meta.env.MODE === 'test' ? null : setTimeout(preloadHours, 1200)
    setSlotPickerOpener((ids, setting) => setPicking(setting ? { value: setting.value, count: 0, title: SORT_PICKER_TITLE.right } : { value: targetSlot(ids), count: ids.length }))
    setBoomerangPickerOpener((ids, setting) => setSending(setting ? { value: setting.value, count: 0, title: SORT_PICKER_TITLE.left } : { value: targetDue(ids), back: targetsOut(ids), count: ids.length }))
    // Sort asked for from Today's tab or one of Later's headings.
    setSortOpener(() => setView('sort'))
    return () => {
      if (idle) clearTimeout(idle)
      setSortOpener(null)
      setSlotPickerOpener(null)
      setBoomerangPickerOpener(null)
    }
  }, [])

  // The Mac app, and a browser on a wide window: the top bar is a sidebar and everything
  // else is the column at its right.
  // Its sidebar is as wide as it was dragged to, or a rail of icons when it is folded.
  const sideClosed = useDeskSide((d) => d.closed)
  const sideWidth = useDeskSide((d) => d.width)
  // From the sidebar a pad opens from any mode: Sort is left first, then the
  // opening, then the mode that shows it.
  const go = (next: 'pad', open: () => void) => {
    setSortMode(false)
    open()
    setView(next)
  }
  // Going places by keyboard (the keyboard plan, phase 8), with no caret in a line and
  // nothing open: N is the new item's card; G and then a letter goes to a screen (H Hours,
  // T Today, U Future, R Remind, F Focus, B Timeblock, D the Diary, S the Sort view, P Pads, I the Inbox, A the Archive, a comma
  // Settings); Shift+S is Sort for what is on screen; in Hours [ and ] are an hour back and
  // an hour on, and { and } a day. Caught on the way down, so the second letter of G never
  // reaches the lines' own letters.
  const keysRef = useRef<(e: KeyboardEvent) => void>(() => {})
  keysRef.current = (e) => {
    const t = e.target as HTMLElement | null
    if (e.metaKey || e.ctrlKey || e.altKey || e.key.length !== 1) return
    if (t?.closest?.('textarea, input, select, [contenteditable="true"]') || document.querySelector('dialog[open], [aria-modal="true"], [role="menu"], .find')) return
    if (load !== 'ready') return
    const now = shown.current
    // Sort has letters of its own (C, S, A), and a card open over the lines is typed in.
    // (The Sort view of the nav is a place like the others: G and a letter leaves it.)
    const cards = now === 'sort'
    if ((cards && !sortMixing()) || now === 'fresh' || creating !== null) return
    const took = () => { e.preventDefault(); e.stopPropagation() }
    const k = e.shiftKey ? e.key.toUpperCase() : e.key.toLowerCase()
    if (goKey.current !== null && Date.now() - goKey.current < GO_MS) {
      goKey.current = null
      const leave = () => { stopEditing(); clearSelection() }
      if (k === 'h') { took(); leave(); setView('hours') }
      else if (k === 't') { took(); leave(); openToday(); setView('today') }
      else if (k === 'u') { took(); leave(); openLater('future'); setView(desk ? 'future' : 'today') }
      else if (k === 'r') { took(); leave(); openLater('remind'); setView(desk ? 'remind' : 'today') }
      else if (k === 'f') { took(); leave(); setView('doing') }
      else if (k === 'b') { took(); leave(); setView('blocks') }
      else if (k === 'd') { took(); leave(); setView('diary') }
      else if (k === 's') { took(); leave(); sortView() }
      else if (k === 'p') { took(); leave(); setView('pad', true) }
      else if (k === 'i') { took(); leave(); go('pad', () => openPad(null)) }
      else if (k === 'a') { took(); leave(); go('pad', openArchive) }
      else if (k === ',') { took(); leave(); setView('settings') }
      // Claude: the chat, or the suggestions where the plan has no chat (the dialogs are the top bar's).
      else if (k === 'c') { took(); window.dispatchEvent(new CustomEvent('hissypad:menu', { detail: 'suggest' })) }
      return
    }
    goKey.current = null
    if (k === 'g') { took(); goKey.current = Date.now(); return }
    if (cards) return
    if (k === 'n') { took(); setCreating({ depth: cmdCreateBegin() }); return }
    if (k === 'S') {
      // The heading under the cursor has a Sort of its own; else the screen's.
      const head = cursorHead()
      const scope = head ? sectionSortScope(head) : null
      if (scope) { took(); cmdSortBegin(scope) }
      else if (now === 'pad' && !archiveShown() && !padsList) { took(); setView('sort') }
      else if (now === 'today' || now === 'future' || now === 'remind') { took(); cmdSortBegin(laterShown() ? (usePad.getState().laterPart === 'future' ? { kind: 'future' } : { kind: 'later' }) : { kind: 'day' }) }
      return
    }
    if (now === 'hours' && (k === '[' || k === ']' || k === '{' || k === '}')) {
      // The screen's own buttons: what they do stays in one place.
      const name = k === '[' ? 'Previous hour' : k === ']' ? 'Next hour' : k === '{' ? 'Earlier day' : 'Later day'
      const button = document.querySelector<HTMLElement>(`[aria-label^="${name}"]`)
      if (button) { took(); button.click() }
    }
  }
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => keysRef.current(e)
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [])
  // The list of pads is the page: the Pads mode's first screen where there is no sidebar.
  const padsList = twoScreens && view === 'pad' && listing
  const body = (
    <>
      {storageError && (
        <div className="banner" role="alert">
          <span>{storageError}</span>
          <button type="button" onClick={dismissStorageError} aria-label="Dismiss">×</button>
        </div>
      )}
      {load === 'loading' ? <p className="hint" aria-busy="true">Opening your pad…</p> : view === 'fresh' ? <FreshStart onClose={() => setView('pad', true)} /> : view === 'sort' ? <Sort key={`${padId ?? 'main'}:${deal}`} paused={creating !== null || focusing} onClose={() => { cmdSortClose(); setView(home()) }} /> : view === 'hours' || view === 'today' || view === 'future' || view === 'remind' ? <Hours screen={view === 'hours' ? 'focus' : view !== 'today' && desk ? view : 'today'} split={desk} at={at} onAt={setAt} /> : view === 'blocks' ? <Hours screen="blocks" at={at} onAt={setAt} onPad={(pad) => go('pad', () => openPad(pad))} /> : view === 'diary' ? <Diary onLine={(id) => { if (cmdOpenHit(id) || cmdOpenArchiveHit(id)) { setListing(false); setView(home()) } else showToast('That line is not on this device.') }} /> : view === 'doing' ? <Doing paused={creating !== null} /> : view === 'deleted' ? <Deleted onClose={() => setView('pad', true)} /> : view === 'tree' ? <Tree onClose={() => setView('settings')} onLine={(id) => { if (cmdOpenHit(id)) { setListing(false); setView(home()) } }} onPad={(pad) => go('pad', () => openPad(pad))} /> : view === 'settings' ? <Settings onTree={() => setView('tree')} onDeleted={() => setView('deleted')} onFresh={() => setView('fresh')} onClose={() => setView(before.current, true)} /> : creating !== null || focusing ? null : padsList ? <PadsPage onOpen={() => setListing(false)} /> : <Pad />}
      {/* In Hours too: an open hour's lines are the pad's own rows (panels/Hours.tsx). */}
      {(view === 'pad' || view === 'doing' || view === 'hours' || view === 'today' || view === 'future' || view === 'remind') && creating === null && !focusing && !padsList && <SelectionBar />}
      {focusing && creating === null && <FocusDialog />}
      {creating !== null && <CreateDialog key={creating.edit ?? `new${creating.n ?? ''}`} depth={creating.depth} {...(creating.edit ? { edit: creating.edit } : {})} onClose={endCreating} onOpen={() => { setStanding(false); setCreating(null); setView(home()) }} />}
      {picking && (
        <SlotDialog
          value={picking.value}
          count={picking.count}
          {...(picking.title ? { title: picking.title } : {})}
          onClose={() => {
            setPicking(null)
            resumeEditing()
          }}
          onPick={(slot) => {
            showToast(cmdApplySlot(slot))
            setPicking(null)
            resumeEditing()
          }}
          // A recurring item's template was gone to: it is selected in Later.
          onOpenTemplate={() => {
            setPicking(null)
            setView(home())
          }}
        />
      )}
      {sending && (
        <BoomerangDialog
          value={sending.value}
          back={sending.back ?? false}
          count={sending.count}
          {...(sending.title ? { title: sending.title } : {})}
          onClose={() => {
            setSending(null)
            resumeEditing()
          }}
          onPick={(due, today) => {
            const said = cmdApplyBoomerang(due, today)
            if (said) showToast(`${said} ${MOD}+Z undoes it.`)
            setSending(null)
            resumeEditing()
          }}
        />
      )}
    </>
  )

  if (awaited && !storageError) return <main className="card-wait" aria-busy="true"><h1>{CARD_WAIT}</h1></main>
  return (
    <main className={(view === 'fresh' ? 'app is-wide' : view === 'diary' ? 'app is-diary' : view === 'hours' || view === 'today' || view === 'future' || view === 'remind' ? 'app is-hours' : 'app') + (desk ? ' is-desk' : '') + (standing ? ' is-card' : '')} style={desk ? ({ '--side': `${standing ? 0 : sideClosed ? SIDE.rail : sideWidth}px` } as CSSProperties) : undefined}>
      <PullToRefresh />
      <TopBar
        view={view}
        onView={setView}
        onSort={sortView}
        sorting={view === 'sort' && sortMixing()}
        onCreate={() => setCreating({ depth: cmdCreateBegin() })}
        onArchived={(id) => {
          // An archived line found in Search: the Archive opens in place of the pad, on the line.
          cmdOpenArchiveHit(id)
          setView('pad')
        }}
        {...(desk ? { side: { go, ...(railed ? { pads: showPads, listing: padsList } : {}) } } : { list: { on: listing, back: showPads, pads: showPads } })}
      />
      {desk ? <div className="desk-main">{view === 'pad' && creating === null && !padsList && <DeskHead onSort={() => setView('sort')} {...(railed ? { onPads: showPads } : {})} />}{body}</div> : body}
      {!desk && view !== 'hours' && view !== 'today' && view !== 'future' && view !== 'remind' && <footer className="foot"><Account /></footer>}
      <IntroDialog />
    </main>
  )
}
