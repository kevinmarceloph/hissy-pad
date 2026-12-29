// Export (Going public, 2026-12-08): everything this device holds, for the person to take
// away. Two files: every pad as indented plain text, to read or paste anywhere, and one JSON
// file with every row (pads and hours, archived and deleted lines included), to keep or to
// load somewhere else. Both are made from the device's own copy, so they work with no account
// and no network.
import { FOREVER } from './boomerang'
import { listPads, scopePad } from './pads'
import { toOutline } from './paste'
import { buildIndex, childrenOf } from './tree'
import type { NodeRow, Rows } from './types'

// The format's version: raised if a field changes meaning, so a reader can tell.
export const EXPORT_VERSION = 1

// One pad as text: its own lines first, then (for the Inbox) the lines that are out until
// a later day, and the recurring items, each with its day or rule said after it.
function padText(all: Rows, padId: string | null): string {
  const view = scopePad(all, padId, true)
  const index = buildIndex(view)
  const tops = childrenOf(index, null)
  const own = tops.filter((r) => !r.due).map((r) => r.id)
  const out = tops.filter((r) => r.due && r.due !== FOREVER)
  const repeats = tops.filter((r) => r.due === FOREVER)
  const parts: string[] = []
  if (own.length > 0) parts.push(toOutline(view, own))
  if (out.length > 0) {
    parts.push('Later:\n' + out.map((r) => indent(toOutline(view, [r.id]).replace(/^([^\n]*)/, `$1 (back ${r.due})`))).join('\n'))
  }
  if (repeats.length > 0) parts.push('Recurring:\n' + repeats.map((r) => indent(toOutline(view, [r.id]))).join('\n'))
  return parts.join('\n\n')
}

const indent = (text: string) => text.split('\n').map((l) => '  ' + l).join('\n')

// Every live pad, the Inbox first, each under its name as a "# " heading. Archived and
// deleted lines are left out; they are in the JSON.
export function exportText(all: Rows, today: string): string {
  const pads: { name: string; id: string | null }[] = [{ name: 'Inbox', id: null }, ...listPads(all).map((p: NodeRow) => ({ name: p.text.trim() || 'Untitled pad', id: p.id }))]
  const blocks = pads.map(({ name, id }) => {
    const body = padText(all, id)
    return `# ${name}\n\n${body === '' ? '(empty)' : body}`
  })
  return [`HissyPad export, ${today}`, ...blocks].join('\n\n') + '\n'
}

// Whatever Hours keeps, as its store hands it over (core/hours/store.ts, `snapshot`).
export interface HoursExport {
  entries: readonly unknown[]
  flags: readonly unknown[]
  settings: readonly unknown[]
  // The Diary's rows (2026-12-29). Absent in a file from before.
  diary?: readonly unknown[]
}

export interface ExportFile {
  app: 'HissyPad'
  version: number
  exportedAt: string
  nodes: NodeRow[]
  hours: HoursExport | null
}

// Every row this device has, as stored: nothing is left out, so the file is the whole
// account as of the last sync (or the whole device, with no account). Sorted by id so two
// exports of the same rows are the same file.
export function exportJson(all: Rows, hours: HoursExport | null, now: Date): string {
  const file: ExportFile = {
    app: 'HissyPad',
    version: EXPORT_VERSION,
    exportedAt: now.toISOString(),
    nodes: Object.values(all).sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)),
    hours,
  }
  return JSON.stringify(file, null, 2) + '\n'
}

// The files' names: hissypad-2026-12-08.txt and .json.
export function exportName(today: string, ext: 'txt' | 'json'): string {
  return `hissypad-${today}.${ext}`
}
