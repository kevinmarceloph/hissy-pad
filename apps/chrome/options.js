// The options: one switch, the mark on the button of a page that is already in HissyPad
// (background.js draws it). Turning it on is when Chrome is asked for the tabs' addresses
// (an optional permission, so an extension that never turns it on never has them); turning
// it off gives the permission back and forgets the list.
import { SITE } from './link.js'

const box = document.getElementById('marks')
const status = document.getElementById('status')
const TABS = { permissions: ['tabs'] }

async function draw() {
  const { marks, links, linksAt } = await chrome.storage.local.get(['marks', 'links', 'linksAt'])
  const on = marks === true && (await chrome.permissions.contains(TABS))
  box.checked = on
  status.replaceChildren()
  if (!on) return
  const open = document.createElement('a')
  open.href = SITE
  open.target = '_blank'
  open.rel = 'noreferrer'
  if (!Array.isArray(links)) {
    open.textContent = 'Open HissyPad'
    status.append('No list yet. ', open, ' in this browser once, signed in, and it is handed over.')
    return
  }
  const when = new Date(linksAt ?? 0).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })
  open.textContent = 'is open'
  status.append(`${links.length} ${links.length === 1 ? 'link' : 'links'}, as of ${when}. The list is brought up to date whenever HissyPad `, open, ' in this browser, and each time the button is pressed.')
}

box.addEventListener('change', async () => {
  if (box.checked) {
    // Asked in the click itself, as Chrome wants it.
    const allowed = await chrome.permissions.request(TABS).catch(() => false)
    await chrome.storage.local.set({ marks: allowed })
  } else {
    await chrome.storage.local.set({ marks: false })
    await chrome.storage.local.remove(['links', 'linksAt'])
    await chrome.permissions.remove(TABS).catch(() => false)
  }
  void draw()
})
chrome.storage.onChanged.addListener(() => void draw())
void draw()
