// Import (PLAN.md, "Capture", step 5): a browser's exported bookmarks become a pad of
// their own, not lines in the Inbox: a few hundred old links are a library, not things to
// do. A folder is a line with its bookmarks under it (parseBookmarks in core). One op, so
// one undo takes the whole pad back.
import { createPad, insertOutline, isFixedName, listPads, type Bookmarks, type Rows } from '@hissypad/core'
import { applyAll, openPad, usePad } from './store'
import { log } from './log'

// A pad's name that is free: the one asked for, or it with the first number that is.
export function freePadName(all: Rows, wanted: string): string {
  const base = wanted.replace(/\s+/g, ' ').trim() || 'Bookmarks'
  const taken = new Set(listPads(all).map((r) => r.text.trim().toLowerCase()))
  const free = (name: string) => !taken.has(name.toLowerCase()) && !isFixedName(name)
  if (free(base)) return base
  for (let n = 2; ; n++) if (free(`${base} ${n}`)) return `${base} ${n}`
}

// Make the pad and put the bookmarks in it, then open it. Folders inside folders start
// folded, so the pad opens as a list short enough to read. Returns the pad's id and name,
// or null when there was nothing to import.
export function cmdImportBookmarks(name: string, found: Pick<Bookmarks, 'lines' | 'folderAt'>): { padId: string; name: string } | null {
  if (found.lines.length === 0) return null
  const padName = freePadName(usePad.getState().all, name)
  let padId = ''
  applyAll((all, ctx) => {
    const made = createPad(all, ctx, padName)
    padId = made.padId
    const res = insertOutline(made.rows, ctx, found.lines, { parentId: padId, afterId: null })
    const rows = { ...res.rows }
    for (const i of found.folderAt) {
      const id = res.ids[i]
      if (id && found.lines[i]!.depth > 0) rows[id] = { ...rows[id]!, collapsed: true }
    }
    return rows
  }, { label: 'cmdImportBookmarks' })
  openPad(padId)
  log('import:bookmarks', { lines: found.lines.length })
  return { padId, name: padName }
}
