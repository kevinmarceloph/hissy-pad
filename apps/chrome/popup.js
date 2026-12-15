// The popup under the extension's button (Kevin, 2026-12-15; a window of its own before):
// the site's capture page in a frame, which saves the line as the account signed in to
// HissyPad in this browser and goes on to the line's card, right here. The extension has
// the site as a host permission so that the frame is given the site's own storage, where
// the sign-in is; without it Chrome would hand the frame an empty one.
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

// What a right click chose, if that is what opened the popup (background.js); otherwise
// the tab the button was pressed on.
async function shared() {
  const asked = await chrome.runtime.sendMessage({ type: 'capture-what' }).catch(() => null)
  if (asked) return asked
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true })
  if (!tab) return {}
  return { url: tab.url, title: tab.title, note: tab.id === undefined ? '' : await selectionOf(tab.id) }
}

// The card was closed (done.js, in the frame): so is the popup.
chrome.runtime.onMessage.addListener((message) => {
  if (message?.type === 'capture-done') window.close()
})

document.getElementById('frame').src = captureUrl(SITE, await shared())
