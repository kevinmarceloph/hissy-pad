// The Chrome extension's mark on its button for a page that is already in HissyPad
// (apps/chrome, PLAN.md under "Capture", section 10). The extension holds no account and
// asks the server nothing: the app, wherever it is open in the browser (a tab, the frame in
// the extension's popup), hands it the keys of the links the pads hold, and the extension
// looks a tab's address up in that list by itself.
//
// Nothing is made until an extension asks: its content script (apps/chrome/done.js) leaves
// LINKS_ASKED on the page's root and says LINKS_ASK, and only when its person turned the
// mark on. From then on the list is said again whenever it changes. An installed extension
// is updated by the store, not with the site: the two events' names, the attribute and the
// shape of what is said (a JSON string, { v: 1, keys }) stay as they are.
import type { Rows } from '@hissypad/core'
import { savedLinks } from './links'
import { usePad } from '@hissypad/state'

export const LINKS_EVENT = 'hissypad:links'
export const LINKS_ASK = 'hissypad:links-ask'
export const LINKS_ASKED = 'hissypadLinks' // data-hissypad-links on <html>
// A list is made of every line's words, so not on every key typed.
export const LINKS_WAIT_MS = 1500

export function bindExtension(): () => void {
  let asked = document.documentElement.dataset[LINKS_ASKED] === '1'
  let said: string | null = null
  let from: Rows | null = null
  let timer: ReturnType<typeof setTimeout> | null = null

  const say = () => {
    timer = null
    const s = usePad.getState()
    // Not the rows of a device that is still reading its account: half a list.
    if (!asked || s.load !== 'ready' || s.joining || s.all === from) return
    from = s.all
    const detail = JSON.stringify({ v: 1, keys: savedLinks(s.all) })
    if (detail === said) return
    said = detail
    window.dispatchEvent(new CustomEvent(LINKS_EVENT, { detail }))
  }
  const soon = (ms: number) => {
    if (timer !== null) clearTimeout(timer)
    timer = setTimeout(say, ms)
  }
  const onAsk = () => {
    asked = true
    said = null
    from = null
    soon(0)
  }
  window.addEventListener(LINKS_ASK, onAsk)
  const off = usePad.subscribe((s, was) => {
    if (asked && (s.all !== was.all || s.load !== was.load || s.joining !== was.joining)) soon(LINKS_WAIT_MS)
  })
  if (asked) soon(0)
  return () => {
    window.removeEventListener(LINKS_ASK, onAsk)
    off()
    if (timer !== null) clearTimeout(timer)
  }
}
