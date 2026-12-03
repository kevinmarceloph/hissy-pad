// The Mac app's sidebar: how wide it is, and whether it is folded down to a rail of icons.
// Kept per device, like the theme. The widths are CSS pixels.
import { create } from 'zustand'

export const SIDE = { min: 224, max: 448, base: 240, rail: 48, step: 16 }
const KEY = 'hissypad.side'

type DeskSide = { width: number; closed: boolean }

const clamp = (w: number) => Math.round(Math.min(SIDE.max, Math.max(SIDE.min, w)))

function read(): DeskSide {
  try {
    const kept = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<DeskSide> | null
    return { width: typeof kept?.width === 'number' && Number.isFinite(kept.width) ? clamp(kept.width) : SIDE.base, closed: kept?.closed === true }
  } catch {
    return { width: SIDE.base, closed: false }
  }
}

export const useDeskSide = create<DeskSide>(() => read())

function keep(next: Partial<DeskSide>) {
  useDeskSide.setState(next)
  const { width, closed } = useDeskSide.getState()
  try { localStorage.setItem(KEY, JSON.stringify({ width, closed })) } catch { /* per-device */ }
}

export const setSideWidth = (width: number) => keep({ width: clamp(width) })
export const setSideClosed = (closed: boolean) => keep({ closed })
export const toggleSide = () => keep({ closed: !useDeskSide.getState().closed })
// For tests: what a device with nothing kept starts with.
export const resetDeskSide = () => useDeskSide.setState(read())
