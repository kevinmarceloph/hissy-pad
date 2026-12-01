import { useState, type RefObject } from 'react'
import { isBookmarksFile, parseBookmarks, type Bookmarks } from '@hissypad/core'
import { cmdImportBookmarks, freePadName, usePad } from '@hissypad/state'
import { MOD } from '../platform/os'

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`

// Settings > Import: a browser's exported bookmarks, into a pad of their own (state/import.ts).
// The file is read here, in the browser: it is sent nowhere but to the pad.
// `onDone` runs after the import, with what to say: the app shows the new pad.
export function ImportDialog({ dialog, onDone }: { dialog: RefObject<HTMLDialogElement | null>; onDone: (said: string) => void }) {
  const [found, setFound] = useState<Bookmarks | null>(null)
  const [file, setFile] = useState('')
  const [name, setName] = useState('Bookmarks')
  const [problem, setProblem] = useState('')
  // A new file input each time the dialog opens: the same file can be picked again.
  const [round, setRound] = useState(0)

  function reset() {
    setFound(null)
    setFile('')
    setName('Bookmarks')
    setProblem('')
    setRound((n) => n + 1)
  }

  async function read(picked: File | undefined) {
    setFound(null)
    setProblem('')
    setFile(picked?.name ?? '')
    if (!picked) return
    let text = ''
    try {
      text = await picked.text()
    } catch {
      return setProblem('That file could not be read.')
    }
    const got = isBookmarksFile(text) ? parseBookmarks(text) : null
    if (!got || got.links === 0) return setProblem('No bookmarks in that file. It should be the HTML file a browser exports.')
    setFound(got)
    setName(freePadName(usePad.getState().all, 'Bookmarks'))
  }

  function run() {
    if (!found) return
    const made = cmdImportBookmarks(name, found)
    dialog.current?.close()
    if (made) onDone(`Imported ${count(found.links, 'bookmark', 'bookmarks')} into “${made.name}”. ${MOD}+Z undoes it.`)
  }

  return (
    <dialog ref={dialog} className="import" aria-labelledby="import-title" onClose={reset}>
      <form method="dialog" onSubmit={(e) => { if (found) { e.preventDefault(); run() } }}>
        <h2 id="import-title">Import</h2>
        <p>Bring a browser's bookmarks in as a pad of their own: each folder a line, its bookmarks under it, each one its name and its link. Your Inbox is left alone.</p>
        <p>In Chrome: Bookmarks, Bookmark manager, the ⋮ menu, Export bookmarks. Firefox, Safari and Edge export the same kind of file.</p>
        <label className="field">
          <span>The exported file</span>
          <input key={round} type="file" accept=".html,.htm,text/html" onChange={(e) => void read(e.target.files?.[0])} aria-label="The exported bookmarks file" />
        </label>
        {problem && <p role="alert">{problem}</p>}
        {found && (
          <>
            <p aria-live="polite">
              {file}: {count(found.links, 'bookmark', 'bookmarks')}{found.folders > 0 && ` in ${count(found.folders, 'folder', 'folders')}`}.
              {found.skipped > 0 && ` ${count(found.skipped, 'entry that is no web link is', 'entries that are no web links are')} left out.`}
            </p>
            <label className="field">
              <span>The new pad's name</span>
              <input type="text" value={name} onChange={(e) => setName(e.target.value)} maxLength={60} aria-label="The new pad's name" />
            </label>
          </>
        )}
        <div className="actions">
          <button type="button" onClick={() => dialog.current?.close()}>Cancel</button>
          <button type="submit" className="primary" disabled={!found}>Import</button>
        </div>
      </form>
    </dialog>
  )
}
