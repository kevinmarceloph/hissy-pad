import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { todayScreenShown, cmdSortClose, setSortOpener, cardIdFrom, cmdOpenArchiveHit, openArchive, cmdApplyBoomerang, SORT_PICKER_TITLE, cmdCreateBegin, cmdCreateEditBegin, whenLineHere, dismissStorageError, loadPad, resumeEditing, setSortMode, setBoomerangPickerOpener, targetDue, targetsOut, usePad } from '@hissypad/state'
import { Pad } from '../pad/Pad'
import { SelectionBar } from '../pad/SelectionBar'
import { TopBar, type View } from './TopBar'
import { DeskHead } from './DeskHead'
import { Account } from './Account'
import { PullToRefresh } from './PullToRefresh'
import { FreshStart } from '../pads/FreshStart'
import { Sort } from '../panels/Sort'
import { Deleted } from '../panels/Deleted'
import { Settings } from '../panels/Settings'
import { CreateDialog } from '../panels/Create'
import { BoomerangDialog, Hours, preloadHours, SlotDialog } from '../panels/Hours'
import {
  cmdApplySlot, openHours, setSlotPickerOpener, targetSlot,
} from '@hissypad/state/hours'
import { showToast } from './toast'
import { SIDE, useDesk, useDeskSide } from './deskSide'
import { MOD } from '../platform/os'
import { CAPTURE_WINDOW } from '../capture/share'
import { CARD_EVENT } from '../platform/mac'

// #archive is the Pads mode with the Archive open in place of the pad.
const VIEWS: Record<string, View> = { '#hours': 'hours', '#today': 'today', '#pads': 'pad', '#categories': 'pad', '#sort': 'sort', '#archive': 'pad', '#deleted': 'deleted', '#settings': 'settings' }
const HASHES: Record<View, string> = { hours: '#hours', today: '#today', pad: '#pads', fresh: '#pads', sort: '#sort', deleted: '#deleted', settings: '#settings' }
const viewFromHash = (): View => VIEWS[location.hash] ?? 'hours'

export function App() {
  const load = usePad((s) => s.load)
  const storageError = usePad((s) => s.storageError)
  const padId = usePad((s) => s.padId)
  const [view, setViewState] = useState<View>(viewFromHash)
  // The address carries the mode (#hours, #pads, #sort), so a link or a bookmark opens it
  // straight away. Written only when the mode changes, so a sign-in's #access_token is left
  // for Supabase to read on load.
  // Where Settings was opened from: its Back, and a second press of the gear, go there.
  const before = useRef<View>('pad')
  const setView = (asked: View) => {
    const now = shown.current
    const next = asked === 'settings' && now === 'settings' ? before.current : asked
    if (next === 'settings' && now !== 'settings') before.current = now === 'fresh' || now === 'deleted' ? 'pad' : now
    setViewState(next)
    const hash = HASHES[next]
    if (location.hash !== hash) history.replaceState(null, '', hash)
  }
  useEffect(() => {
    const onHash = () => {
      const next = VIEWS[location.hash]
      if (next) setViewState(next)
      if (location.hash === '#archive' && usePad.getState().load === 'ready') openArchive()
    }
    window.addEventListener('hashchange', onHash)
    return () => window.removeEventListener('hashchange', onHash)
  }, [])
  // A link to #archive opens the Archive once the rows are there.
  const wantArchive = useRef(location.hash === '#archive')
  useEffect(() => {
    if (load !== 'ready' || !wantArchive.current) return
    wantArchive.current = false
    openArchive()
  }, [load])
  // The hour picker the toolbar's "Hour…" opens: the slot the lines share and how many they are.
  const [picking, setPicking] = useState<{ value: string | null; back?: boolean; count: number; title?: string } | null>(null)
  // And for the floating Boomerang button: the day the lines are out until, if they are.
  const [sending, setSending] = useState<{ value: string | null; back?: boolean; count: number; title?: string } | null>(null)
  // The new item's card (the + in the top bar). The pad is taken off the page under it: the
  // card draws the pad's own rows and toolbar for the sub items, and two pads would both
  // answer the keys.
  // It holds the undo depth the card opened at.
  const [creating, setCreating] = useState<{ depth: number; edit?: string } | null>(null)
  // ?card=<id>: the capture page's Edit (src/capture/main.ts). The line was saved by the
  // server before this page opened, so it is waited for, then its card opens. In the small
  // window the bookmarklet opened, closing the card closes the window.
  // The Mac app's quick capture asks the same with an event (platform/mac.ts).
  const captured = useRef(false)
  useEffect(() => {
    if (load !== 'ready') return
    const openCard = (id: string, inWindow: boolean) => void whenLineHere(id).then((here) => {
      // Not over another card or a picker: the line is saved, and is in the Inbox.
      if (document.querySelector('dialog[open]')) return
      const depth = here ? cmdCreateEditBegin(id) : null
      if (depth === null) return showToast('The captured line is not here yet. It will be in your Inbox.')
      captured.current = inWindow
      setCreating({ depth, edit: id })
    })
    const id = cardIdFrom(location.search)
    if (id) {
      history.replaceState(null, '', location.pathname + location.hash)
      openCard(id, window.name === CAPTURE_WINDOW)
    }
    const onCard = (e: Event) => {
      const asked = (e as CustomEvent<string>).detail
      if (typeof asked === 'string') openCard(asked, false)
    }
    window.addEventListener(CARD_EVENT, onCard)
    return () => window.removeEventListener(CARD_EVENT, onCard)
  }, [load])
  const endCreating = () => {
    setCreating(null)
    if (captured.current) window.close()
  }

  // Sort deals the open pad: the store is told while it is on screen (the Inbox is whole then).
  useEffect(() => { if (load === 'ready') setSortMode(view === 'sort') }, [view, load])
  const shown = useRef(view)
  shown.current = view
  useEffect(() => usePad.subscribe((s, was) => {
    // Today is a mode of its own (Kevin, 2026-12-04): opened from anywhere else (a line found
    // in Search), the mode follows it there.
    if (todayScreenShown(s) && !todayScreenShown(was) && shown.current !== 'today') setView('today')
  }), [])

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
  const desk = useDesk()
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
  const body = (
    <>
      {storageError && (
        <div className="banner" role="alert">
          <span>{storageError}</span>
          <button type="button" onClick={dismissStorageError} aria-label="Dismiss">×</button>
        </div>
      )}
      {load === 'loading' ? <p className="hint" aria-busy="true">Opening your pad…</p> : view === 'fresh' ? <FreshStart onClose={() => setView('pad')} /> : view === 'sort' ? <Sort key={padId ?? 'main'} paused={creating !== null} onClose={() => { cmdSortClose(); setView(todayScreenShown() ? 'today' : 'pad') }} /> : view === 'hours' || view === 'today' ? <Hours screen={view === 'today' ? 'today' : 'focus'} /> : view === 'deleted' ? <Deleted onClose={() => setView('pad')} /> : view === 'settings' ? <Settings onDeleted={() => setView('deleted')} onFresh={() => setView('fresh')} onClose={() => setView(before.current)} /> : creating !== null ? null : <Pad />}
      {/* In Hours too: an open hour's lines are the pad's own rows (panels/Hours.tsx). */}
      {(view === 'pad' || view === 'hours' || view === 'today') && creating === null && <SelectionBar />}
      {creating !== null && <CreateDialog key={creating.edit ?? 'new'} depth={creating.depth} {...(creating.edit ? { edit: creating.edit } : {})} onClose={endCreating} onOpen={() => { setCreating(null); setView(todayScreenShown() ? 'today' : 'pad') }} />}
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
          // A recurring item's template was gone to: it is selected in Later, in the pad.
          onOpenTemplate={() => {
            setPicking(null)
            setView('pad')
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

  return (
    <main className={(view === 'fresh' ? 'app is-wide' : view === 'hours' || view === 'today' ? 'app is-hours' : 'app') + (desk ? ' is-desk' : '')} style={desk ? ({ '--side': `${sideClosed ? SIDE.rail : sideWidth}px` } as CSSProperties) : undefined}>
      <PullToRefresh />
      <TopBar
        view={view}
        onView={setView}
        onCreate={() => setCreating({ depth: cmdCreateBegin() })}
        onArchived={(id) => {
          // An archived line found in Search: the Archive opens in place of the pad, on the line.
          cmdOpenArchiveHit(id)
          setView('pad')
        }}
        {...(desk ? { side: { go } } : {})}
      />
      {desk ? <div className="desk-main">{view === 'pad' && creating === null && <DeskHead onSort={() => setView('sort')} onSearch={() => window.dispatchEvent(new CustomEvent('hissypad:menu', { detail: 'search' }))} />}{body}</div> : body}
      {!desk && view !== 'hours' && view !== 'today' && <footer className="foot"><Account /></footer>}
    </main>
  )
}
