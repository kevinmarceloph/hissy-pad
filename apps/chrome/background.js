// HissyPad's Chrome extension: the toolbar button, its key and a right click send the page
// (its link, its title, what is selected) or a link to the Inbox. It holds no account and
// no token: the button's popup (popup.html) holds the site's capture page, which saves the
// line as the account signed in to HissyPad in this browser and goes on to the line's card.
// The button and its key (Alt+Shift+H, changed at chrome://extensions/shortcuts) open the
// popup by themselves; this worker is the right click.
import { captureUrl, SITE, WINDOW } from './link.js'

const MENU = 'hissypad-add'
// What the right click chose, for the popup it opens to ask for ('capture-what'). Kept a
// few seconds: a popup opened later by the button is about its own tab.
const ASKED_MS = 5000
let asked = null

// The popup, under the button. A browser that will not open it from here (before Chrome
// 127, or with no window in front) gets the capture page in a window of its own, as
// before.
async function open(shared) {
  asked = { shared, at: Date.now() }
  try {
    await chrome.action.openPopup()
  } catch {
    asked = null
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

// Two things are said to this worker. The popup asks what the right click chose. And the
// card in a window of ours was closed (done.js): the window goes, only a window of the
// kind this extension opens, never a tab of the browser's own windows. (The popup hears
// the same message from its own frame and closes itself.)
chrome.runtime.onMessage.addListener((message, sender, answer) => {
  if (message?.type === 'capture-what') {
    const fresh = asked && Date.now() - asked.at < ASKED_MS ? asked.shared : null
    asked = null
    answer(fresh)
    return
  }
  const windowId = sender.tab?.windowId
  if (message?.type !== 'capture-done' || windowId === undefined) return
  chrome.windows.get(windowId).then((w) => { if (w.type === 'popup') return chrome.windows.remove(windowId) }).catch(() => {})
})
