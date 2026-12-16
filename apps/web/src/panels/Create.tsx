// A new item, on Sort's card without the swipe: the + beside Search opens it. The line is
// typed at the top, the pad or sub-pad it goes to is picked beside the count's old place,
// the clock puts it in an hour, and the pad icon goes to it in its pad. Under the line the
// sub items are the pad itself, zoomed into the new line (state/create.ts): the same rows,
// keys and toolbar as anywhere else. Return in the line, Add or Escape keeps it; Cancel
// takes it all back, and so does a line left without a word.
import { useEffect, useMemo, useRef, useState } from 'react'
import { isLive, type Place } from '@hissypad/core'
import { slotWords } from '@hissypad/state'
import { useLinkFields } from './useLinkFields'
import {
  cmdAppendAtEnd, cmdFocus, cmdCreateEnd, cmdCreateItem, cmdCreateMove, cmdCreateOpen, cmdCreateSetText, createDefaultPlace, createPlaceOf, placeFromKey, placeKey, placeList, usePad,
} from '@hissypad/state'
import { categoryPrefix, cmdPickSlot, useLook } from '@hissypad/state/hours'
import { PadIcon } from '../app/icons'
import { cmdPickBoomerang, dueWords, captureDefaultsLabel, captureDefaultsSet, cmdCaptureDefaultsReset, rememberCapture, setCaptureDefaults, useCaptureDefaults } from '@hissypad/state'
import { MAIN_PLACE } from '@hissypad/core'
import { Pad } from '../pad/Pad'
import { SelectionBar } from '../pad/SelectionBar'
import { AutoText, CardLine, oneLine } from './Sort'
import { CardFab } from '../pad/CardFab'

// `depth` is what cmdCreateBegin returned as the card was asked for. `onOpen` runs after
// the pad icon: the app shows the pad, at the new line. `edit` is a line that is there
// already (one just captured, cmdCreateEditBegin): the card opens on it, under "Captured",
// and Cancel takes back what was changed here, not the line.
export function CreateDialog({ depth, edit, onClose, onOpen }: { depth: number; edit?: string; onClose: () => void; onOpen: () => void }) {
  const all = usePad((s) => s.all)
  const hasSubs = usePad((s) => s.zoomId !== null && Object.keys(s.rows).length > 0)
  const [place, setPlace] = useState<Place>(() => (edit ? createPlaceOf(usePad.getState().all, edit) : createDefaultPlace()))
  // The line's id, in a ref as well as in state: keystrokes can arrive faster than a render,
  // and each one must find the line the first one made instead of making another.
  const [id, setIdState] = useState<string | null>(edit ?? null)
  const idRef = useRef<string | null>(edit ?? null)
  const setId = (next: string | null) => {
    idRef.current = next
    setIdState(next)
  }
  const liveId = () => (idRef.current !== null && isLive(usePad.getState().all[idRef.current]) ? idRef.current : null)
  const [draft, setDraft] = useState('')
  const places = useMemo(() => placeList(all), [all])
  const row = id !== null && isLive(all[id]) ? all[id] : null
  const ended = useRef(false)
  // What the last captured card left, as this one opened: its link's box starts from it.
  const remembered = useRef(useCaptureDefaults.getState())

  // An undo can take the line away again: the card goes back to a blank one.
  useEffect(() => {
    if (id !== null && !row) {
      setId(null)
      setDraft('')
    }
  }, [id, row])

  // The line, made now if it was not yet (the hour or a sub item before a word is typed).
  function ensure(): string {
    const have = liveId()
    if (have) return have
    const made = cmdCreateItem(place, draft)
    setId(made)
    return made
  }

  function finish(keep: boolean) {
    if (ended.current) return
    ended.current = true
    // Cancel on a captured line's card takes back what it remembered here, too.
    if (edit && !keep) setCaptureDefaults(remembered.current)
    cmdCreateEnd(depth, liveId(), keep)
    onClose()
  }

  function seeInPad() {
    if (ended.current || !row) return
    ended.current = true
    if (cmdCreateOpen(depth, row.id)) onOpen()
    else onClose()
  }

  // The card's full-screen button: the item is kept, the card closes, and the line is focused.
  function focus() {
    if (ended.current) return
    const have = liveId() ?? (draft.trim() !== '' ? ensure() : null)
    if (!have) return
    ended.current = true
    const kept = cmdCreateEnd(depth, have, true)
    onClose()
    if (kept) cmdFocus([kept])
  }

  function onText(value: string) {
    const text = oneLine(value)
    const have = liveId()
    if (have) cmdCreateSetText(have, text)
    else if (text.trim() === '') setDraft(text)
    else setId(cmdCreateItem(place, text))
  }

  function pickPlace(key: string) {
    const next = placeFromKey(all, key)
    if (!next) return
    setPlace(next)
    if (row) cmdCreateMove(row.id, next)
    // Back to the line: the pad is picked on the way to typing it, or after.
    document.querySelector<HTMLTextAreaElement>('dialog.create .sort-text')?.focus()
  }

  const text = row ? row.text : draft
  // A captured line that ends in a link: its name and its link are two fields, and the box
  // beside the link leaves it out. The line is still the two together.
  const link = useLinkFields(row ? row.text : null, edit !== undefined, (line) => { const have = liveId(); if (have) cmdCreateSetText(have, line) }, remembered.current.link)
  // A captured line's card remembers what it is set to (state/captureDefaults.ts): its pad,
  // its time and whether its link is kept, each as it changes, since the extension's popup
  // can go without the card being closed. The next card opens with them.
  const defaults = useCaptureDefaults()
  const choice = edit && row ? `${placeKey(createPlaceOf(all, row.id))}|${row.slot ?? ''}|${row.due ?? ''}|${link ? link.include : ''}` : null
  const chosen = useRef(choice)
  useEffect(() => {
    if (choice === null || choice === chosen.current || !row) return
    chosen.current = choice
    rememberCapture(row.id, link ? link.include : null)
  }, [choice])
  function resetDefaults() {
    cmdCaptureDefaultsReset(row?.id ?? null)
    setPlace(MAIN_PLACE)
    if (link && !link.include) link.setInclude(true)
  }
  const slot = row?.slot ?? null
  const due = row?.due ?? null
  const category = useLook(row?.id)
  const can = text.trim() !== '' || hasSubs

  return (
    <dialog
      className="create"
      aria-label={edit ? 'Captured item' : 'New item'}
      ref={(d) => {
        if (!d || d.open) return
        d.showModal()
        // showModal puts focus on the first button; the line is what is typed first.
        const line = d.querySelector<HTMLTextAreaElement>('.sort-text')
        line?.focus()
        line?.setSelectionRange(line.value.length, line.value.length)
      }}
      onClose={() => finish(true)}
      onClick={(e) => {
        // With the sidebar in view beside the card, a press on it keeps the item, closes the
        // card and then lands on what was pressed: the dialog is modal, so the press comes here.
        if (e.target !== e.currentTarget || e.clientX >= e.currentTarget.getBoundingClientRect().left) return
        const { clientX, clientY } = e
        finish(true)
        setTimeout(() => (document.elementFromPoint(clientX, clientY) as HTMLElement | null)?.click(), 0)
      }}
    >
      {/* As Sort's: the title, then the way out as a link, and the card's round buttons at the
          right, over the card. What keeps the card (Add) is under it, where Sort's sends are. */}
      <div className="create-head">
        <div className="sort-title">
          <h2>{edit ? 'Captured' : 'New item'}</h2>
          <button type="button" className="link sort-back" onClick={() => finish(false)} title={edit ? 'Take back what was changed here: the line stays as it was caught' : 'Take it back: nothing is added'}>Cancel</button>
        </div>
        <CardFab
          slot={slot}
          due={due}
          onHour={() => cmdPickSlot([ensure()])}
          onBoomerang={() => cmdPickBoomerang([ensure()])}
          places={places}
          onMove={(p) => pickPlace(p.key)}
          {...(edit ? {} : { onFocus: focus })}
        />
      </div>
      <article className="sort-card create-card">
        <div className="sort-top">
          <label className="create-place">
            <span>In</span>
            <select className="sort-pad" value={placeKey(place)} onChange={(e) => pickPlace(e.target.value)} aria-label="Where the new item goes">
              {places.map((p) => <option key={p.key} value={p.key}>{categoryPrefix(p.category)}{p.label}</option>)}
            </select>
          </label>
          {slot && <span className="slot" title="The hour this line is in">{slotWords(slot)}</span>}
          {due && <span className="slot" title="A reminder: it is in Later until this day">Later: {dueWords(due)}</span>}
          <button type="button" className="sort-hour" onClick={seeInPad} disabled={!row || !can} title="Add it and see it in its pad" aria-label="See it in the pad"><PadIcon /></button>
        </div>
        <CardLine category={category} onSub={() => { ensure(); cmdAppendAtEnd() }}>
          <AutoText
            className="sort-text"
            value={link ? link.name : text}
            onChange={(e) => (link ? link.setName(oneLine(e.target.value)) : onText(e.target.value))}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault()
                if (can) finish(true)
              } else if (e.key === 'Escape' && text !== '') {
                // Escape with words typed only leaves the field; the next one closes the card.
                e.preventDefault()
                e.currentTarget.blur()
              }
            }}
            aria-label={link ? 'Name' : 'Line text'}
            placeholder={link ? 'A name for the link' : 'A new line'}
          />
        </CardLine>
        {link && (
          <div className="create-link">
            <input type="checkbox" checked={link.include} onChange={(e) => link.setInclude(e.target.checked)} aria-label="Keep the link on the line" title="Keep the link on the line, after the name" />
            <input type="url" value={link.url} onChange={(e) => link.setUrl(e.target.value)} disabled={!link.include} aria-label="Link" placeholder="https://" spellCheck={false} autoCapitalize="off" autoCorrect="off" />
          </div>
        )}
        {/* The sub items, under a rule; a line with none has neither. */}
        {row && hasSubs && (
          <div className="create-subs">
            <Pad embedded />
          </div>
        )}
      </article>
      <div className="create-actions">
        {edit && captureDefaultsSet(defaults) && (
          <button type="button" className="link create-reset" onClick={resetDefaults} title={`The next captured line opens as this one is set (${captureDefaultsLabel(defaults)}). Reset puts this one and the next back in the Inbox, with no time and with the link.`}>Reset to defaults</button>
        )}
        <button type="button" className="primary" onClick={() => finish(true)} disabled={!can}>{edit ? 'Done' : 'Add'}</button>
      </div>
      <SelectionBar />
    </dialog>
  )
}
