// HissyPad's Chrome extension: the toolbar button, its key and a right click send the page
// (its link, its title, what is selected) or a link to the Inbox. It holds no account and
// no token: it opens the site's capture page in a window, which saves the line as the
// account signed in to HissyPad in this browser and goes on to the line's card.
import { captureUrl, SITE, WINDOW } from './link.js'

const MENU = 'hissypad-add'

function open(shared) {
  return chrome.windows.create({ url: captureUrl(SITE, shared), type: 'popup', ...WINDOW })
}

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

// The button, and its key (Alt+Shift+H, changed at chrome://extensions/shortcuts).
chrome.action.onClicked.addListener(async (tab) => {
  const note = tab.id === undefined ? '' : await selectionOf(tab.id)
  await open({ url: tab.url, title: tab.title, note })
})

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

// The card in a window of ours was closed (done.js): the window goes. Only a window of the
// kind this extension opens, never a tab of the browser's own windows.
chrome.runtime.onMessage.addListener((message, sender) => {
  const windowId = sender.tab?.windowId
  if (message?.type !== 'capture-done' || windowId === undefined) return
  chrome.windows.get(windowId).then((w) => { if (w.type === 'popup') return chrome.windows.remove(windowId) }).catch(() => {})
})
