// Export (Going public, 2026-12-08): the two files of core/export.ts, made from every row
// this device holds. Hours is handed in by the app (`openHours().store.snapshot()`), so the
// pad's bundle does not carry Hours (the web loads it on first use).
import { exportJson, exportName, exportText, todayKey, type HoursExport } from '@hissypad/core'
import { usePad } from './store'
import { log } from './log'

export interface ExportFiles {
  text: { name: string; body: string }
  json: { name: string; body: string }
}

export function cmdExport(hours: HoursExport | null, now: Date = new Date()): ExportFiles {
  const all = usePad.getState().all
  const day = todayKey(now)
  log('export', { rows: Object.keys(all).length, hours: hours !== null })
  return {
    text: { name: exportName(day, 'txt'), body: exportText(all, day) },
    json: { name: exportName(day, 'json'), body: exportJson(all, hours, now) },
  }
}
