// HissyPad's Chrome extension: the toolbar button, its key and a right click send the page
// (its link, its title, what is selected) or a link to the Inbox. It holds no account and
// no token: it shows the site's capture page, which saves the line as the account signed
// in to HissyPad in this browser and goes on to the line's card.
//
// The button and its key (Alt+Shift+H, changed at chrome://extensions/shortcuts) open the
// popup under the button (popup.html, Kevin, 2026-12-15; a window of its own before), which
// needs nothing from here. This worker is the right click, and the mark on the button of a
// page that is already in HissyPad (the end of this file).
import { captureUrl, linkKey, readLinks, SITE, WINDOW } from './link.js'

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
  if (message?.type === 'links') return void keep(message.detail)
  const windowId = sender.tab?.windowId
  if (message?.type !== 'capture-done' || windowId === undefined) return
  chrome.windows.get(windowId).then((w) => { if (w.type === 'popup') return chrome.windows.remove(windowId) }).catch(() => {})
})

// The mark: a tick on the button, and its title, on a tab whose page is already in
// HissyPad. Off until it is turned on in the options (options.js), which is when Chrome is
// asked to let the extension see the tabs' addresses; without that a tab has no url here
// and nothing is marked. Nothing is sent anywhere: the app, whenever it is open in this
// browser (a tab, the popup's frame), hands over the keys of the links the pads hold
// (done.js), they are kept in the extension's own storage, and an address is looked up
// there. The tick carries it, not the color.
const TITLE = 'Add to HissyPad'
const TITLE_SAVED = 'Already in HissyPad. Press to open its line.'
const TICK = '\u2713'
const ACCENT = '#b5452b' // core's look.ts

// The list, read once for as long as the worker lives.
let saved = null
async function links() {
  if (saved === null) {
    const { links = [] } = await chrome.storage.local.get('links')
    saved = new Set(Array.isArray(links) ? links : [])
  }
  return saved
}
const marking = async () => (await chrome.storage.local.get('marks')).marks === true

// What the app said: kept only when it is a list, and with when it came.
async function keep(detail) {
  const keys = readLinks(detail)
  if (keys === null) return
  await chrome.storage.local.set({ links: keys, linksAt: Date.now() })
}

async function mark(tab) {
  if (tab?.id === undefined) return
  try {
    const key = tab.url && (await marking()) ? linkKey(tab.url) : null
    const is = key !== null && (await links()).has(key)
    await chrome.action.setBadgeText({ tabId: tab.id, text: is ? TICK : '' })
    await chrome.action.setTitle({ tabId: tab.id, title: is ? TITLE_SAVED : TITLE })
  } catch { /* the tab went away */ }
}
const markAll = async () => { for (const tab of await chrome.tabs.query({})) await mark(tab) }

chrome.action.setBadgeBackgroundColor({ color: ACCENT })
chrome.action.setBadgeTextColor?.({ color: '#ffffff' })

// A tab's own mark is taken off by the browser when it goes to another page, so it is put
// back at each step of a load, and when the address changes with no load.
chrome.tabs.onUpdated.addListener((tabId, change, tab) => {
  if (change.url !== undefined || change.status !== undefined) void mark(tab)
})
chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local' || !(changes.links || changes.marks)) return
  if (changes.links) saved = null
  void markAll()
})
// Allowed or taken back at chrome://extensions, not in the options.
chrome.permissions.onAdded.addListener(() => void markAll())
chrome.permissions.onRemoved.addListener((gone) => {
  if (gone.permissions?.includes('tabs')) void chrome.storage.local.set({ marks: false })
})
