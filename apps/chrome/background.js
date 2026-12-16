// HissyPad's Chrome extension: the toolbar button, its key and a right click send the page
// (its link, its title, what is selected) or a link to the Inbox. It holds no account and
// no token: it shows the site's capture page, which saves the line as the account signed
// in to HissyPad in this browser and goes on to the line's card.
//
// The button and its key (Alt+Shift+H, changed at chrome://extensions/shortcuts) open the
// popup under the button (popup.html, Kevin, 2026-12-15; a window of its own before), which
// needs nothing from here. This worker is the right click.
import { captureUrl, SITE, WINDOW } from './link.js'

const MENU = 'hissypad-add'

// What a right click chose, kept for the moment it takes the popup to open and ask for it.
let chosen = null

// A right click's line goes to the same popup. Where the browser cannot open it from here
// (Chrome before 127, a window that lost the focus), it is a window of its own, as before.
async function open(shared) {
  chosen = shared
  try {
    await chrome.action.openPopup()
  } catch {
    chosen = null
    await chrome.windows.create({ url: captureUrl(SITE, shared), type: 'popup', ...WINDOW })
  }
}

chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.create({ id: MENU, title: 'Add to HissyPad', contexts: ['page', 'selection', 'link'] })
})

// A right click: on a link, that link (the server reads its title); anywhere else the page,
// with what is selected under it.
chrome.contextMenus.onClicked.addListener((info, tab) => {
  if (info.menuItemId !== MENU) return
  if (info.linkUrl) return void open({ url: info.linkUrl })
  void open({ url: info.pageUrl ?? tab?.url, title: tab?.title, note: info.selectionText })
})

chrome.runtime.onMessage.addListener((message, sender, answer) => {
  // The popup asks what it was opened for: a right click's choice, once, or nothing.
  if (message?.type === 'capture-chosen') {
    answer(chosen)
    chosen = null
    return
  }
  // The card in a window of ours was closed (done.js): the window goes. Only a window of
  // the kind this extension opens, never a tab of the browser's own windows. The popup
  // closes itself (popup.js).
  const windowId = sender.tab?.windowId
  if (message?.type !== 'capture-done' || windowId === undefined) return
  chrome.windows.get(windowId).then((w) => { if (w.type === 'popup') return chrome.windows.remove(windowId) }).catch(() => {})
})
