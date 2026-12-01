// A browser's bookmarks, exported, as an outline (PLAN.md, "Capture", step 5). Chrome,
// Firefox, Safari and Edge all export the same file, the old Netscape one: nested <DL>
// lists where <DT><H3> is a folder and <DT><A HREF> a bookmark. A folder becomes a line
// with its bookmarks under it; a bookmark becomes the line a capture makes: its name, then
// its link. The file is read as text, with no DOM, so the phone can read one too.
import type { OutlineLine } from './paste'

export interface Bookmarks {
  lines: OutlineLine[]
  links: number    // bookmarks kept
  folders: number  // folders kept: the ones with a bookmark somewhere under them
  skipped: number  // bookmarks that are no web link (javascript:, chrome://, place:)
  // Which of `lines` are folders, by index.
  folderAt: number[]
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' }

function decode(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, name: string) => {
    if (name[0] !== '#') return ENTITIES[name.toLowerCase()] ?? whole
    const code = name[1] === 'x' || name[1] === 'X' ? parseInt(name.slice(2), 16) : parseInt(name.slice(1), 10)
    return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : whole
  })
}

// The words between a tag's ends: tags inside are dropped, spaces are single.
const words = (inner: string) => decode(inner.replace(/<[^>]*>/g, '')).replace(/\s+/g, ' ').trim()

const TAGS = /<(\/?)(dl|h3|a)\b([^>]*)>/gi
const HREF = /\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i

export function isBookmarksFile(text: string): boolean {
  return /<!DOCTYPE\s+NETSCAPE-Bookmark-file-1/i.test(text) || (/<dl\b/i.test(text) && /<dt\b/i.test(text) && /<a\b[^>]*\bhref/i.test(text))
}

export function parseBookmarks(html: string): Bookmarks {
  // Every entry as it comes, folders with no bookmarks included; those are dropped after.
  const found: { text: string; depth: number; folder: boolean }[] = []
  let depth = -1 // the outermost <DL> is the file itself
  let skipped = 0
  TAGS.lastIndex = 0
  let m: RegExpExecArray | null
  while ((m = TAGS.exec(html))) {
    const [, closing, tagName, attrs] = m
    const tag = tagName!.toLowerCase()
    if (tag === 'dl') {
      depth = closing ? Math.max(-1, depth - 1) : depth + 1
      continue
    }
    if (closing) continue
    const end = html.toLowerCase().indexOf(`</${tag}`, TAGS.lastIndex)
    if (end === -1) break
    const inner = words(html.slice(TAGS.lastIndex, end))
    TAGS.lastIndex = end
    const at = Math.max(0, depth)
    if (tag === 'h3') {
      found.push({ text: inner || 'Untitled folder', depth: at, folder: true })
      continue
    }
    const h = HREF.exec(attrs ?? '')
    const url = decode(h?.[1] ?? h?.[2] ?? h?.[3] ?? '').trim()
    if (!/^https?:\/\//i.test(url)) {
      skipped++
      continue
    }
    found.push({ text: !inner || inner === url ? url : `${inner} ${url}`, depth: at, folder: false })
  }

  // A folder is kept when a bookmark is under it, at any depth.
  const keep = found.map((f) => !f.folder)
  for (let i = found.length - 1; i >= 0; i--) {
    if (!found[i]!.folder) continue
    for (let j = i + 1; j < found.length && found[j]!.depth > found[i]!.depth; j++) {
      if (keep[j]) {
        keep[i] = true
        break
      }
    }
  }
  const out: Bookmarks = { lines: [], links: 0, folders: 0, skipped, folderAt: [] }
  found.forEach((f, i) => {
    if (!keep[i]) return
    if (f.folder) {
      out.folderAt.push(out.lines.length)
      out.folders++
    } else out.links++
    out.lines.push({ text: f.text, depth: f.depth })
  })
  return out
}
