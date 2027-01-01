// The keyboard shortcuts, as a sheet: Settings > Keyboard shortcuts, or ? with no line being
// typed in. It lists the keys the pad's editor answers (pad/Pad.tsx with a line selected,
// pad/Row.tsx with a line being typed in): a key added or changed there is a row here.
import { useEffect, type RefObject } from 'react'
import { MOD } from '../platform/os'

// Each row: the keys, then what they do. A key is one <kbd>; "/" between two ways.
type Keys = readonly string[] | readonly (readonly string[])[]
const GROUPS: readonly { title: string; rows: readonly (readonly [Keys, string])[] }[] = [
  {
    title: 'Lines',
    rows: [
      [['Enter'], 'A new line under this one. With the cursor on a line: type in it'],
      [['Shift', 'Enter'], 'A line break inside the line'],
      [['Alt', 'Enter'], 'A new sub item under the line; in the middle of its words, the rest goes to the sub item'],
      [['Alt', 'Shift', 'Enter'], 'A new line one level out, after the line this one is under'],
      [['Tab'], 'Nest the line under the one above'],
      [['Shift', 'Tab'], 'Bring it back out'],
      [['Esc'], 'Stop typing, or let go of the selected lines. The cursor stays on the line'],
      [[MOD, '.'], 'Fold or unfold what is under the line'],
      [[MOD, 'Shift', '7'], 'Number the line, or take the number off'],
      [[['#', 'Space'], ['-', 'Space']], 'At the start of a line: make it a header, or a plain bullet again'],
      [[['[ ]', 'Space'], ['[x]', 'Space']], 'At the start of a line: make it a checkbox, or a ticked one'],
    ],
  },
  {
    title: 'Done and gone',
    rows: [
      [[MOD, 'Enter'], 'Cross the line out, or bring it back'],
      [[[MOD, 'Shift', 'Backspace']], 'Archive the line being typed in'],
      [[['Backspace'], ['Delete']], 'Archive the selected lines, or the line under the cursor'],
      [[MOD, 'Z'], 'Undo'],
      [[MOD, 'Shift', 'Z'], 'Redo'],
    ],
  },
  {
        title: 'With no caret in a line',
    rows: [
      [['D'], 'Cross out the line under the cursor, or the selected lines; again to open them'],
      [['C'], 'Mark as cancelled, or reopen'],
      [['H'], 'Hour…: give them a day, an hour or a repeat'],
      [['L'], 'Later…: a reminder'],
      [['M'], 'Move to… a pad: type to narrow the list, Enter moves'],
      [['T'], 'The line\'s type: bullet, header, numbered, checkbox'],
      [['F'], 'Focus: these lines alone on the screen'],
      [['P'], 'Pull in: find a line in any pad and move it under this one'],
      [['S'], 'Share as text or an image'],
      [[['O'], ['Shift', 'O']], 'A new line below, or above'],
      [['Shift', 'Backspace'], 'Delete (Backspace alone archives)'],
      [[MOD, 'Shift', 'C'], 'Copy a link to the line'],
    ],
  },
  {
title: 'Selecting and moving',
    rows: [
      [[['↑'], ['↓']], 'Move the cursor to the line above or below'],
      [[['Home'], ['End']], 'The cursor to the first or last line or heading'],
      [[['←'], ['→']], 'Fold what is under the line, or go to the line it is under; open it, or go to its first sub item'],
      [[['Enter'], ['←'], ['→']], 'On a section\'s heading: fold it or open it'],
      [['Space'], 'Select the line under the cursor, or let go of it'],
      [[['Shift', '↑'], ['Shift', '↓']], 'Select lines as the cursor moves'],
      [[MOD, 'A'], 'Select every line on screen'],
      [[['Alt', '↑'], ['Alt', '↓']], 'Move the lines up or down'],
      [[MOD, 'C'], 'Copy the selected lines'],
      [[MOD, 'X'], 'Cut them'],
      [[MOD, 'V'], 'Paste lines under the selected one'],
    ],
  },
  {
    title: 'In the Diary',
    rows: [
      [['Enter'], 'Lock the paragraph. It cannot be changed after that'],
      [['Shift', 'Enter'], 'A new line in the same paragraph'],
      [['⌘', 'B'], 'Bold. ⌘I is italic, ⌘U underline, ⌘⇧X struck out, ⌘⇧H highlighted'],
      [['**'], 'Markdown as it is typed: **bold**, _italic_, `code`'],
      [['-', 'Space'], 'A list. “1. ” numbers it, Tab and Shift+Tab move an item in and out'],
      [['⌘', 'Z'], 'Undo in the box. ⌘⇧Z does it again'],
      [['Backspace'], 'In the empty box right after Enter: take the paragraph back'],
      [['@'], 'Name a line of your pads: type a few of its words, then Enter'],
      [['Esc'], 'Leave the box, so G and a letter goes places'],
    ],
  },
  {
    title: 'Going places',
    rows: [
      [['N'], 'A new item, on its card'],
      [[['G', 'H'], ['G', 'T']], 'Go to Hours, or Today'],
      [[['G', 'U'], ['G', 'R'], ['G', 'F']], 'Go to Future, Later, or Focus'],
      [[['G', 'B'], ['G', 'D'], ['G', 'S']], 'Go to Timeblock, the Diary, or the Sort view'],
      [[['G', 'P'], ['G', 'I'], ['G', 'A']], 'Go to Pads, the Inbox, or the Archive'],
      [['G', ','], 'Go to Settings'],
      [['G', 'C'], 'Claude: the chat, or its suggestions'],
      [['Shift', 'S'], 'Sort what is on screen, or the section whose heading the cursor is on'],
      [[['['], [']']], 'In Hours: an hour back, an hour on'],
      [[['{'], ['}']], 'In Hours: a day back, a day on'],
    ],
  },
  {
    title: 'Anywhere',
    rows: [
      [[['←'], ['→'], ['↑'], ['↓']], 'In a picker or another dialog of buttons: the nearest button that way'],
      [[MOD, 'Enter'], 'In the hour picker and Later\'s: say yes'],
      [[['F6'], ['Shift', 'F6']], 'Go to the next area of the window, or the one before: the lines, the toolbar, the sidebar, the screen\'s own buttons'],
      [[['↑'], ['↓'], ['Esc']], 'In the sidebar or a row of buttons: go through them, or back to the lines'],
      [['/'], 'Find a line on this screen. Enter stays on it, Esc goes back'],
      [[[MOD, 'G'], [MOD, 'Shift', 'G']], 'The next line that holds the words, or the one before'],
      [[MOD, 'K'], 'Search every pad. Esc goes back to the line you were typing in'],
      [['?'], 'This list'],
    ],
  },
]

const ways = (keys: Keys): readonly (readonly string[])[] => (typeof keys[0] === 'string' ? [keys as readonly string[]] : (keys as readonly (readonly string[])[]))

export function ShortcutsDialog({ dialog }: { dialog: RefObject<HTMLDialogElement | null> }) {
  // ? opens it from anywhere but a field or another dialog.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== '?' || e.metaKey || e.ctrlKey || e.altKey) return
      const t = e.target as HTMLElement | null
      if (t?.closest?.('textarea, input, select, [contenteditable="true"]') || document.querySelector('dialog[open]')) return
      e.preventDefault()
      dialog.current?.showModal()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [dialog])

  return (
    <dialog ref={dialog} className="import shortcuts" aria-labelledby="shortcuts-title">
      <form method="dialog">
        <h2 id="shortcuts-title">Keyboard shortcuts</h2>
        <div className="shortcuts-groups">
          {GROUPS.map((g) => (
            <section key={g.title} aria-label={g.title}>
              <h3>{g.title}</h3>
              <dl>
                {g.rows.map(([keys, does]) => (
                  <div key={does}>
                    <dt>
                      {ways(keys).map((way, i) => (
                        <span key={i}>
                          {i > 0 && <span className="shortcuts-or"> / </span>}
                          {way.map((k) => <kbd key={k}>{k}</kbd>)}
                        </span>
                      ))}
                    </dt>
                    <dd>{does}</dd>
                  </div>
                ))}
              </dl>
            </section>
          ))}
        </div>
        <div className="actions">
          <button type="submit" className="primary">Close</button>
        </div>
      </form>
    </dialog>
  )
}
