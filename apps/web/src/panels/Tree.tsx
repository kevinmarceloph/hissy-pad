// The full tree (Kevin, 2027-01-01), a screen of its own behind a row of Settings: the Inbox
// and every pad as the top-level lines of one outline, each with everything under it. It
// shows and goes, and writes nothing: a click on a line opens it where it lives, a click on
// a pad or the Inbox opens that, and the mark before one folds what is under it here (this
// screen's own folds, not the lines'). The list is the state package's `treeLines`.
import { useMemo, useState } from 'react'
import { FULL_TREE, TREE_INBOX, treeLines, usePad, slotWords, type TreeLine } from '@hissypad/state'
import type { PadId } from '@hissypad/core'
import { useLook } from '@hissypad/state/hours'
import { markClass } from '../pad/CatMark'
import { Styled } from '../pad/Row'

function Line({ line, folded, onFold, onOpen }: { line: TreeLine; folded: boolean; onFold: (id: string) => void; onOpen: (line: TreeLine) => void }) {
  const row = line.row
  const category = useLook(row && !line.top ? row.id : null)
  const own = useLook(row && line.top ? row.id : null)
  const mark = line.top ? own : category
  const cls = ['row', 'is-static', 'tree-line', mark && 'has-category', line.top && 'is-top', row?.done && 'is-done', row?.doing && 'is-doing', row?.header && !line.top && 'is-header', folded && 'is-folded'].filter(Boolean).join(' ')
  return (
    <div className={cls} style={{ '--depth': line.depth } as React.CSSProperties} data-id={line.id} role="treeitem" aria-level={line.depth + 1} aria-expanded={line.kids > 0 ? !folded : undefined}>
      {line.kids > 0
        ? <button type="button" className="tree-fold" aria-label={folded ? `Show what is under ${line.text || 'this line'}` : `Fold ${line.text || 'this line'}`} onClick={() => onFold(line.id)}>{folded ? '▸' : '▾'}</button>
        : <span className="tree-fold" aria-hidden="true">·</span>}
      {mark && <span className={`category ${markClass(mark)}`} title={mark.label} aria-hidden="true">{mark.icon || mark.label}</span>}
      <button type="button" className="text tree-open" title={line.top ? `Open ${line.text}` : 'Open this line where it is'} onClick={() => onOpen(line)}>
        {line.text.trim() === '' ? <span className="placeholder">Empty line</span> : line.top ? line.text : <Styled text={line.text} />}
        {line.sub && <span className="slot source">pad</span>}
        {row?.slot && !line.top && <span className="slot">{slotWords(row.slot)}</span>}
        {folded && line.kids > 0 && <span className="slot">{line.kids}</span>}
      </button>
    </div>
  )
}

// `onLine` opens a line where it lives, `onPad` a pad (null the Inbox), `onClose` goes back to Settings.
export function Tree({ onLine, onPad, onClose }: { onLine: (id: string) => void; onPad: (pad: PadId) => void; onClose: () => void }) {
  const all = usePad((s) => s.all)
  const [folded, setFolded] = useState<ReadonlySet<string>>(() => new Set())
  const lines = useMemo(() => treeLines(all, folded), [all, folded])
  const tops = useMemo(() => lines.filter((l) => l.top).map((l) => l.id), [lines])
  const fold = (id: string) => setFolded((was) => { const next = new Set(was); if (!next.delete(id)) next.add(id); return next })
  const open = (line: TreeLine) => (line.id === TREE_INBOX ? onPad(null) : line.top ? onPad(line.id) : onLine(line.id))
  const allFolded = tops.every((id) => folded.has(id))
  return (
    <section className="pad archive tree" aria-labelledby="tree-title">
      <div className="archive-top">
        <h2 id="tree-title">{FULL_TREE}</h2>
        <button type="button" className="link" onClick={() => setFolded(allFolded ? new Set() : new Set(tops))}>{allFolded ? 'Open all' : 'Fold all'}</button>
        <button type="button" className="link" onClick={onClose}>Back</button>
      </div>
      <div className="rows" role="tree" aria-label={FULL_TREE}>
        {lines.map((l) => <Line key={l.id} line={l} folded={folded.has(l.id)} onFold={fold} onOpen={open} />)}
      </div>
      <p className="hint">The Inbox and every pad, with everything under them. Click a line to open it where it is. Nothing is changed from here.</p>
    </section>
  )
}
