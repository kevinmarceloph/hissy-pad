// The sidebar (the Mac app's, and a browser's on a wide window): how wide it is, and whether
// it is folded down to a rail of icons. Kept per device, like the theme. The widths are CSS pixels.
import { useSyncExternalStore } from 'react'
import { create } from 'zustand'
import { isMacApp } from '../platform/os'

// Whether the page is drawn with the sidebar in place of the top bar: always in the Mac app,
// and in a browser whose window is at least this wide (Kevin, 2026-12-10). Under it the top
// bar stays, as on a phone.
export const DESK_MIN = 900
const wide = () => (typeof window === 'undefined' || !window.matchMedia ? null : window.matchMedia(`(min-width: ${DESK_MIN}px)`))
const watchWide = (changed: () => void) => {
  const media = wide()
  media?.addEventListener?.('change', changed)
  return () => media?.removeEventListener?.('change', changed)
}
export const useDesk = (): boolean => {
  const isWide = useSyncExternalStore(watchWide, () => wide()?.matches === true, () => false)
  return isMacApp() || isWide
}

export const SIDE = { min: 224, max: 448, base: 240, rail: 48, step: 16 }
const KEY = 'hissypad.side'

// The sidebar's lists that fold away under their heading.
export type SideList = 'pads'
type DeskSide = { width: number; closed: boolean; folded: SideList[] }
const LISTS: SideList[] = ['pads']

const clamp = (w: number) => Math.round(Math.min(SIDE.max, Math.max(SIDE.min, w)))

function read(): DeskSide {
  try {
    const kept = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<DeskSide> | null
    const folded = Array.isArray(kept?.folded) ? LISTS.filter((l) => kept.folded!.includes(l)) : []
    return { width: typeof kept?.width === 'number' && Number.isFinite(kept.width) ? clamp(kept.width) : SIDE.base, closed: kept?.closed === true, folded }
  } catch {
    return { width: SIDE.base, closed: false, folded: [] }
  }
}

export const useDeskSide = create<DeskSide>(() => read())

function keep(next: Partial<DeskSide>) {
  useDeskSide.setState(next)
  const { width, closed, folded } = useDeskSide.getState()
  try { localStorage.setItem(KEY, JSON.stringify({ width, closed, folded })) } catch { /* per-device */ }
}

export const setSideWidth = (width: number) => keep({ width: clamp(width) })
export const setSideClosed = (closed: boolean) => keep({ closed })
export const toggleSide = () => keep({ closed: !useDeskSide.getState().closed })
export const toggleSideList = (list: SideList) => {
  const folded = useDeskSide.getState().folded
  keep({ folded: folded.includes(list) ? folded.filter((l) => l !== list) : [...folded, list] })
}
// For tests: what a device with nothing kept starts with.
export const resetDeskSide = () => useDeskSide.setState(read())
