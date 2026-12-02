// Hours: Oras-oras inside HissyPad. One row per hour with a plan and what happened, plus
// the pad's lines assigned to each hour. The screens are React Native, shared with the
// phone (packages/ui) and drawn here through react-native-web; they are loaded on first
// use so the pad itself does not carry them.
import { lazy, Suspense, useEffect, useState } from 'react'
import { cmdMoveCategory, cmdPlaceCategory, cmdUpdateCategory, useAllCategories, useCategoryChoices } from '@hissypad/state/hours'
import type { ColorKey } from '@hissypad/core/hours'
import { Pad } from '../pad/Pad'

// The screens' code is a chunk of its own (react-native-web and packages/ui, about 180 KB).
// It used to be fetched on the first switch to Hours, which is what "Opening your hours…"
// waited on: the hours' rows are already open by then (App opens them with the pad). The
// app now asks for it once the pad is up, so the switch finds it loaded.
export function preloadHours() {
  void import('@hissypad/ui').catch(() => {})
}

const HoursApp = lazy(() => import('@hissypad/ui').then((m) => ({ default: m.HoursApp })))
const SlotPicker = lazy(() => import('@hissypad/ui').then((m) => ({ default: m.SlotPicker })))
const CategoriesApp = lazy(() => import('@hissypad/ui').then((m) => ({ default: m.CategoriesApp })))
const HoursSettingsApp = lazy(() => import('@hissypad/ui').then((m) => ({ default: m.HoursSettingsApp })))
const BoomerangPicker = lazy(() => import('@hissypad/ui').then((m) => ({ default: m.BoomerangPicker })))
const CategoryPicker = lazy(() => import('@hissypad/ui').then((m) => ({ default: m.CategoryPicker })))

// The scheme the page is drawn in: the top bar's Light / Dark choice, else the device's.
export function useScheme(): 'light' | 'dark' {
  const read = (): 'light' | 'dark' => {
    const forced = document.documentElement.dataset.theme
    if (forced === 'light' || forced === 'dark') return forced
    return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
  }
  const [scheme, setScheme] = useState(read)
  useEffect(() => {
    const update = () => setScheme(read())
    const seen = new MutationObserver(update)
    seen.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] })
    const media = window.matchMedia?.('(prefers-color-scheme: dark)')
    media?.addEventListener('change', update)
    return () => {
      seen.disconnect()
      media?.removeEventListener('change', update)
    }
  }, [])
  return scheme
}

// An open hour's lines are the pad itself: the store shows that hour (openSlot, asked for
// by the shared screen), so these are the pad's own rows, keys, drag and undo, and the
// app's SelectionBar is the toolbar. `embedded`: no hint, tail or floating +.
// Every line keeps its chip there, its own hour's too: "Now 1am" in the hour it is now
// (Kevin, 2026-11-30). One of Today's two sections (Hours' Unscheduled and Schedule) is
// drawn the same way.
const hourLines = () => (
  <div className="hour-lines">
    <Pad embedded />
  </div>
)

// Drawn under the app's own header: the mode switcher there is the way back to the pad.
// `screen`: the hour (the Hours mode) or the day (the Today mode); the same mount for both,
// so going from one to the other loads nothing.
export function Hours({ screen = 'focus', onToday }: { screen?: 'focus' | 'today'; onToday?: () => void }) {
  const scheme = useScheme()
  return (
    <section className="hours" aria-label={screen === 'today' ? 'Today' : 'Hours'}>
      <Suspense fallback={<p className="hint" aria-busy="true">Opening your hours…</p>}>
        <HoursApp scheme={scheme} renderLines={hourLines} screen={screen} {...(onToday ? { onToday } : {})} />
      </Suspense>
    </section>
  )
}

// The hour picker the pad's toolbar opens ("Hour…"), in a dialog.
export function SlotDialog({ value, count, title, onPick, onClose, onOpenTemplate }: { value: string | null; back?: boolean; count: number; title?: string; onPick: (slot: string | null) => void; onClose: () => void; onOpenTemplate: () => void }) {
  const scheme = useScheme()
  return (
    <dialog
      className="import slot-dialog"
      aria-label="Pick an hour"
      ref={(d) => {
        if (d && !d.open) d.showModal()
      }}
      onClose={onClose}
    >
      <Suspense fallback={<p className="hint" aria-busy="true">Opening…</p>}>
        <SlotPicker value={value} count={count} {...(title ? { title } : {})} scheme={scheme} onPick={onPick} onCancel={onClose} onOpenTemplate={onOpenTemplate} />
      </Suspense>
    </dialog>
  )
}

// The day picker the pad's floating Boomerang button opens, in a dialog.
export function BoomerangDialog({ value, back, count, title, onPick, onClose }: { value: string | null; back?: boolean; count: number; title?: string; onPick: (due: string | null, today: string) => void; onClose: () => void }) {
  const scheme = useScheme()
  return (
    <dialog
      className="import slot-dialog boomerang-dialog"
      aria-label="Pick a day"
      ref={(d) => {
        if (d && !d.open) d.showModal()
      }}
      onClose={onClose}
    >
      <Suspense fallback={<p className="hint" aria-busy="true">Opening…</p>}>
        <BoomerangPicker value={value} {...(back !== undefined ? { back } : {})} count={count} {...(title ? { title } : {})} scheme={scheme} onPick={onPick} onCancel={onClose} />
      </Suspense>
    </dialog>
  )
}

// The category picker the pad's toolbar opens ("Category…"), in a dialog.
type CategoryDialogProps = {
  value: string | null
  hasAny: boolean
  count: number
  onPick: (category: string | null) => void
  onCreate: (label: string, icon: string, color: ColorKey) => void
  onClose: () => void
}
export function CategoryDialog({ value, hasAny, count, onPick, onCreate, onClose }: CategoryDialogProps) {
  const scheme = useScheme()
  const categories = useCategoryChoices()
  const all = useAllCategories()
  return (
    <dialog
      className="import slot-dialog"
      aria-label="Pick a category"
      ref={(d) => {
        if (d && !d.open) d.showModal()
      }}
      onClose={onClose}
    >
      <Suspense fallback={<p className="hint" aria-busy="true">Opening…</p>}>
        <CategoryPicker categories={categories} value={value} hasAny={hasAny} count={count} scheme={scheme} onPick={onPick} onCreate={onCreate} onCancel={onClose}
          all={all}
          onUpdate={(id, patch) => void cmdUpdateCategory(id, patch)}
          onMove={(id, by) => void cmdMoveCategory(id, by)}
          onPlace={(id, index) => void cmdPlaceCategory(id, index)}
        />
      </Suspense>
    </dialog>
  )
}

// The category list, from the top menu: categories are for hours and lines alike.
export function CategoriesDialog({ onClose }: { onClose: () => void }) {
  const scheme = useScheme()
  return (
    <dialog
      className="import slot-dialog categories-dialog"
      aria-label="Categories"
      ref={(d) => {
        if (d && !d.open) d.showModal()
      }}
      onClose={onClose}
    >
      <Suspense fallback={<p className="hint" aria-busy="true">Opening…</p>}>
        <CategoriesApp scheme={scheme} onClose={onClose} />
      </Suspense>
    </dialog>
  )
}

// Hours' settings (the hour a day starts at, the chimes), from the Settings screen (Kevin,
// 2026-12-01): they were behind a menu on the list of hours.
export function HoursSettingsDialog({ onClose }: { onClose: () => void }) {
  const scheme = useScheme()
  return (
    <dialog
      className="import slot-dialog hours-settings-dialog"
      aria-labelledby="hours-settings-title"
      ref={(d) => {
        if (d && !d.open) d.showModal()
      }}
      onClose={onClose}
    >
      <div className="archive-top">
        <h2 id="hours-settings-title">Hours settings</h2>
        <button type="button" className="link" onClick={onClose}>Close</button>
      </div>
      <Suspense fallback={<p className="hint" aria-busy="true">Opening…</p>}>
        <HoursSettingsApp scheme={scheme} />
      </Suspense>
    </dialog>
  )
}
