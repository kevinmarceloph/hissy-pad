// The button's popup (and its key's): the site's capture page in a frame under the button,
// handed the tab the button was pressed on. The page saves the line as the account signed
// in to HissyPad in this browser and goes on to the line's card, in the same frame.
import { captureUrl, SITE } from './link.js'

// What is selected on the page. A page the extension may not read (the store, chrome://)
// has no selection to give.
async function selectionOf(tabId) {
  try {
    const [got] = await chrome.scripting.executeScript({ target: { tabId }, func: () => String(window.getSelection() ?? '') })
    return typeof got?.result === 'string' ? got.result : ''
  } catch {
    return ''
  }
}

// What to send: what a right click chose, when the worker opened this popup for one
// (background.js), else the tab the button was pressed on.
async function shared() {
  const chosen = await chrome.runtime.sendMessage({ type: 'capture-chosen' }).catch(() => null)
  if (chosen) return chosen
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true })
  if (!tab) return {}
  return { url: tab.url, title: tab.title, note: tab.id === undefined ? '' : await selectionOf(tab.id) }
}

// The card was closed (done.js, in the frame): the popup goes.
chrome.runtime.onMessage.addListener((message) => {
  if (message?.type === 'capture-done') window.close()
})

document.getElementById('card').src = captureUrl(SITE, await shared())
