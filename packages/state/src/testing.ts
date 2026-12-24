// Test helpers shared by this package's tests and the apps' tests: a fresh in-memory
// LocalStore holding an outline (at the root, which is the Inbox), and the store back at its
// initial state. Call loadPad() (or mount the app) afterwards. Today is a view, not a pad:
// a fresh table has no pad rows.
import { boomerangGroups, createMemoryStore, listPads, pad, scopePad, shape, type Rows } from '@hissypad/core'
import { configureLocalStore, usePad, dropHolds, setSortScope } from './store'
import { useSort } from './sort'
import { useHiddenPads } from './pads'

// The whole table as one outline, for tests: the Inbox's lines, then each pad in root order
// as "@Name" with its lines indented under it, then what is out on a boomerang (lines at the root with a day, which the Inbox's own lines leave out).
// A legacy Today or Later pad row is not listed at all. A line given to a day or an hour is
// printed where it lives: read its `slot` to see that.
export function tableShape(all: Rows = usePad.getState().all): string {
  const parts: string[] = []
  if (Object.keys(scopePad(all, null)).length) parts.push(shape(scopePad(all, null)))
  for (const p of listPads(all)) {
    const scoped = scopePad(all, p.id)
    const empty = Object.keys(scoped).length === 0
    parts.push(`@${p.text}` + (empty ? '' : '\n' + shape(scoped).split('\n').map((l) => `  ${l}`).join('\n')))
  }
  // What is out on a boomerang, by day: ">2026-12-01 text" lines after the pads.
  for (const g of boomerangGroups(all)) for (const r of g.lines) parts.push(`>${g.due} ${r.text}`)
  return parts.join('\n')
}

export function resetStore(outline?: string) {
  const mem = createMemoryStore(Object.values(outline ? pad(outline) : {}))
  configureLocalStore(mem)
  dropHolds()
  usePad.setState({
    all: {}, rows: {}, padId: null, zoomId: null, focused: null, slotId: null, dayId: null, partId: null, folded: [], archivedShown: true, dayArchivedShown: true, archive: false, later: false, everything: false, everythingFolded: [], laterTurned: [], archiveOlder: false, load: 'loading', storageError: null, editing: null,
    selection: [], anchorId: null, focusId: null, cursorId: null, past: [], future: [], session: null, sync: null,
  })
  setSortScope({ kind: 'pad' })
  useSort.setState({ left: null, right: null }, true)
  useHiddenPads.setState({ shown: false })
  return mem
}
